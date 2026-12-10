import OpenAI from 'openai';
import { config } from '../config.js';
import { db } from '../db.js';
import { agentTools, runTool, recordAgentError, recordToolFailure } from './tools.js';

const MAX_TOOL_ROUNDS = 8;

export async function triageTicket(ticketId) {
  if (!config.openAiApiKey) throw new Error('AI triage is not configured. Set OPENAI_API_KEY in backend/.env.');
  const ticket = db.prepare('SELECT id, title, description, status FROM tickets WHERE id = ?').get(ticketId);
  if (!ticket) throw new Error('Ticket not found.');
  if (ticket.status === 'RESOLVED') throw new Error('Resolved tickets cannot be triaged.');

  const client = new OpenAI({ apiKey: config.openAiApiKey });
  const instructions = [
    'You are an issue triage assistant. Use the available tools to investigate the ticket before making a decision.',
    'Call find_similar_tickets and check_sla_policy first. Choose a category based on the issue and use the SLA priority as a baseline.',
    'Then call stage_triage_decision exactly once with the ticket id, recommended priority, concise factual summary, and duplicate flag.',
    'Never claim to approve or resolve a ticket. Manager approval is required.',
  ].join(' ');
  let response;
  let pendingOutputs;
  let staged = false;
  const investigated = new Set();
  try {
    response = await client.responses.create({
      model: config.openAiModel,
      instructions,
      input: `Ticket ID: ${ticket.id}\nTitle: ${ticket.title}\nDescription: ${ticket.description}`,
      tools: agentTools,
      tool_choice: 'auto',
    });

    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const calls = response.output.filter((item) => item.type === 'function_call');
      if (!calls.length) {
        if (staged) return { responseId: response.id, status: 'TRIAGED' };
        throw new Error('AI returned without staging a triage decision.');
      }

      pendingOutputs = [];
      const canStageThisRound = ['find_similar_tickets', 'check_sla_policy'].every((toolName) => investigated.has(toolName));
      for (const call of calls) {
        let output;
        let input = { rawArguments: call.arguments };
        try {
          input = JSON.parse(call.arguments);
          output = runTool(ticketId, call.name, input, { allowStage: canStageThisRound });
          if (['find_similar_tickets', 'check_sla_policy'].includes(call.name)) investigated.add(call.name);
          if (call.name === 'stage_triage_decision' && output.staged) staged = true;
        } catch (error) {
          output = { error: error.message };
          recordToolFailure(ticketId, call.name, input, error.message);
        }
        pendingOutputs.push({ type: 'function_call_output', call_id: call.call_id, output: JSON.stringify(output) });
      }

      response = await client.responses.create({
        model: config.openAiModel,
        instructions,
        previous_response_id: response.id,
        input: pendingOutputs,
        tools: agentTools,
        tool_choice: 'auto',
      });
      if (staged && !response.output.some((item) => item.type === 'function_call')) return { responseId: response.id, status: 'TRIAGED' };
    }
    throw new Error('AI exceeded the maximum number of tool-calling rounds.');
  } catch (error) {
    if (staged) {
      recordAgentError(ticketId, `Triage follow-up: ${error.message}`);
      return { responseId: response?.id, status: 'TRIAGED', warning: 'The recommendation was staged; a final AI summary step did not complete.' };
    }
    recordAgentError(ticketId, error.message);
    throw error;
  }
}
