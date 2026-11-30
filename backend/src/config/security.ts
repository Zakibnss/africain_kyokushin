import type { NextFunction, Request, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { env } from './env';

/**
 * Limites globales et par endpoint (Phase 9 — audit de sécurité).
 *
 * Les réponses sont volontairement neutres : aucun compteur ni fenêtre
 * n'est exposé au client. `standardHeaders: 'draft-7'` fournit les en-têtes
 * RateLimit sans dépendre de l'ancien format X-RateLimit.
 */
function tooManyRequests(_req: Request, res: Response): void {
  res.status(429).json({
    error: 'rate_limit_exceeded',
    message: 'Trop de requêtes. Réessayez plus tard.',
  });
}

const base = {
  standardHeaders: 'draft-7' as const,
  legacyHeaders: false,
  handler: tooManyRequests,
};

/** 100 req/min/IP sur l'ensemble de l'API (hors /health). */
export const globalRateLimiter = rateLimit({
  ...base,
  windowMs: 60_000,
  limit: 100,
});

/** 5 tentatives / 15 min / IP sur /api/auth/login (succès non comptés). */
export const loginRateLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60_000,
  limit: 5,
  skipSuccessfulRequests: true,
});

/** 20 requêtes / min / IP sur les endpoints publics (scan par registration_id). */
export const publicRateLimiter = rateLimit({
  ...base,
  windowMs: 60_000,
  limit: 20,
});

/** 10 imports / heure / utilisateur authentifié (clé = JWT subject). */
export const importRateLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60_000,
  limit: 10,
  keyGenerator: (req) => {
    const user = (req as Request & { user?: { id?: string } }).user;
    // ipKeyGenerator normalise les IPv6 (évite un contournement par /64).
    return user?.id ?? ipKeyGenerator(req.ip ?? 'unknown');
  },
});

/** En-têtes complémentaires, appliqués après helmet(). */
export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (env.isProduction) {
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=31536000; includeSubDomains; preload',
    );
  }
  next();
}
