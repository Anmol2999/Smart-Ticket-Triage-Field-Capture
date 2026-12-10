import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { db } from '../db.js';
import { verifyPassword, createToken } from '../security.js';

const router = Router();
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

router.post('/login', loginLimit, async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const user = db.prepare('SELECT id, email, display_name AS displayName, role, password_hash AS passwordHash FROM users WHERE email = ?').get(email);
  if (!user || !(await verifyPassword(password, user.passwordHash))) return res.status(401).json({ error: 'Invalid email or password.' });
  const { passwordHash, ...safeUser } = user;
  res.json({ token: createToken(user), user: safeUser });
});

export default router;
