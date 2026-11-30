import express from 'express';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, _res: any, next: any) => {
    req.user = {
      id: '99999999-9999-4999-8999-999999999999',
      email: 'admin@test.local',
      display_name: 'Admin',
      roles: ['admin'],
    };
    next();
  },
  currentUser: (req: any) => req.user,
}));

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
import { publicRouter } from '../src/modules/public/public.routes';
import { qrRouter } from '../src/modules/qr/qr.routes';
import { logAudit } from '../src/services/audit.service';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { chain } from './helpers/mocks';

const MEMBER = '22222222-2222-4222-8222-222222222222';
const REGISTRATION = 'KYK-001';
let revokedAt: string | null = null;

function memberRow() {
  return {
    id: MEMBER,
    member_id: REGISTRATION,
    first_name: 'Nadia',
    last_name: 'Meziane',
    role: 'athlete',
    country_id: 1,
    qr_token_revoked_at: revokedAt,
  };
}

function installMocks(): void {
  const upload = vi.fn(async () => ({ error: null }));
  const remove = vi.fn(async () => ({ error: null }));
  Object.assign(supabaseAdmin, {
    storage: {
      from: vi.fn(() => ({
        upload,
        remove,
        download: vi.fn(async () => ({ data: null, error: null })),
      })),
    },
  });

  vi.mocked(supabaseAdmin.from).mockImplementation((table: string) => {
    if (table !== 'members') {
      const otherTables: Record<string, unknown> = {
        countries: { name: 'Algérie', iso2: 'DZ' },
        payment_types: [],
        meal_distributions: [],
        room_assignments: null,
      };
      return chain({ data: otherTables[table] ?? null }) as never;
    }

    const builder = chain({ data: memberRow() });
    builder.select = vi.fn((columns?: string) => {
      // validateMemberIds sélectionne exactement `id, member_id` (sans état QR).
      if (columns === 'id, member_id') {
        return chain({ data: [{ id: MEMBER, member_id: REGISTRATION }] }) as never;
      }
      return chain({ data: memberRow() }) as never;
    });
    builder.update = vi.fn((values: Record<string, unknown>) => {
      if ('qr_token_revoked_at' in values) {
        revokedAt = values.qr_token_revoked_at as string | null;
      }
      return chain({ data: { id: MEMBER } }) as never;
    });
    return builder as never;
  });
}

function app(): express.Express {
  const instance = express();
  instance.use(express.json());
  instance.use('/api/qr', qrRouter);
  instance.use('/api/public', publicRouter);
  instance.use(errorHandler);
  return instance;
}

describe('QR — cycle révocation / réactivation', () => {
  beforeEach(() => {
    revokedAt = null;
    vi.mocked(supabaseAdmin.from).mockReset();
    vi.mocked(logAudit).mockClear();
    installMocks();
  });

  it('génère → révoque → bloque → réactive → rend à nouveau la fiche', async () => {
    const api = app();
    const body = { member_ids: [MEMBER] };
    const scanUrl = `/api/public/participants/scan/${REGISTRATION}`;

    const generated = await request(api).post('/api/qr/generate').send(body);
    expect(generated.status).toBe(200);
    expect(generated.headers['content-type']).toContain('image/png');

    const activeScan = await request(api).get(scanUrl);
    expect(activeScan.status).toBe(200);

    const revoked = await request(api).post('/api/qr/revoke').send(body);
    expect(revoked.status).toBe(200);
    expect(revoked.body.revoked).toBe(1);
    expect(revokedAt).not.toBeNull();

    const revokedScan = await request(api).get(scanUrl);
    expect(revokedScan.status).toBe(404);
    expect(revokedScan.body.error).toBe('invalid_registration');

    const blockedGeneration = await request(api).post('/api/qr/generate').send(body);
    expect(blockedGeneration.status).toBe(409);
    expect(blockedGeneration.body.error).toBe('qr_revoked');

    const reactivated = await request(api).post('/api/qr/reactivate').send(body);
    expect(reactivated.status).toBe(200);
    expect(reactivated.body.reactivated).toBe(1);
    expect(revokedAt).toBeNull();

    const finalScan = await request(api).get(scanUrl);
    expect(finalScan.status).toBe(200);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'qr_reactivated' }),
    );
  });

  it('un generate avec unrevoke:true réactive sans passer par /reactivate', async () => {
    revokedAt = '2026-03-01T00:00:00.000Z';
    const api = app();

    const generated = await request(api)
      .post('/api/qr/generate')
      .send({ member_ids: [MEMBER], unrevoke: true });

    expect(generated.status).toBe(200);
    expect(revokedAt).toBeNull();
  });
});
