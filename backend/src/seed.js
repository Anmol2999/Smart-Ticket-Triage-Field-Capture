import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { hashPassword } from './security.js';

const seedUsers = [
  { email: 'reporter@example.com', displayName: 'Demo Reporter', role: 'REPORTER', password: 'Reporter123!' },
  { email: 'manager@example.com', displayName: 'Demo Manager', role: 'MANAGER', password: 'Manager123!' },
];

for (const seedUser of seedUsers) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(seedUser.email);
  if (!existing) {
    const hash = await hashPassword(seedUser.password);
    db.prepare('INSERT INTO users (id, email, display_name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), seedUser.email, seedUser.displayName, seedUser.role, hash, new Date().toISOString());
  }
}

console.log('Seed complete. Local demo accounts: reporter@example.com / Reporter123! and manager@example.com / Manager123!');
