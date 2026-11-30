import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});
vi.mock('../src/services/audit.service', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return { ...actual, computeMemberStatuses: vi.fn(async () => new Map()) };
});

import { errorHandler } from '../src/middleware/errorHandler';
import {
  publicIpRateLimiter,
  publicRouter,
  registrationRateLimiter,
} from '../src/modules/public/public.routes';
import { logAudit } from '../src/services/audit.service';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { chain } from './helpers/mocks';

const MEMBER = '11111111-1111-4111-8111-111111111111';
const REVOKED_AT = '2026-02-01T00:00:00.000Z';

function scanApp(): express.Express {
  const app = express();
  // `1` (et non `true`) : X-Forwarded-For est pris en compte sans permettre
  // n'importe quel hop de contourner le rate-limit IP.
  app.set('trust proxy', 1);
  app.use('/api/public', publicRouter);
  app.use(errorHandler);
  return app;
}

/** Rend une fiche complète ; `revoked` simule un QR révoqué. */
function mockMember(registrationId: string, revoked: boolean): void {
  const tables: Record<string, unknown> = {
    members: {
      id: MEMBER,
      member_id: registrationId,
      first_name: 'Amine',
      last_name: 'Bouzid',
      role: 'athlete',
      country_id: 1,
      qr_token_revoked_at: revoked ? REVOKED_AT : null,
    },
    countries: { name: 'Algérie', iso2: 'DZ' },
    payment_types: [],
    meal_distributions: [],
    room_assignments: null,
  };
  vi.mocked(supabaseAdmin.from).mockImplementation(
    (table: string) => chain({ data: tables[table] ?? null }) as never,
  );
}

const scan = (registrationId: string, ip = '10.0.0.1') =>
  request(scanApp())
    .get(`/api/public/participants/scan/${encodeURIComponent(registrationId)}`)
    .set('X-Forwarded-For', ip);

describe('Public — scan par registration_id', () => {
  beforeEach(() => {
    vi.mocked(supabaseAdmin.from).mockReset();
    vi.mocked(logAudit).mockClear();
    publicIpRateLimiter.resetKey('10.0.0.1');
    publicIpRateLimiter.resetKey('10.0.0.2');
    publicIpRateLimiter.resetKey('10.0.0.3');
  });

  it('200 sur un registration_id valide', async () => {
    mockMember('KYK-001', false);

    const response = await scan('KYK-001');

    expect(response.status).toBe(200);
    expect(response.body.participant.member_id).toBe('KYK-001');
  });

  it('200 en minuscules (comparaison case-insensitive)', async () => {
    mockMember('KYK-001', false);

    const response = await scan('kyk-001');

    expect(response.status).toBe(200);
    expect(response.body.participant.member_id).toBe('KYK-001');
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ registration_id: 'KYK-001' }),
      }),
    );
  });

  it('404 neutre sur un ID inconnu', async () => {
    vi.mocked(supabaseAdmin.from).mockImplementation(
      (table: string) => chain({ data: table === 'members' ? null : [] }) as never,
    );

    const response = await scan('KYK-999');

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('invalid_registration');
  });

  it('404 neutre sur un ID révoqué', async () => {
    mockMember('KYK-002', true);

    const response = await scan('KYK-002');

    expect(response.status).toBe(404);
    expect(response.body.error).toBe('invalid_registration');
  });

  it('400 invalid_format sur un ID mal formé', async () => {
    mockMember('KYK-001', false);

    const response = await scan('!!invalid!!');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('invalid_format');
  });

  it('429 à la 21ᵉ requête depuis la même IP', async () => {
    mockMember('KYK-003', false);
    registrationRateLimiter.resetKey('registration:KYK-003');

    let lastStatus = 0;
    for (let i = 0; i < 21; i += 1) {
      lastStatus = (await scan('KYK-003', '10.0.0.1')).status;
    }

    expect(lastStatus).toBe(429);
  });

  it('429 à la 61ᵉ requête sur le même ID même avec des IP propres', async () => {
    mockMember('KYK-004', false);
    registrationRateLimiter.resetKey('registration:KYK-004');

    let lastStatus = 0;
    for (let i = 0; i < 61; i += 1) {
      const ip = `10.0.0.${(i % 3) + 1}`;
      lastStatus = (await scan('KYK-004', ip)).status;
      // Chaque IP reste sous la limite : seul le compteur par ID doit saturier.
      publicIpRateLimiter.resetKey(ip);
    }

    expect(lastStatus).toBe(429);
  });
});
