import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});
vi.mock('../src/services/audit.service', () => ({
  logAudit: vi.fn(async () => undefined),
}));
vi.mock('../src/modules/receipts/receipt-pdf.service', () => ({
  generatePdfBuffer: vi.fn(async () => Buffer.from('%PDF-1.4 test')),
}));
vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return {
    ...actual,
    computeMemberStatus: vi.fn(),
    computeMemberStatuses: vi.fn(),
    computeMembersStatus: vi.fn(),
  };
});
vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const header = req.header('x-test-roles');
    if (!header) { res.status(401).json({ error: 'unauthorized' }); return; }
    req.user = { id: '99999999-9999-4999-8999-999999999999', email: 't@t.test', display_name: null, roles: String(header).split(',') };
    next();
  },
  currentUser: (req: any) => req.user,
}));

import express from 'express';
import request from 'supertest';
import { db } from '../src/services/db';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { logAudit } from '../src/services/audit.service';
import { generatePdfBuffer } from '../src/modules/receipts/receipt-pdf.service';
import { computeMemberStatus, computeMemberStatuses, computeMembersStatus } from '../src/modules/payments/payment-status.service';
import * as receiptsService from '../src/modules/receipts/receipts.service';
import { receiptsRouter } from '../src/modules/receipts/receipts.routes';
import { fakeClient, queryFrom } from './helpers/mocks';

const ACTOR = { id: '99999999-9999-4999-8999-999999999999', roles: ['cashier'] as const };
const MEMBER = '66666666-6666-4666-8666-666666666666';
const OTHER = '77777777-7777-4777-8777-777777777777';
const TX = '88888888-8888-4888-8888-888888888888';
const RECEIPT_ID = '11111111-1111-4111-8111-111111111111';

const memberRow = {
  id: MEMBER, member_id: 'KYO-030', first_name: 'Nadia', last_name: 'Bouzid',
  country_id: '1', role: 'athlete', country_name: 'Algérie', country_iso2: 'DZ',
};

const receiptRow = {
  id: RECEIPT_ID,
  receipt_number: 'REC-2026-0001',
  transaction_id: TX,
  member_id: MEMBER,
  status: 'issued',
  issued_at: new Date('2026-05-01T10:00:00Z'),
  issued_by: ACTOR.id,
  cancelled_at: null,
  cancelled_by: null,
  cancellation_reason: null,
  transaction_ref: 'PAY-2026-0010',
  mode: 'individual',
  payment_method: 'cash',
  external_reference: null,
  tx_notes: null,
  type_code: 'kata',
  type_label: 'Kata',
  member_code: 'KYO-030',
  first_name: 'Nadia',
  last_name: 'Bouzid',
  role: 'athlete',
  country_name: 'Algérie',
  country_iso2: 'DZ',
  created_by_name: 'Caissier',
  issued_by_name: 'Caissier',
  cancelled_by_name: null,
  total_amount: '150',
};

const allocationRows = [
  {
    id: 'alloc-1', member_id: MEMBER, amount: '150', member_code: 'KYO-030',
    first_name: 'Nadia', last_name: 'Bouzid', role: 'athlete', country_name: 'Algérie', country_iso2: 'DZ',
  },
];

function paidStatus(expected: number, paid: number) {
  return {
    payment_type: 'kata' as const,
    amount_expected: expected,
    amount_paid: paid,
    status: paid === 0 ? 'none' : paid >= expected ? 'paid' : 'partial',
    currency: 'DZD' as const,
  };
}

function mockStorage(overrides: any = {}) {
  const storage = {
    from: vi.fn(() => ({
      upload: vi.fn(async () => ({ error: null })),
      download: vi.fn(async () => ({ data: new Blob([Buffer.from('%PDF-stored')]), error: null })),
      createSignedUrl: vi.fn(async (_path: string, _exp: number, _opts?: any) => ({ data: { signedUrl: 'https://example.test/signed.pdf' }, error: null })),
      remove: vi.fn(async () => ({ error: null })),
      ...overrides,
    })),
  };
  (supabaseAdmin as any).storage = storage;
  return storage;
}

