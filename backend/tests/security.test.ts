import express, { type Request, type RequestHandler } from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAnon', () => ({
  supabaseAnon: {
    auth: {
      signInWithPassword: vi.fn(async () => ({ data: {}, error: new Error('invalid credentials') })),
    },
  },
}));

import app from '../src/app';
import { env } from '../src/config/env';
import { importRateLimiter, securityHeaders } from '../src/config/security';
import { publicIpRateLimiter } from '../src/modules/public/public.routes';
import { errorHandler } from '../src/middleware/errorHandler';
import { logServerError, redact } from '../src/utils/log';

const production = env.isProduction;

function limiterApp(limiter: RequestHandler, user?: { id: string }) {
  const app = express();
  if (user) {
    app.use((req, _res, next) => {
      (req as Request & { user?: { id: string } }).user = user;
      next();
    });
  }
  app.use(limiter);
  app.get('/', (_req, res) => res.json({ ok: true }));
  return app;
}

afterEach(() => {
  env.isProduction = production;
  vi.restoreAllMocks();
});

describe('Sécurité — en-têtes, CORS, corps JSON', () => {
  it('applique CSP stricte et les en-têtes de défense sans X-Powered-By', async () => {
    const response = await request(app).get('/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(String(response.headers['content-security-policy'])).toContain("default-src 'self'");
    expect(String(response.headers['content-security-policy'])).toContain("object-src 'none'");
    expect(String(response.headers['content-security-policy'])).toContain("frame-ancestors 'none'");
  });

  it('n’autorise que l’origine FRONTEND_URL', async () => {
    const allowed = await request(app).get('/health').set('Origin', env.FRONTEND_URL);
    const denied = await request(app).get('/health').set('Origin', 'https://attaquant.test');

    expect(allowed.headers['access-control-allow-origin']).toBe(env.FRONTEND_URL);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    // Origine statique : jamais '*' et jamais l'origine de l'appelant, même hostile.
    expect(denied.headers['access-control-allow-origin']).toBe(env.FRONTEND_URL);
    expect(denied.headers['access-control-allow-origin']).not.toBe('https://attaquant.test');
  });

  it('ajoute HSTS uniquement en production', async () => {
    const dev = await request(app).get('/health');
    expect(dev.headers['strict-transport-security']).toBeUndefined();

    env.isProduction = true;
    const prod = await request(app).get('/health');
    expect(prod.headers['strict-transport-security']).toContain('max-age=31536000');
    expect(prod.headers['strict-transport-security']).toContain('includeSubDomains');
  });

  it('rejette un corps JSON supérieur à 1 Mo avec un 413 sans stack', async () => {
    const response = await request(app)
      .post('/api/login')
      .send({ email: 'test@example.test', password: 'x'.repeat(1024 * 1024 + 1) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      error: 'bad_request',
      message: 'Corps JSON trop volumineux (1 Mo maximum).',
    });
  });
});

describe('Sécurité — limitation de débit', () => {
  it('limite /api/auth/login à 5 tentatives par fenêtre de 15 minutes', async () => {
    const body = { email: 'test@example.test', password: 'wrong-password' };
    const statuses: number[] = [];
    for (let index = 0; index < 6; index += 1) {
      const response = await request(app).post('/api/login').send(body);
      statuses.push(response.status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429]);
  });

  it('limite les endpoints publics à 20 requêtes par minute et par IP', async () => {
    const app = limiterApp(publicIpRateLimiter);
    const statuses: number[] = [];
    for (let index = 0; index < 21; index += 1) {
      const response = await request(app).get('/');
      statuses.push(response.status);
    }
    expect(statuses.slice(0, 20).every((status) => status === 200)).toBe(true);
    expect(statuses[20]).toBe(429);
  });

  it('limite les imports à 10 par heure et par utilisateur', async () => {
    const userApp = limiterApp(importRateLimiter, { id: 'user-a' });
    const otherApp = limiterApp(importRateLimiter, { id: 'user-b' });
    const statuses: number[] = [];
    for (let index = 0; index < 11; index += 1) {
      const response = await request(userApp).get('/');
      statuses.push(response.status);
    }
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
    expect((await request(otherApp).get('/')).status).toBe(200);
  });

});

describe('Sécurité — journaux et réponses d’erreur', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('réduit tokens, JWT, mots de passe, clés de service et hashes QR', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature-abc123';
    const hash = 'a'.repeat(64);
    const input = [
      'Bearer abcdef123456789',
      jwt,
      'password=SuperSecret123',
      'SUPABASE_SERVICE_ROLE_KEY=super-secret-value-1234',
      `qr_hash=${hash}`,
    ].join(' | ');

    const output = redact(input);

    expect(output).not.toContain('abcdef123456789');
    expect(output).not.toContain(jwt);
    expect(output).not.toContain('SuperSecret123');
    expect(output).not.toContain('super-secret-value-1234');
    expect(output).not.toContain(hash);
    expect(output).toContain('Bearer ***');
    expect(output).toContain('[jwt]');
    expect(output).toContain('password=***');
  });

  it('ne journalise ni stack brute ni secret via logServerError', () => {
    const error = new Error('Connexion avec password=hunter2 et Bearer secrettoken123');
    logServerError('test', error);

    const logged = vi.mocked(console.error).mock.calls.flat().join(' ');
    expect(logged).toContain('[test]');
    expect(logged).not.toContain('hunter2');
    expect(logged).not.toContain('secrettoken123');
  });

  it('ne renvoie ni message ni stack des erreurs 500 en production', async () => {
    env.isProduction = true;
    const failing = express();
    failing.get('/', () => {
      throw new Error('password=VerySecretValue et Bearer tokensecret');
    });
    failing.use(errorHandler);

    const response = await request(failing).get('/');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ error: 'internal_error', message: 'Erreur interne du serveur.' });
    expect(JSON.stringify(response.body)).not.toContain('VerySecretValue');
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ');
    expect(logged).not.toContain('VerySecretValue');
  });

  it('applique aussi les en-têtes complémentaires via securityHeaders', async () => {
    const app = express();
    app.use(securityHeaders);
    app.get('/', (_req, res) => res.json({ ok: true }));

    const response = await request(app).get('/');
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['permissions-policy']).toContain('geolocation=()');
  });
});
