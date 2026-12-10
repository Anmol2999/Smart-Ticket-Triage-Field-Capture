import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const here = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(here, '..');
const resolveFromBackend = (value, fallback) => path.resolve(backendRoot, value || fallback);

export const config = {
  port: Number(process.env.PORT || 4000),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  databaseFile: resolveFromBackend(process.env.DATABASE_FILE, './data/tickets.sqlite'),
  uploadDir: resolveFromBackend(process.env.UPLOAD_DIR, './uploads'),
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  apiPublicOrigin: process.env.API_PUBLIC_ORIGIN || `http://localhost:${Number(process.env.PORT || 4000)}`,
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
};

if (process.env.NODE_ENV === 'production' && config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters in production.');
}