describe('receipts.service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(generatePdfBuffer).mockClear();
    vi.mocked(generatePdfBuffer).mockResolvedValue(Buffer.from('%PDF-1.4 test'));
    vi.mocked(computeMemberStatus).mockReset();
    vi.mocked(computeMemberStatuses).mockReset();
    vi.mocked(computeMembersStatus).mockReset();
    vi.mocked(logAudit).mockClear();
    mockStorage();
  });

  it('receiptDate retourne une date AAAA-MM-JJ', () => {
    expect(receiptsService.receiptDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('getReceipt retourne un reçu mappé avec contenu et url signée', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text = $1 OR r.receipt_number = $1')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('pa.transaction_id')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);

    const result = await receiptsService.getReceipt(RECEIPT_ID);
    expect(result.receipt_number).toBe('REC-2026-0001');
    expect(result.member?.member_id).toBe('KYO-030');
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0].amount).toBe(150);
    expect(result.pdf_url).toBe('https://example.test/signed.pdf');
  });

  it('getReceipt lève not_found si absent', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom(() => ({ rows: [] })) as never);
    await expect(receiptsService.getReceipt(RECEIPT_ID)).rejects.toMatchObject({ status: 404, code: 'receipt_not_found' });
  });

  it('listReceipts applique filtres, pagination et mappe les lignes', async () => {
    const queries: any[] = [];
    vi.mocked(db.query).mockImplementation(queryFrom((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT COUNT(*)::int AS total')) return { rows: [{ total: 1 }] };
      if (sql.includes('FROM public.receipts r') && sql.includes('ORDER BY r.issued_at DESC')) return { rows: [receiptRow] };
      return { rows: [] };
    }) as never);

    const result = await receiptsService.listReceipts({
      member_code: 'KYO-030', status: 'issued', from_date: '2026-05-01', to_date: '2026-05-31', search: 'REC', page: 1, page_size: 20,
    } as any);
    expect(result.total).toBe(1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].receipt_number).toBe('REC-2026-0001');
    const countQ = queries.find(q => q.sql.includes('COUNT(*)::int AS total'));
    expect(countQ.sql).toContain('m.member_id ILIKE');
    expect(countQ.sql).toContain('r.status =');
  });

  it('getPdf pour reçu annulé génère un PDF filigrané à la volée', async () => {
    const cancelled = { ...receiptRow, status: 'cancelled', cancellation_reason: 'Erreur' };
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text')) return { rows: [cancelled] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);

    const result = await receiptsService.getPdf(RECEIPT_ID);
    expect(result.buffer).toBeInstanceOf(Buffer);
    expect(result.filename).toBe('REC-2026-0001.pdf');
    expect(generatePdfBuffer).toHaveBeenCalledWith(expect.objectContaining({ cancelled: true, cancellationReason: 'Erreur' }));
  });

  it('getPdf régénère et ré-uploade si PDF manquant, retourne URL signée', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    mockStorage({
      download: vi.fn(async () => ({ data: null, error: { message: 'not found' } })),
      upload: vi.fn(async () => ({ error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/regen.pdf' }, error: null })),
    });

    const result = await receiptsService.getPdf(RECEIPT_ID);
    expect(result.url).toBe('https://example.test/regen.pdf');
    expect(result.audit?.action).toBe('receipt_pdf_regenerated');
    expect(generatePdfBuffer).toHaveBeenCalled();
  });

  it('getPdf lève storage_error si URL signée indisponible', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    mockStorage({
      download: vi.fn(async () => ({ data: new Blob([Buffer.from('pdf')]), error: null })),
      createSignedUrl: vi.fn(async () => ({ data: null, error: { message: 'no' } })),
    });
    await expect(receiptsService.getPdf(RECEIPT_ID)).rejects.toMatchObject({ status: 500, code: 'storage_error' });
  });
});


  it('cancelReceipt annule un reçu émis et refuse les doublons/absents', async () => {
    // happy path
    const journal: string[] = [];
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF receipts')) return { rows: [{ id: RECEIPT_ID, status: 'issued', receipt_number: 'REC-2026-0001' }] };
      if (sql.startsWith('UPDATE public.receipts')) return { rows: [{ id: RECEIPT_ID }] };
      return { rows: [] };
    }, journal);
    vi.mocked(db.connect).mockResolvedValue(client as never);
    // getReceipt called after cancel
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text')) return { rows: [{ ...receiptRow, status: 'cancelled', cancellation_reason: 'Erreur', cancelled_at: new Date() }] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);

    const result = await receiptsService.cancelReceipt(RECEIPT_ID, { reason: 'Erreur de saisie opérateur' } as any, ACTOR.id);
    expect(result.receipt.status).toBe('cancelled');
    expect(result.audit.action).toBe('receipt_cancelled');
    expect(journal).toContain('COMMIT');

    // already cancelled
    const client2 = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF receipts')) return { rows: [{ id: RECEIPT_ID, status: 'cancelled', receipt_number: 'REC-2026-0001' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client2 as never);
    await expect(receiptsService.cancelReceipt(RECEIPT_ID, { reason: 'Erreur de saisie opérateur' } as any, ACTOR.id))
      .rejects.toMatchObject({ status: 409, code: 'already_cancelled' });

    // not found
    const client3 = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF receipts')) return { rows: [] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client3 as never);
    await expect(receiptsService.cancelReceipt(RECEIPT_ID, { reason: 'Erreur de saisie opérateur' } as any, ACTOR.id))
      .rejects.toMatchObject({ status: 404, code: 'receipt_not_found' });
  });

  it('collectPdfs retourne buffers, gère annulé et régénère manquant', async () => {
    const cancelled = { ...receiptRow, id: '22222222-2222-4222-8222-222222222222', receipt_number: 'REC-2026-0002', status: 'cancelled', cancellation_reason: 'Annulé' };
    vi.mocked(db.query).mockImplementation(queryFrom((sql, params) => {
      if (sql.includes('FROM public.receipts r') && sql.includes('WHERE r.id::text')) {
        if (params[0] === RECEIPT_ID) return { rows: [receiptRow] };
        return { rows: [cancelled] };
      }
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    // first id: download missing -> regenerate; second: cancelled -> generate watermarked
    let downloadCalls = 0;
    mockStorage({
      download: vi.fn(async () => { downloadCalls++; return { data: null, error: { message: 'missing' } }; }),
      upload: vi.fn(async () => ({ error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/x.pdf' }, error: null })),
    });

    const files = await receiptsService.collectPdfs([RECEIPT_ID, '22222222-2222-4222-8222-222222222222']);
    expect(files).toHaveLength(2);
    expect(files[0].filename).toBe('REC-2026-0001.pdf');
    expect(files[0].audit?.action).toBe('receipt_pdf_regenerated');
    expect(files[1].filename).toBe('REC-2026-0002.pdf');
    expect(generatePdfBuffer).toHaveBeenCalled();
  });

  it('generateIndividual exclut non payés/not_applicable et refuse si rien payable', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [{ code: 'kata', label: 'Kata' }, { code: 'kumite', label: 'Kumite' }] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('tx.status')) return { rows: [] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([
      ['kata', paidStatus(150, 0)],
      ['kumite', { payment_type: 'kumite', amount_expected: 0, amount_paid: 0, status: 'not_applicable', currency: 'DZD' }],
    ]) as never);

    await expect(receiptsService.generateIndividual({
      member_id: MEMBER, payment_type_codes: ['kata','kumite'],
    } as any, ACTOR as any)).rejects.toMatchObject({ status: 400, code: 'no_payable_types' });
  });

  it('generateCollective refuse non collectif, annulé, et sans allocations', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = $1')) return { rows: [{ id: TX, transaction_ref: 'PAY-1', mode: 'individual', status: 'validated', total_amount: '100', currency: 'DZD', country_id: '1', payment_method: 'cash', external_reference: null, notes: null, created_at: new Date(), created_by: ACTOR.id, type_code: 'kata', type_label: 'Kata', created_by_name: 'C' }] };
      return { rows: [] };
    }) as never);
    await expect(receiptsService.generateCollective({ transaction_id: TX, scope: 'global' } as any, ACTOR as any, false))
      .rejects.toMatchObject({ status: 400, code: 'not_collective' });

    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = $1')) return { rows: [{ id: TX, transaction_ref: 'PAY-1', mode: 'collective', status: 'cancelled', total_amount: '100', currency: 'DZD', country_id: '1', payment_method: 'cash', external_reference: null, notes: null, created_at: new Date(), created_by: ACTOR.id, type_code: 'kata', type_label: 'Kata', created_by_name: 'C' }] };
      return { rows: [] };
    }) as never);
    await expect(receiptsService.generateCollective({ transaction_id: TX, scope: 'global' } as any, ACTOR as any, false))
      .rejects.toMatchObject({ status: 409, code: 'cancelled' });

    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = $1')) return { rows: [{ id: TX, transaction_ref: 'PAY-1', mode: 'collective', status: 'validated', total_amount: '100', currency: 'DZD', country_id: '1', payment_method: 'cash', external_reference: null, notes: null, created_at: new Date(), created_by: ACTOR.id, type_code: 'kata', type_label: 'Kata', created_by_name: 'C' }] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('pa.transaction_id')) return { rows: [] };
      return { rows: [] };
    }) as never);
    await expect(receiptsService.generateCollective({ transaction_id: TX, scope: 'global' } as any, ACTOR as any, false))
      .rejects.toMatchObject({ status: 400, code: 'no_allocations' });
  });


