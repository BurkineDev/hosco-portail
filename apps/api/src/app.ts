import express from 'express';
import path from 'node:path';
import helmet from 'helmet';
import cors from 'cors';
import { pinoHttp } from 'pino-http';
import rateLimit from 'express-rate-limit';
import { toNodeHandler } from 'better-auth/node';
import { allowedOrigins, config, isAllowedOrigin } from './config.js';
import { auth } from './auth.js';
import { pool } from './db/client.js';
import { logger } from './lib/logger.js';
import { errorHandler, forbidden, notFound } from './lib/errors.js';
import { devOutbox } from './lib/mailer.js';
import { activationRouter } from './modules/activation.js';
import { bookingRouter } from './modules/booking.js';
import { patientRouter } from './modules/patient.js';
import { staffRouter } from './modules/staff.js';
import { adminRouter } from './modules/admin.js';
import { filesRouter } from './modules/documents.js';
import { publicBookingRouter } from './modules/public-booking.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? (config.NODE_ENV === 'production' ? 1 : 0)));

  const hsts = config.NODE_ENV === 'production' ? { maxAge: 31536000, includeSubDomains: true } : false;
  // API : politique la plus stricte (aucun contenu actif)
  app.use('/api', helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, hsts }));
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === '/api/health' }, serializers: { req: (r) => ({ method: r.method, url: r.url?.split('?')[0] }), res: (r) => ({ statusCode: r.statusCode }) } }));

  // Better Auth doit recevoir le corps brut : monté AVANT express.json()
  app.all('/api/auth/{*splat}', toNodeHandler(auth));

  app.use(express.json({ limit: '100kb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: Number(process.env.API_RATE_LIMIT ?? 300), standardHeaders: 'draft-8', legacyHeaders: false }));
  app.use('/api', (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  // Défense CSRF en profondeur (en plus des cookies SameSite=Lax) : toute écriture doit venir de l'application.
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin && !isAllowedOrigin(origin)) return next(forbidden('Origine non autorisée'));
    next();
  });

  app.get('/api/health', async (_req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  });

  app.get('/api/public-config', (_req, res) => res.json({ demoMode: config.DEMO_MODE }));

  app.use('/api/activation', activationRouter);
  app.use('/api/public', publicBookingRouter);
  app.use('/api/booking', bookingRouter);
  app.use('/api/me', patientRouter);
  app.use('/api/staff', staffRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/files', filesRouter);

  if (config.DEMO_MODE) {
    // Boîte d'envoi de démonstration : aucune donnée réelle n'est utilisée en démo.
    app.get('/api/dev/mailbox', (_req, res) => res.json(devOutbox()));
  }

  app.use('/api', (_req, _res, next) => next(notFound()));

  if (config.WEB_DIST) {
    // Site Angular servi sur la même origine (cookies SameSite=Lax sans configuration inter-domaines)
    const dist = path.resolve(config.WEB_DIST);
    app.use(helmet({
      hsts,
      contentSecurityPolicy: { useDefaults: false, directives: {
        defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"],
        frameAncestors: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], objectSrc: ["'none'"],
      } },
    }));
    app.use(express.static(dist, { index: false, maxAge: '7d', setHeaders: (res, file) => { if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get('/{*splat}', (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(dist, 'index.html')); });
  }
  app.use(errorHandler);
  return app;
}
