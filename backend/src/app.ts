import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env';
import { globalRateLimiter, securityHeaders } from './config/security';
import { adminRouter } from './modules/admin/admin.routes';
import { authRouter } from './modules/auth/auth.routes';
import { getCountries } from './modules/members/members.controller';
import { accountingRouter } from './modules/accounting';
import { accommodationRouter } from './modules/accommodation';
import { cateringRouter } from './modules/catering';
import { membersRouter } from './modules/members';
import { paymentStatusRouter } from './modules/payment-status';
import { paymentsRouter } from './modules/payments';
import { publicRouter } from './modules/public/public.routes';
import { qrRouter } from './modules/qr/qr.routes';
import { receiptsRouter } from './modules/receipts';
import { reportsRouter } from './modules/reports';
import { authenticate } from './middleware/auth';
import { errorHandler } from './middleware/errorHandler';

const app = express();

app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: env.isProduction ? [] : null,
      },
    },
    hsts: env.isProduction
      ? { maxAge: 31_536_000, includeSubDomains: true, preload: true }
      : false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }),
);
app.use(securityHeaders);
app.use(
  cors({
    origin: env.FRONTEND_URL,
    credentials: true,
    // Nécessaire pour que le navigateur lise le nom de fichier des téléchargements
    // (PNG QR, exports) renvoyés par Content-Disposition.
    exposedHeaders: ['Content-Disposition'],
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(globalRateLimiter);

// Health check exposé à la racine (compatibilité locale et tests) et sous
// /api/health (route attendue par Vercel, qui route tout le backend vers /api/*).
app.get(['/health', '/api/health'], (_req, res) => {
  const timestamp = new Date().toISOString();
  res.status(200).json({ status: 'ok', service: 'kyokushin-event-manager', time: timestamp, timestamp });
});

// Le routeur est monté deux fois : /api (routes historiques /api/login, /api/me)
// et /api/auth (URLs documentées /api/auth/login, /api/auth/me, /api/auth/logout).
app.use('/api', authRouter);
app.use('/api/auth', authRouter);
// Raccourci utilisé par les formulaires (équivalent de /api/members/countries).
app.get('/api/countries', authenticate, getCountries);
app.use('/api/admin', adminRouter);
app.use('/api/qr', qrRouter);
app.use('/api/public', publicRouter);

// Module Membres complet (CRUD + import + URL publique contrôlée).
app.use('/api/members', membersRouter);

// Hébergement : module complet (Phase 3), toutes les routes authentifiées.
app.use('/api/accommodation', accommodationRouter);
// Restauration : module complet (Phase 4), validation atomique via RPC.
app.use('/api/catering', cateringRouter);
// Modules métier (tous authentifiés). `/api/payment-status` reste un alias
// historique sans logique ; les rapports financiers sont complets (Phase 8).
app.use('/api/payments', paymentsRouter);
app.use('/api/receipts', receiptsRouter);
app.use('/api/payment-status', paymentStatusRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/accounting', accountingRouter);

app.use((_req, res) => {
  res.status(404).json({ error: 'not_found', message: 'Route inconnue.' });
});

app.use(errorHandler);

// Aucun app.listen() ici : sur Vercel, la fonction serverless (`backend/api/index.ts`)
// exporte cette application et la plateforme gère l'écoute.
// Le démarrage local reste dans `src/server.ts`.
export default app;
