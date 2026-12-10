import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import multer from 'multer';
import { config } from '../config.js';

fs.mkdirSync(config.uploadDir, { recursive: true });
const extensions = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif' };
const storage = multer.diskStorage({
  destination: (_req, _file, done) => done(null, config.uploadDir),
  filename: (_req, file, done) => done(null, `${randomUUID()}${extensions[file.mimetype] || '.img'}`),
});

export const imageUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, done) => {
    if (!Object.hasOwn(extensions, file.mimetype)) return done(new Error('Only image attachments are allowed.'));
    done(null, true);
  },
});
