import { randomUUID } from 'node:crypto';
import { db } from '../db.js';

const now = () => new Date().toISOString();
const words = (value) => [...new Set(String(value).toLowerCase().match(/[a-z0-9]{3,}/g) || [])].slice(0, 12);

export const agentTools = [
  {
    type: 'function',
    name: 'find_similar_tickets',
    description: 'Search existing ticket titles and descriptions for duplicates or recurring issues.',
    strict: true,
    parameters: {
      type: 'object', properties: { keywords: { type: 'string' } }, required: ['keywords'], additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'check_sla_policy',
    description: 'Look up the priority and response-time policy for an issue category.',
    strict: true,
    parameters: {
      type: 'object', properties: { category: { type: 'string', enum: ['authentication', 'server', 'network', 'data', 'ui', 'other'] } }, required: ['category'], additionalProperties: false,
    },
  },
  {
    type: 'function',
    name: 'stage_triage_decision',
    description: 'Save a proposed priority, short summary, and duplicate decision, and move the ticket to TRIAGED for manager review. This never approves or resolves a ticket.',
    strict: true,
    parameters: {
      type: 'object',
      properties: {
        ticket_id: { type: 'string' },
        priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
        summary: { type: 'string' },
        is_duplicate: { type: 'boolean' },
      },
      required: ['ticket_id', 'priority', 'summary', 'is_duplicate'],
      additionalProperties: false,
    },
  },
];

function persistLog(ticketId, toolName, input, output) {
  db.prepare('INSERT INTO agent_logs (id, ticket_id, tool_name, tool_input, tool_output, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(randomUUID(), ticketId, toolName, JSON.stringify(input), JSON.stringify(output), now());
  return output;
}

export function runTool(ticketId, toolName, input, { allowStage = true } = {}) {
  if (toolName === 'find_similar_tickets') {
    const ticket = db.prepare('SELECT title, description FROM tickets WHERE id = ?').get(ticketId);
    if (!ticket) throw new Error('Ticket not found.');
    const tokens = words(`${input.keywords} ${ticket.title} ${ticket.description}`);
    const candidates = db.prepare(`SELECT id, title, description, status, priority FROM tickets WHERE id != ? ORDER BY created_at DESC LIMIT 200`).all(ticketId);
    const matches = candidates.map((candidate) => {
      const candidateText = `${candidate.title} ${candidate.description}`.toLowerCase();
      const matched = tokens.filter((token) => candidateText.includes(token));
      return { ...candidate, score: tokens.length ? matched.length / tokens.length : 0, matchedKeywords: matched };
    }).filter((candidate) => candidate.score >= 0.25).sort((a, b) => b.score - a.score).slice(0, 5);
    return persistLog(ticketId, toolName, input, { matches, searchedKeywords: tokens });
  }

  if (toolName === 'check_sla_policy') {
    const policy = db.prepare('SELECT category, priority, response_minutes AS responseMinutes, description FROM sla_policies WHERE category = ?')
      .get(input.category) || db.prepare('SELECT category, priority, response_minutes AS responseMinutes, description FROM sla_policies WHERE category = ?').get('other');
    return persistLog(ticketId, toolName, input, policy);
  }

  if (toolName === 'stage_triage_decision') {
    if (input.ticket_id !== ticketId) throw new Error('Agent cannot stage a different ticket.');
    if (!['LOW', 'MEDIUM', 'HIGH'].includes(input.priority) || typeof input.summary !== 'string' || !input.summary.trim() || typeof input.is_duplicate !== 'boolean') {
      throw new Error('Invalid triage decision arguments.');
    }
    if (!allowStage) {
      return persistLog(ticketId, toolName, input, { staged: false, error: 'Run similar-ticket search and SLA lookup first, then stage the decision in a later tool-calling step.' });
    }
    const result = db.prepare(`UPDATE tickets SET status = 'TRIAGED', proposed_priority = ?, agent_summary = ?, is_duplicate = ?, manager_reviewed_at = NULL, updated_at = ? WHERE id = ? AND status != 'RESOLVED'`)
      .run(input.priority, input.summary.slice(0, 1200), input.is_duplicate ? 1 : 0, now(), ticketId);
    if (result.changes !== 1) throw new Error('Ticket was not found or has already been resolved.');
    return persistLog(ticketId, toolName, input, { staged: true, status: 'TRIAGED', proposedPriority: input.priority, requiresManagerApproval: true });
  }

  throw new Error(`Unknown agent tool: ${toolName}`);
}

export function recordAgentError(ticketId, message) {
  persistLog(ticketId, 'agent_error', {}, { error: message });
}

export function recordToolFailure(ticketId, toolName, toolInput, message) {
  return persistLog(ticketId, toolName, toolInput, { error: message });
}
