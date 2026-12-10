import { randomUUID } from 'node:crypto';
import { app } from './app.js';
import { config } from './config.js';

if (!config.jwtSecret) {
  console.warn('JWT_SECRET is unset. A random development-only secret will be used; set JWT_SECRET for stable sessions.');
  config.jwtSecret = `development-${randomUUID()}-${randomUUID()}`;
}

app.listen(config.port, () => console.log(`Smart Ticket Triage API listening at http://localhost:${config.port}`));
