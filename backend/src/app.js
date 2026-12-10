import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { config } from './config.js';
import authRoutes from './routes/auth.js';
import ticketRoutes from './routes/tickets.js';
import { errorHandler, notFound } from './middleware/errors.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      connectSrc: ["'self'", config.apiPublicOrigin, ...(process.env.NODE_ENV === 'production' ? [] : ['ws:'])],
      imgSrc: ["'self'", 'data:', 'blob:'],
    },
  },
}));
app.use(cors({ origin: config.clientOrigin, credentials: false }));
app.use(express.json({ limit: '1mb' }));
app.get('/health', (_req, res) => res.json({ status: 'ok', service: 'smart-ticket-triage-api' }));
app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use(notFound);
app.use(errorHandler);

export { app };
