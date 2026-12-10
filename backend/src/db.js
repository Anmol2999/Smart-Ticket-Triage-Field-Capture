import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { config } from './config.js';

fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
export const db = new Database(config.databaseFile);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('REPORTER', 'MANAGER')),
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    created_by TEXT NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    image_url TEXT,
    priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'TRIAGED', 'RESOLVED')),
    agent_summary TEXT,
    is_duplicate INTEGER NOT NULL DEFAULT 0 CHECK (is_duplicate IN (0, 1)),
    proposed_priority TEXT CHECK (proposed_priority IN ('LOW', 'MEDIUM', 'HIGH')),
    manager_reviewed_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agent_logs (
    id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
    tool_name TEXT NOT NULL,
    tool_input TEXT NOT NULL,
    tool_output TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_tickets_created_at ON tickets(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_tickets_created_by ON tickets(created_by);
  CREATE INDEX IF NOT EXISTS idx_agent_logs_ticket ON agent_logs(ticket_id, created_at);

  CREATE TABLE IF NOT EXISTS sla_policies (
    category TEXT PRIMARY KEY,
    priority TEXT NOT NULL CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
    response_minutes INTEGER NOT NULL,
    description TEXT NOT NULL
  );
`);

const ticketColumns = new Set(db.prepare('PRAGMA table_info(tickets)').all().map((column) => column.name));
if (!ticketColumns.has('manager_reviewed_at')) db.exec('ALTER TABLE tickets ADD COLUMN manager_reviewed_at TEXT');

const defaultPolicies = [
  ['authentication', 'HIGH', 15, 'Authentication failures and account access outages are urgent.'],
  ['server', 'HIGH', 15, 'Server outages and broad service interruptions are urgent.'],
  ['network', 'HIGH', 30, 'Network-wide connectivity incidents require rapid response.'],
  ['data', 'HIGH', 30, 'Data loss or corruption requires rapid response.'],
  ['ui', 'MEDIUM', 240, 'User interface defects receive a same-day response.'],
  ['other', 'MEDIUM', 480, 'General issues receive a response within one business day.'],
];
const insertPolicy = db.prepare(`INSERT OR IGNORE INTO sla_policies (category, priority, response_minutes, description) VALUES (?, ?, ?, ?)`);
for (const policy of defaultPolicies) insertPolicy.run(...policy);
