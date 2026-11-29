import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

// Fichier dédié : `globalRateLimiter` est un singleton, il ne doit pas être
// partagé avec les autres scénarios de sécurité (compteurs par fenêtre).
import { globalRateLimiter } from '../src/config/security';

describe('Sécurité — limiteur global (100 requêtes / minute)', () => {
  it('autorise 100 requêtes puis répond 429', async () => {
    const app = express();
    app.use(globalRateLimiter);
    app.get('/', (_req, res) => res.json({ ok: true }));

    const statuses: number[] = [];
    for (let index = 0; index < 100; index += 1) {
      const response = await request(app).get('/');
      statuses.push(response.status);
    }
    expect(statuses.every((status) => status === 200)).toBe(true);

    const blocked = await request(app).get('/');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: 'rate_limit_exceeded',
      message: 'Trop de requêtes. Réessayez plus tard.',
    });
  });
});
