import express from 'express';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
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

import { computeMemberStatuses } from '../src/modules/payments/payment-status.service';
import { publicRouter } from '../src/modules/public/public.routes';
import { errorHandler } from '../src/middleware/errorHandler';
import { logAudit } from '../src/services/audit.service';
import {
  buildScanUrl,
  ensureMemberQr,
  generateQrPngBuffer,
  revokeMemberQr,
} from '../src/services/qr.service';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { chain } from './helpers/mocks';

const MEMBER = '55555555-5555-4555-8555-555555555555';
const REGISTRATION = 'KYO-020';
const REVOKED_AT = '2026-01-01T00:00:00.000Z';

function storageMock(downloaded: Blob | null = null) {
  const upload = vi.fn(async () => ({ error: null }));
  const remove = vi.fn(async () => ({ error: null }));
  return {
    upload,
    remove,
    from: vi.fn(() => ({
      upload,
      download: vi.fn(async () => ({ data: downloaded, error: null })),
      remove,
    })),
  };
}

function scanApp(): express.Express {
  const app = express();
  app.use('/api/public', publicRouter);
  app.use(errorHandler);
  return app;
}

function mockPublicTables(overrides: Record<string, unknown> = {}): void {
  const tables: Record<string, unknown> = {
    members: {
      id: MEMBER,
      member_id: REGISTRATION,
      first_name: 'Inès',
      last_name: 'Kaci',
      role: 'athlete',
      country_id: 1,
      qr_token_revoked_at: null,
      ...overrides,
    },
    countries: { name: 'Algérie', iso2: 'DZ' },
    payment_types: [{ id: 1, code: 'kata', label: 'Kata' }],
    meal_distributions: [{ meal: 'breakfast' }],
    room_assignments: { room_id: 9 },
    rooms: { room_number: '203', block_id: 3 },
    accommodation_blocks: { name: 'Bloc C' },
  };
  vi.mocked(supabaseAdmin.from).mockImplementation(
    (table: string) => chain({ data: tables[table] ?? null }) as never,
  );
}

describe('C.7 — QR : URL déterministe, révocation et lecture publique', () => {
  beforeEach(() => {
    vi.mocked(supabaseAdmin.from).mockReset();
    vi.mocked(supabaseAdmin.rpc).mockReset();
    vi.mocked(logAudit).mockClear();
    vi.mocked(computeMemberStatuses).mockReset();
  });

  it('génère un PNG identique dont le QR contient /scan/<registration_id>', async () => {
    const first = await generateQrPngBuffer('KYK-001');
    const second = await generateQrPngBuffer('KYK-001');

    expect(Buffer.from(first)).toEqual(Buffer.from(second));

    const png = PNG.sync.read(first);
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(decoded?.data).toBe(buildScanUrl('KYK-001'));
    expect(decoded?.data).toContain('/scan/KYK-001');
  });

  it('ensureMemberQr uploade le PNG déterministe en upsert sans écrire de hash', async () => {
    const storage = storageMock();
    Object.assign(supabaseAdmin, { storage });
    const builder = chain({
      data: { id: MEMBER, member_id: REGISTRATION, qr_token_revoked_at: null },
    });
    vi.mocked(supabaseAdmin.from).mockReturnValue(builder as never);

    const png = await ensureMemberQr(MEMBER);

    expect(storage.from).toHaveBeenCalledWith('qr-codes');
    expect(storage.upload).toHaveBeenCalledWith(
      `${REGISTRATION}.png`,
      png,
      expect.objectContaining({ upsert: true, contentType: 'image/png' }),
    );
    expect(builder.update).not.toHaveBeenCalled();
  });

  it('refuse 409 qr_revoked tant que le QR n’est pas réactivé', async () => {
    const storage = storageMock();
    Object.assign(supabaseAdmin, { storage });
    vi.mocked(supabaseAdmin.from).mockReturnValue(
      chain({
        data: { id: MEMBER, member_id: REGISTRATION, qr_token_revoked_at: REVOKED_AT },
      }) as never,
    );

    await expect(ensureMemberQr(MEMBER)).rejects.toMatchObject({
      status: 409,
      code: 'qr_revoked',
    });
    expect(storage.upload).not.toHaveBeenCalled();
  });

  it('unrevoke:true réactive le membre et régénère le PNG', async () => {
    const storage = storageMock();
    Object.assign(supabaseAdmin, { storage });
    const builder = chain({
      data: { id: MEMBER, member_id: REGISTRATION, qr_token_revoked_at: REVOKED_AT },
    });
    vi.mocked(supabaseAdmin.from).mockReturnValue(builder as never);

    await ensureMemberQr(MEMBER, { unrevoke: true });

    expect(builder.update).toHaveBeenCalledWith({ qr_token_revoked_at: null });
    expect(storage.upload).toHaveBeenCalled();
  });

  it('la révocation invalide le scan et supprime le PNG', async () => {
    const storage = storageMock();
    Object.assign(supabaseAdmin, { storage });
    // revokeMemberQr lit d'abord le member_id (nom du fichier Storage), puis
    // met à jour qr_token_revoked_at.
    const lookup = chain({
      data: { id: MEMBER, member_id: REGISTRATION, qr_token_revoked_at: null },
    });
    const update = chain({ data: { id: MEMBER }, error: null });
    vi.mocked(supabaseAdmin.from)
      .mockReturnValueOnce(lookup as never)
      .mockReturnValueOnce(update as never);

    await revokeMemberQr(MEMBER, 'actor-1');

    expect(update.update).toHaveBeenCalledWith(
      expect.objectContaining({ qr_token_revoked_at: expect.any(String) }),
    );
    expect(storage.remove).toHaveBeenCalledWith([`${REGISTRATION}.png`]);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'qr_revoked' }));
  });

  it('la fiche publique expose statuts, repas et hébergement sans secret', async () => {
    mockPublicTables();
    vi.mocked(computeMemberStatuses).mockResolvedValue(
      new Map([
        ['kata', { payment_type: 'kata', amount_paid: 100, amount_expected: 100, status: 'paid', currency: 'DZD' }],
      ]) as never,
    );

    const response = await request(scanApp()).get(`/api/public/participants/scan/${REGISTRATION}`);

    expect(response.status).toBe(200);
    expect(response.body.participant.member_id).toBe(REGISTRATION);
    expect(response.body.payments).toEqual([{ type: 'kata', status: 'paid' }]);
    expect(response.body.meals_today.breakfast).toBe('distributed');
    expect(response.body.meals_today.dinner).toBe('not_distributed');
    expect(response.body.accommodation).toEqual({ block: 'Bloc C', room: '203' });
    expect(JSON.stringify(response.body)).not.toContain('hash');
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'public_scan',
        entityId: MEMBER,
        details: expect.objectContaining({
          registration_id: REGISTRATION,
          ua_hash: expect.stringMatching(/^[0-9a-f]{8}$/),
          timestamp: expect.any(String),
        }),
      }),
    );
  });

  it('un membre révoqué renvoie le même 404 neutre qu’un ID inconnu', async () => {
    mockPublicTables({ qr_token_revoked_at: REVOKED_AT });

    const response = await request(scanApp()).get(`/api/public/participants/scan/${REGISTRATION}`);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: 'invalid_registration',
      message: 'QR code invalide ou révoqué.',
    });
  });

  it('un format invalide est rejeté avant toute lecture', async () => {
    mockPublicTables();

    const response = await request(scanApp()).get('/api/public/participants/scan/!!invalid!!');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: 'invalid_format' });
    expect(supabaseAdmin.from).not.toHaveBeenCalled();
  });
});
