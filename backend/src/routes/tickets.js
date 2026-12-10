import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { db } from '../db.js';
import { config } from '../config.js';
import { authenticate, requireRole } from '../middleware/auth.js';
import { imageUpload } from '../middleware/upload.js';
import { triageTicket } from '../agent/triage.js';

const router = Router();
const now = () => new Date().toISOString();
const PRIORITIES = new Set(['LOW', 'MEDIUM', 'HIGH']);
const STATUSES = new Set(['TRIAGED', 'RESOLVED']);

function serializeTicket(ticket) {
  return {
    ...ticket,
    imageUrl: ticket.imageUrl ? `/api/tickets/${ticket.id}/image` : null,
    isDuplicate: Boolean(ticket.isDuplicate),
    agentLogs: ticket.agentLogs || [],
  };
}

router.post('/', authenticate, requireRole('REPORTER'), imageUpload.single('image'), (req, res) => {
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  if (!title || title.length > 200) return res.status(400).json({ error: 'Title is required and must be 200 characters or fewer.' });
  if (!description || description.length > 10000) return res.status(400).json({ error: 'Description is required and must be 10,000 characters or fewer.' });
  const id = randomUUID();
  const createdAt = now();
  const imageUrl = req.file ? req.file.filename : null;
  db.prepare(`INSERT INTO tickets (id, created_by, title, description, image_url, priority, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'MEDIUM', 'OPEN', ?, ?)`)
    .run(id, req.user.id, title, description, imageUrl, createdAt, createdAt);
  res.status(201).json({ ticket: serializeTicket({ id, title, description, imageUrl, priority: 'MEDIUM', status: 'OPEN', agentSummary: null, isDuplicate: false, managerReviewedAt: null, createdAt, updatedAt: createdAt }) });
});

router.get('/:id/image', authenticate, (req, res, next) => {
  const ticket = db.prepare('SELECT created_by AS createdBy, image_url AS imageUrl FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (req.user.role !== 'MANAGER' && ticket.createdBy !== req.user.id) return res.status(403).json({ error: 'You cannot view this attachment.' });
  if (!ticket.imageUrl) return res.status(404).json({ error: 'This ticket has no image attachment.' });
  const filename = path.basename(ticket.imageUrl);
  res.sendFile(path.join(config.uploadDir, filename), { headers: { 'Cache-Control': 'private, no-store' } }, (error) => {
    if (error && !res.headersSent) next(error);
  });
});

router.get('/', authenticate, (req, res) => {
  const allTickets = req.user.role === 'MANAGER';
  const rows = db.prepare(`
    SELECT t.id, t.title, t.description, t.image_url AS imageUrl, t.priority, t.status,
           t.agent_summary AS agentSummary, t.is_duplicate AS isDuplicate,
           t.proposed_priority AS proposedPriority, t.created_at AS createdAt,
           t.manager_reviewed_at AS managerReviewedAt, t.updated_at AS updatedAt,
           u.id AS reporterId, u.display_name AS reporterName
    FROM tickets t JOIN users u ON u.id = t.created_by
    ${allTickets ? '' : 'WHERE t.created_by = ?'}
    ORDER BY t.created_at DESC
  `).all(...(allTickets ? [] : [req.user.id]));
  const logsFor = db.prepare(`SELECT id, tool_name AS toolName, tool_input AS toolInput, tool_output AS toolOutput, created_at AS createdAt FROM agent_logs WHERE ticket_id = ? ORDER BY created_at ASC`);
  const tickets = rows.map((row) => serializeTicket({
    ...row,
    agentLogs: allTickets ? logsFor.all(row.id).map((log) => ({
      ...log,
      toolInput: JSON.parse(log.toolInput),
      toolOutput: JSON.parse(log.toolOutput),
    })) : [],
  }));
  res.json({ tickets });
});

router.post('/:id/triage', authenticate, requireRole('MANAGER'), async (req, res, next) => {
  try {
    const ticket = db.prepare('SELECT id, status FROM tickets WHERE id = ?').get(req.params.id);
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
    const result = await triageTicket(ticket.id);
    const updated = db.prepare(`SELECT id, title, description, image_url AS imageUrl, priority, status, agent_summary AS agentSummary, is_duplicate AS isDuplicate, proposed_priority AS proposedPriority, manager_reviewed_at AS managerReviewedAt, created_at AS createdAt, updated_at AS updatedAt FROM tickets WHERE id = ?`).get(ticket.id);
    res.json({ ticket: serializeTicket(updated), agent: result });
  } catch (error) {
    if (error.message === 'Ticket not found.') return res.status(404).json({ error: error.message });
    if (error.message.includes('not configured')) return res.status(503).json({ error: error.message });
    if (error.message.includes('Resolved')) return res.status(409).json({ error: error.message });
    next(error);
  }
});

router.patch('/:id/approve', authenticate, requireRole('MANAGER'), (req, res) => {
  const status = req.body?.status || 'TRIAGED';
  const ticket = db.prepare('SELECT id, status, proposed_priority, manager_reviewed_at AS managerReviewedAt FROM tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (ticket.status !== 'TRIAGED') return res.status(409).json({ error: 'Only triaged tickets can be approved or resolved.' });
  if (!STATUSES.has(status)) return res.status(400).json({ error: 'Status must be TRIAGED or RESOLVED.' });
  if (ticket.managerReviewedAt && status !== 'RESOLVED') return res.status(409).json({ error: 'This recommendation has already been reviewed. You can still resolve the ticket.' });
  const priority = req.body?.priority || ticket.proposed_priority;
  if (!PRIORITIES.has(priority)) return res.status(400).json({ error: 'Priority must be LOW, MEDIUM, or HIGH.' });
  db.prepare('UPDATE tickets SET status = ?, priority = ?, manager_reviewed_at = ?, updated_at = ? WHERE id = ?').run(status, priority, now(), now(), ticket.id);
  const updated = db.prepare(`SELECT id, title, description, image_url AS imageUrl, priority, status, agent_summary AS agentSummary, is_duplicate AS isDuplicate, proposed_priority AS proposedPriority, manager_reviewed_at AS managerReviewedAt, created_at AS createdAt, updated_at AS updatedAt FROM tickets WHERE id = ?`).get(ticket.id);
  res.json({ ticket: serializeTicket(updated) });
});

export default router;