describe('receipts.controller/routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/receipts', receiptsRouter);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(generatePdfBuffer).mockClear();
    vi.mocked(generatePdfBuffer).mockResolvedValue(Buffer.from('%PDF-1.4 test'));
    vi.mocked(computeMemberStatus).mockReset();
    vi.mocked(computeMemberStatuses).mockReset();
    vi.mocked(computeMembersStatus).mockReset();
    vi.mocked(logAudit).mockClear();
    mockStorage();
  });

  it('GET / retourne la liste paginée', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('SELECT COUNT(*)::int AS total')) return { rows: [{ total: 1 }] };
      if (sql.includes('ORDER BY r.issued_at DESC')) return { rows: [receiptRow] };
      return { rows: [] };
    }) as never);
    const res = await request(app).get('/api/receipts?page=1&page_size=20').set('x-test-roles', 'cashier');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.data[0].receipt_number).toBe('REC-2026-0001');
  });

  it('GET /:id retourne le reçu, 400 si id invalide', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('WHERE r.id::text = $1 OR r.receipt_number = $1')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);

    const ok = await request(app).get(`/api/receipts/${RECEIPT_ID}`).set('x-test-roles', 'cashier');
    expect(ok.status).toBe(200);
    expect(ok.body.receipt_number).toBe('REC-2026-0001');

    const bad = await request(app).get('/api/receipts/bad-id').set('x-test-roles', 'cashier');
    expect(bad.status).toBe(400);
  });

  it('GET /:id/pdf retourne URL signée pour reçu émis', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('WHERE r.id::text')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    mockStorage({
      download: vi.fn(async () => ({ data: new Blob([Buffer.from('pdf')]), error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/signed.pdf' }, error: null })),
    });
    const res = await request(app).get(`/api/receipts/${RECEIPT_ID}/pdf`).set('x-test-roles', 'cashier');
    expect(res.status).toBe(200);
    expect(res.body.url).toBe('https://example.test/signed.pdf');
    expect(res.body.expires_in).toBe(3600);
  });

  it('GET /:id/pdf stream buffer pour reçu annulé', async () => {
    const cancelled = { ...receiptRow, status: 'cancelled', cancellation_reason: 'Erreur' };
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('WHERE r.id::text')) return { rows: [cancelled] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    const res = await request(app).get(`/api/receipts/${RECEIPT_ID}/pdf`).set('x-test-roles', 'cashier');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
  });

  it('POST /:id/cancel annule un reçu', async () => {
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF receipts')) return { rows: [{ id: RECEIPT_ID, status: 'issued', receipt_number: 'REC-2026-0001' }] };
      if (sql.startsWith('UPDATE public.receipts')) return { rows: [{ id: RECEIPT_ID }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('WHERE r.id::text')) return { rows: [{ ...receiptRow, status: 'cancelled', cancellation_reason: 'Motif test long', cancelled_at: new Date() }] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150, 150) as never);
    const res = await request(app).post(`/api/receipts/${RECEIPT_ID}/cancel`).set('x-test-roles', 'finance_manager').send({ reason: 'Motif test suffisamment long' });
    expect(res.status).toBe(200);
    expect(res.body.receipt.status).toBe('cancelled');
    expect(logAudit).toHaveBeenCalled();
  });

  it('POST /generate crée des reçus individuels', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [{ code: 'kata', label: 'Kata' }] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('tx.status')) {
        return { rows: [{ id: TX, transaction_ref: 'PAY-2026-0010', mode: 'individual', payment_method: 'cash', external_reference: null, tx_notes: null, created_at: new Date(), created_by_name: 'Caissier', type_code: 'kata', type_label: 'Kata', amount: '150' }] };
      }
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([['kata', paidStatus(150,150)]]) as never);
    const client = fakeClient((sql) => {
      if (sql.startsWith('INSERT INTO public.receipts')) return { rows: [{ id: RECEIPT_ID, receipt_number: 'REC-2026-0001', issued_at: new Date(), status: 'issued' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    mockStorage({
      upload: vi.fn(async () => ({ error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/r.pdf' }, error: null })),
    });

    const res = await request(app).post('/api/receipts/generate').set('x-test-roles', 'cashier').send({ member_id: MEMBER, payment_type_codes: ['kata'] });
    expect(res.status).toBe(201);
    expect(res.body.receipts).toHaveLength(1);
  });

  it('POST /generate-collective crée un reçu global', async () => {
    const txRow = { id: TX, transaction_ref: 'PAY-2026-0011', mode: 'collective', status: 'validated', type_code: 'kata', type_label: 'Kata', total_amount: '300', currency: 'DZD', country_id: '1', payment_method: 'cash', external_reference: null, notes: null, created_at: new Date(), created_by: ACTOR.id, created_by_name: 'Caissier' };
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = $1')) return { rows: [txRow] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('pa.transaction_id')) return { rows: allocationRows };
      if (sql.includes('FROM public.receipts') && sql.includes('transaction_id = $1')) return { rows: [] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMembersStatus).mockResolvedValue(new Map([[MEMBER, paidStatus(150,150)]]) as never);
    const client = fakeClient((sql) => {
      if (sql.startsWith('INSERT INTO public.receipts')) return { rows: [{ id: RECEIPT_ID, receipt_number: 'REC-2026-0009', issued_at: new Date(), status: 'issued' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    mockStorage({
      upload: vi.fn(async () => ({ error: null })),
      createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/g.pdf' }, error: null })),
    });

    const res = await request(app).post('/api/receipts/generate-collective').set('x-test-roles', 'cashier').send({ transaction_id: TX, scope: 'global' });
    expect(res.status).toBe(201);
    expect(res.body.global.receipt_number).toBe('REC-2026-0009');
  });

  it('POST /download renvoie un PDF unique', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('WHERE r.id::text')) return { rows: [receiptRow] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: allocationRows };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus(150,150) as never);
    mockStorage({
      download: vi.fn(async () => ({ data: new Blob([Buffer.from('%PDF-stored')]), error: null })),
    });
    const res = await request(app).post('/api/receipts/download').set('x-test-roles', 'cashier').send({ receipt_ids: [RECEIPT_ID] });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
  });

  it('route inconnue retourne 404', async () => {
    const res = await request(app).get('/api/receipts/nope/none').set('x-test-roles', 'admin');
    expect(res.status).toBe(404);
  });
});
