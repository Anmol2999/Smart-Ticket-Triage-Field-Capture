import { ApiError, GoogleGenAI } from '@google/genai';
import { config } from '../config.js';
import { db } from '../db.js';
import { agentTools, runTool, recordAgentError, recordToolFailure } from './tools.js';

const MAX_TOOL_ROUNDS = 8;
const INVESTIGATION_TOOLS = ['find_similar_tickets', 'check_sla_policy'];
const declarations = agentTools.map(({ name, description, parameters }) => ({
  name,
  description,
  parametersJsonSchema: parameters,
}));

async function generateContent(client, contents, instructions, allowedNames) {
  let response;
  try {
    response = await client.models.generateContent({
      model: config.geminiModel,
      contents,
      config: {
        systemInstruction: instructions,
        tools: [{ functionDeclarations: declarations.filter(({ name }) => allowedNames.includes(name)) }],
        toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: allowedNames } },
      },
    });
  } catch (error) {
    if (error instanceof ApiError) error.provider = 'gemini';
    throw error;
  }
  const content = response.candidates?.[0]?.content;
  if (!content?.parts?.length) throw new Error('Gemini returned no tool calls or text.');
  return { content, responseId: response.responseId };
}

export async function triageTicket(ticketId) {
  if (!config.geminiApiKey) throw new Error('AI triage is not configured. Set GEMINI_API_KEY in backend/.env.');
  const ticket = db.prepare('SELECT id, title, description, status FROM tickets WHERE id = ?').get(ticketId);
  if (!ticket) throw new Error('Ticket not found.');
  if (ticket.status === 'RESOLVED') throw new Error('Resolved tickets cannot be triaged.');
  const client = new GoogleGenAI({ apiKey: config.geminiApiKey, httpOptions: { timeout: 60000, fetch: globalThis.fetch } });

  const instructions = [
    'You are an issue triage assistant. Use the available tools to investigate the ticket before making a decision.',
    'Call find_similar_tickets and check_sla_policy. Choose a category based on the issue and use the SLA priority as a baseline.',
    'After both investigations, call stage_triage_decision exactly once with the ticket id, recommended priority, concise factual summary, and duplicate flag.',
    'Never claim to approve or resolve a ticket. Manager approval is required.',
  ].join(' ');
  const contents = [{ role: 'user', parts: [{ text: `Ticket ID: ${ticket.id}\nTitle: ${ticket.title}\nDescription: ${ticket.description}` }] }];
  const investigated = new Set();
  let staged = false;
  let responseId;

  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const remaining = INVESTIGATION_TOOLS.filter((name) => !investigated.has(name));
      const allowedNames = remaining.length ? remaining : ['stage_triage_decision'];
      const result = await generateContent(client, contents, instructions, allowedNames);
      responseId = result.responseId;
      const calls = result.content.parts.filter((part) => part.functionCall).map((part) => part.functionCall);
      if (!calls.length) throw new Error('Gemini returned without calling a required triage tool.');

      // Preserve the full model turn, including any thought signature attached to a function call.
      contents.push(result.content);
      const responses = [];
      for (const call of calls) {
        const input = call.args || {};
        let output;
        try {
          if (!allowedNames.includes(call.name)) throw new Error('Tool is not available at this step.');
          if (call.name === 'stage_triage_decision' && staged) throw new Error('A triage decision has already been staged.');
          output = runTool(ticketId, call.name, input, { allowStage: remaining.length === 0 });
          if (INVESTIGATION_TOOLS.includes(call.name)) investigated.add(call.name);
          if (call.name === 'stage_triage_decision' && output.staged) staged = true;
        } catch (error) {
          output = { error: error.message };
          recordToolFailure(ticketId, call.name, input, error.message);
        }
        responses.push({ functionResponse: { name: call.name, response: output } });
      }
      if (staged) return { responseId, status: 'TRIAGED' };
      contents.push({ role: 'user', parts: responses });
    }
    throw new Error('Gemini exceeded the maximum number of tool-calling rounds.');
  } catch (error) {
    recordAgentError(ticketId, error.message);
    throw error;
  }
}
