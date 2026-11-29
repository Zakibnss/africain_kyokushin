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
  return { ...actual, computeMemberStatuses: vi.fn() };
});

import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { logAudit } from '../src/services/audit.service';
import { computeMemberStatuses } from '../src/modules/payments/payment-status.service';
import { ensureMemberQr, hashToken, revokeMemberQr } from '../src/services/qr.service';
import { publicRouter } from '../src/modules/public/public.routes';
import { errorHandler } from '../src/middleware/errorHandler';
import { chain } from './helpers/mocks';

const MEMBER = '55555555-5555-4555-8555-555555555555';
const TOKEN = 'opaque-token-never-stored';
const HASH = hashToken(TOKEN);
const PNG = Buffer.from('png-deja-emis');

function storageMock() {
  return {
    from: vi.fn(() => ({
      upload: vi.fn(async () => ({ error: null })),
      download: vi.fn(async () => ({ data: new Blob([PNG]), error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test' }, error: null })),
      remove: vi.fn(async () => ({ error: null })),
    })),
  };
}

describe('C.7 — QR : réutilisation, révocation et lecture publique', () => {
  beforeEach(() => {
    vi.mocked(supabaseAdmin.from).mockReset();
    vi.mocked(supabaseAdmin.rpc).mockReset();
    vi.mocked(logAudit).mockClear();
    vi.mocked(computeMemberStatuses).mockReset();
  });

  it('réutilise le PNG existant au lieu de régénérer un token (carte physique valide)', async () => {
    const storage = storageMock();
    Object.assign(supabaseAdmin, { storage });
    vi.mocked(supabaseAdmin.from).mockReturnValue(chain({
      data: { id: MEMBER, member_id: 'KYO-020', qr_token_hash: HASH, qr_token_revoked_at: null },
    }) as never);

    const png = await ensureMemberQr(MEMBER);

    expect(Buffer.from(png)).toEqual(PNG);
    expect(supabaseAdmin.from).toHaveBeenCalledWith('members');
    expect(storage.from).toHaveBeenCalledWith('qr-codes');
    expect(supabaseAdmin.from).not.toHaveBeenCalledWith('members', 'update');
  });

  it('exige une révocation explicite si le hash est actif mais le PNG manquant', async () => {
    const storage = storageMock();
    storage.from = vi.fn(() => ({
      upload: vi.fn(async () => ({ error: null })),
      download: vi.fn(async () => ({ data: null, error: new Error('not found') })),
      createSignedUrl: vi.fn(async () => ({ data: null, error: null })),
      remove: vi.fn(async () => ({ error: null })),
    }));
    Object.assign(supabaseAdmin, { storage });
    vi.mocked(supabaseAdmin.from).mockReturnValue(chain({
      data: { id: MEMBER, member_id: 'KYO-020', qr_token_hash: HASH, qr_token_revoked_at: null },
    }) as never);

    await expect(ensureMemberQr(MEMBER)).rejects.toMatchObject({
      status: 409, code: 'qr_png_missing',
    });
  });

  it('la révocation invalide le token et supprime le PNG', async () => {
    const remove = vi.fn(async () => ({ error: null }));
    Object.assign(supabaseAdmin, { storage: { from: vi.fn(() => ({ remove })) } });
    const update = vi.fn(() => ({
      eq: vi.fn(() => ({
        select: vi.fn(() => ({
          maybeSingle: vi.fn(async () => ({ data: { id: MEMBER }, error: null })),
        })),
      })),
    }));
    vi.mocked(supabaseAdmin.from).mockReturnValue({ update } as never);

    await revokeMemberQr(MEMBER, 'actor-1');

    expect(update).toHaveBeenCalledWith(expect.objectContaining({
      qr_token_revoked_at: expect.any(String),
    }));
    expect(remove).toHaveBeenCalledWith([`${MEMBER}.png`]);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'qr_revoked' }));
  });

  it('la fiche publique n’expose ni token ni hash et agrège statuts, repas et hébergement', async () => {
    const tables: Record<string, unknown> = {
      members: { id: MEMBER, member_id: 'KYO-020', first_name: 'Inès', last_name: 'Kaci', role: 'athlete', country_id: 1 },
      countries: { name: 'Algérie', iso2: 'DZ' },
      payment_types: [{ id: 1, code: 'kata', label: 'Kata' }],
      meal_distributions: [{ meal: 'breakfast' }],
      room_assignments: { room_id: 9 },
      rooms: { room_number: '203', block_id: 3 },
      accommodation_blocks: { name: 'Bloc C' },
    };
    vi.mocked(supabaseAdmin.from).mockImplementation((table: string) => chain({ data: tables[table] ?? null }) as never);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([
      ['kata', { payment_type: 'kata', amount_paid: 100, amount_expected: 100, status: 'paid', currency: 'DZD' }],
    ]) as never);

    const app = express();
    app.use('/api/public', publicRouter);
    app.use(errorHandler);

    const response = await request(app).get(`/api/public/participants/${TOKEN}`);

    expect(response.status).toBe(200);
    expect(response.body.participant.member_id).toBe('KYO-020');
    expect(response.body.payments).toEqual([{ type: 'kata', status: 'paid' }]);
    expect(response.body.meals_today.breakfast).toBe('distributed');
    expect(response.body.meals_today.dinner).toBe('not_distributed');
    expect(response.body.accommodation).toEqual({ block: 'Bloc C', room: '203' });
    expect(JSON.stringify(response.body)).not.toContain(TOKEN);
    expect(JSON.stringify(response.body)).not.toContain(HASH);
  });

  it('un token révoqué ou inconnu renvoie un 404 neutre', async () => {
    vi.mocked(supabaseAdmin.from).mockImplementation((table: string) =>
      chain({ data: table === 'members' ? null : [] }) as never,
    );
    const app = express();
    app.use('/api/public', publicRouter);
    app.use(errorHandler);

    const response = await request(app).get('/api/public/participants/ancien-token');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'invalid_token', message: 'QR code invalide ou révoqué.' });
  });
});
