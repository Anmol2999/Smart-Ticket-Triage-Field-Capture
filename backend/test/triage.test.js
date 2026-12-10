import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const temporaryDir = mkdtempSync(path.join(tmpdir(), 'ticket-gemini-test-'));
process.env.DATABASE_FILE = path.join(temporaryDir, 'tickets.sqlite');
process.env.GEMINI_API_KEY = 'test-only-key';

const { db } = await import('../src/db.js');
const { triageTicket } = await import('../src/agent/triage.js');

test('Gemini investigates, stages a recommendation, and records tool results', async () => {
  const originalFetch = globalThis.fetch;
  const ticketId = 'test-ticket';
  const timestamp = new Date().toISOString();
  db.prepare('INSERT INTO users (id, email, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('test-user', 'test@example.com', 'Test Reporter', 'REPORTER', 'unused', timestamp);
  db.prepare('INSERT INTO tickets (id, created_by, title, description, priority, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(ticketId, 'test-user', 'VPN login fails', 'Field reporters cannot sign in.', 'MEDIUM', 'OPEN', timestamp, timestamp);

  const requests = [];
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    requests.push(request);
    assert.equal(new Headers(options.headers).get('x-goog-api-key'), 'test-only-key');
    const parts = requests.length === 1
      ? [
          { functionCall: { name: 'find_similar_tickets', args: { keywords: 'VPN login' } } },
          { functionCall: { name: 'check_sla_policy', args: { category: 'authentication' } } },
        ]
      : [{ functionCall: { name: 'stage_triage_decision', args: { ticket_id: ticketId, priority: 'HIGH', summary: 'Authentication outage for field reporters.', is_duplicate: false } } }];
    return new Response(JSON.stringify({ responseId: `response-${requests.length}`, candidates: [{ content: { role: 'model', parts } }] }), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const result = await triageTicket(ticketId);
    assert.equal(result.status, 'TRIAGED');
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].toolConfig.functionCallingConfig.allowedFunctionNames, ['find_similar_tickets', 'check_sla_policy']);
    assert.deepEqual(requests[1].toolConfig.functionCallingConfig.allowedFunctionNames, ['stage_triage_decision']);
    assert.equal(requests[1].contents[2].parts.length, 2);
    assert.equal(requests[1].contents[2].parts[0].functionResponse.name, 'find_similar_tickets');
    const ticket = db.prepare('SELECT status, proposed_priority AS proposedPriority, manager_reviewed_at AS managerReviewedAt FROM tickets WHERE id = ?').get(ticketId);
    assert.deepEqual(ticket, { status: 'TRIAGED', proposedPriority: 'HIGH', managerReviewedAt: null });
    const logs = db.prepare('SELECT tool_name AS name FROM agent_logs WHERE ticket_id = ? ORDER BY created_at').all(ticketId);
    assert.deepEqual(logs.map((log) => log.name).sort(), ['check_sla_policy', 'find_similar_tickets', 'stage_triage_decision']);
  } finally {
    globalThis.fetch = originalFetch;
    db.close();
    rmSync(temporaryDir, { recursive: true, force: true });
  }
});
