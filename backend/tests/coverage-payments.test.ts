import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});
vi.mock('../src/services/audit.service', () => ({
  logAudit: vi.fn(async () => undefined),
}));
vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return {
    ...actual,
    computeMemberStatus: vi.fn(),
    computeMemberStatuses: vi.fn(),
    computeMembersStatus: vi.fn(),
    computeStatusMatrix: vi.fn(),
  };
});

vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const header = req.header('x-test-roles');
    if (!header) { res.status(401).json({ error: 'unauthorized' }); return; }
    req.user = { id: '11111111-1111-4111-8111-111111111111', email: 't@t.test', display_name: null, roles: String(header).split(',') };
    next();
  },
  currentUser: (req: any) => req.user,
}));

import express from 'express';
import request from 'supertest';
import { paymentsRouter } from '../src/modules/payments/payments.routes';
import { db } from '../src/services/db';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { logAudit } from '../src/services/audit.service';
import {
  computeGlobalStatus,
  computeMemberStatus,
  computeMemberStatuses,
  computeMembersStatus,
  computePaymentTotals,
  computeStatusMatrix,
} from '../src/modules/payments/payment-status.service';
import * as paymentService from '../src/modules/payments/payments.service';
import * as ratesService from '../src/modules/payments/payment-rates.service';
import { fakeClient, queryFrom } from './helpers/mocks';

const ACTOR = { id: '11111111-1111-4111-8111-111111111111', roles: ['cashier'] as const };
const ADMIN = { id: '22222222-2222-4222-8222-222222222222', roles: ['admin'] as const };
const FINANCE = { id: '33333333-3333-4333-8333-333333333333', roles: ['finance_manager'] as const };
const MEMBER_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MEMBER2_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TX_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const memberRow = {
  id: MEMBER_UUID,
  member_id: 'KYO-001',
  first_name: 'Ali',
  last_name: 'Brahimi',
  country_id: '1',
  role: 'athlete',
  country_name: 'Algérie',
  country_iso2: 'DZ',
};

const typeRow = { id: '1', code: 'kata', label: 'Kata', description: 'Kata', active: true };
const txRow = {
  id: TX_ID,
  transaction_ref: 'PAY-2026-0001',
  payment_type_id: '1',
  mode: 'individual',
  status: 'validated',
  country_id: '1',
  total_amount: '150',
  currency: 'DZD',
  participant_count: 1,
  payment_method: 'cash',
  external_reference: null,
  notes: null,
  created_at: new Date('2026-05-01T10:00:00Z'),
  created_by: ACTOR.id,
  cancelled_at: null,
  cancelled_by: null,
  cancellation_reason: null,
  type_code: 'kata',
  type_label: 'Kata',
  country_name: 'Algérie',
  country_iso2: 'DZ',
  created_by_name: 'Caissier',
  cancelled_by_name: null,
};

function paidStatus(code: string, expected: number, paid: number) {
  return {
    payment_type: code as any,
    amount_expected: expected,
    amount_paid: paid,
    status: paid === 0 ? 'none' : paid >= expected ? 'paid' : 'partial',
    currency: 'DZD' as const,
  };
}

/** Simple thenable Supabase query builder for rate tests. */
function makeBuilder(result: any) {
  const b: any = {};
  const methods = ['select','insert','update','delete','eq','neq','is','in','gte','lte','order','limit','maybeSingle','single','contains','or','ilike'];
  for (const m of methods) b[m] = vi.fn(() => b);
  b.then = (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject);
  return b;
}

describe('payments.service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(computeMemberStatus).mockReset();
    vi.mocked(computeMemberStatuses).mockReset();
    vi.mocked(computeMembersStatus).mockReset();
    vi.mocked(computeStatusMatrix).mockReset();
    vi.mocked(logAudit).mockClear();
  });

  it('listPaymentTypes retourne les types actifs', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow, { id: '2', code: 'kumite', label: 'Kumite', description: null, active: true }] };
      return { rows: [] };
    }) as never);
    const result = await paymentService.listPaymentTypes();
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ id: 1, code: 'kata', active: true });
  });

  it('getTransaction retourne la transaction avec allocations et has_issued_receipts', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql, params) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = $1')) return { rows: [txRow] };
      if (sql.includes('FROM public.receipts') && sql.includes('COUNT')) return { rows: [{ count: 2 }] };
      if (sql.includes('FROM public.payment_allocations pa') && sql.includes('pa.transaction_id')) {
        return { rows: [{ id: 'a1', member_id: MEMBER_UUID, amount: '150', member_code: 'KYO-001', first_name: 'Ali', last_name: 'Brahimi' }] };
      }
      return { rows: [] };
    }) as never);
    const result = await paymentService.getTransaction(TX_ID);
    expect(result.transaction.id).toBe(TX_ID);
    expect(result.transaction.has_issued_receipts).toBe(true);
    expect(result.allocations).toHaveLength(1);
    expect(result.allocations[0].amount).toBe(150);
  });

  it('getTransaction lève not_found si transaction absente', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom(() => ({ rows: [] })) as never);
    await expect(paymentService.getTransaction(TX_ID)).rejects.toMatchObject({ status: 404, code: 'transaction_not_found' });
  });

  it('getMemberHistory retourne résumé, transactions paginées et membre', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('COUNT(*)::int AS total FROM public.payment_allocations')) return { rows: [{ total: 1 }] };
      if (sql.includes('my_allocation_amount')) {
        return { rows: [{ ...txRow, my_allocation_amount: '150' }] };
      }
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([
      ['kata', paidStatus('kata', 150, 150)],
      ['kumite', paidStatus('kumite', 100, 0)],
    ]) as never);

    const result = await paymentService.getMemberHistory(MEMBER_UUID, { by: 'uuid', page: 1, page_size: 50 } as any);
    expect(result.member.member_code).toBe('KYO-001');
    expect(result.summary.total_paid).toBe(150);
    expect(result.transactions).toHaveLength(1);
    expect(result.transactions[0]).toMatchObject({ my_allocation_amount: 150, type_code: 'kata' });
    expect(result.total).toBe(1);
  });

  it('getMemberHistory rejette un UUID invalide avec by=uuid', async () => {
    await expect(paymentService.getMemberHistory('bad-id', { by: 'uuid', page: 1, page_size: 50 } as any))
      .rejects.toMatchObject({ status: 400, code: 'invalid_id' });
  });

  it('cancelTransaction annule une transaction valide sans reçus émis', async () => {
    const journal: string[] = [];
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF tx')) return { rows: [txRow] };
      if (sql.includes('FROM public.receipts') && sql.includes('status = \'issued\'')) return { rows: [] };
      if (sql.startsWith('UPDATE public.payment_transactions')) return { rows: [{ ...txRow, status: 'cancelled', cancelled_at: new Date(), cancellation_reason: 'Erreur saisie' }] };
      return { rows: [] };
    }, journal);
    vi.mocked(db.connect).mockResolvedValue(client as never);

    const result = await paymentService.cancelTransaction(TX_ID, { reason: 'Erreur de saisie opérateur' }, ACTOR.id);
    expect(result.response.transaction.status).toBe('cancelled');
    expect(result.audit.action).toBe('payment_cancelled');
    expect(journal).toContain('COMMIT');
  });

  it('cancelTransaction refuse si transaction déjà annulée', async () => {
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF tx')) return { rows: [{ ...txRow, status: 'cancelled' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    await expect(paymentService.cancelTransaction(TX_ID, { reason: 'Motif valide test' }, ACTOR.id))
      .rejects.toMatchObject({ status: 409, code: 'already_cancelled' });
  });

  it('cancelTransaction refuse si reçus émis liés', async () => {
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF tx')) return { rows: [txRow] };
      if (sql.includes('FROM public.receipts') && sql.includes('status = \'issued\'')) {
        return { rows: [{ id: 'r1', receipt_number: 'REC-2026-0001', member_id: MEMBER_UUID, status: 'issued', issued_at: new Date() }] };
      }
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    await expect(paymentService.cancelTransaction(TX_ID, { reason: 'Motif valide test' }, ACTOR.id))
      .rejects.toMatchObject({ status: 409, code: 'has_issued_receipts' });
  });

  it('cancelTransaction lève not_found si transaction absente', async () => {
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF tx')) return { rows: [] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    await expect(paymentService.cancelTransaction(TX_ID, { reason: 'Motif valide test' }, ACTOR.id))
      .rejects.toMatchObject({ status: 404, code: 'transaction_not_found' });
  });
});

  it('getPaymentStatus filtre, pagine et calcule summary', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql, params) => {
      if (sql.includes('FROM public.members m') && sql.includes('ORDER BY')) {
        return { rows: [memberRow, { ...memberRow, id: MEMBER2_UUID, member_id: 'KYO-002', first_name: 'Sara', last_name: 'Ziani' }] };
      }
      if (sql.includes('FROM public.payment_transactions') && sql.includes('SUM(total_amount)')) {
        return { rows: [{ count: 3, total_amount: '450' }] };
      }
      return { rows: [] };
    }) as never);
    const matrix = new Map<string, Map<string, any>>();
    matrix.set(MEMBER_UUID, new Map([['kata', paidStatus('kata', 150, 150)]]));
    matrix.set(MEMBER2_UUID, new Map([['kata', paidStatus('kata', 150, 0)]]));
    vi.mocked(computeStatusMatrix).mockResolvedValue(matrix as never);

    const result = await paymentService.getPaymentStatus({
      status_filter: 'all', page: 1, page_size: 50, summary: true,
      payment_type_codes: ['kata'],
    } as any);
    expect(result.total).toBe(2);
    expect(result.data).toHaveLength(2);
    expect(result.summary).toEqual({ date: expect.any(String), count: 3, total_amount: 450 });
  });

  it('getPaymentStatus applique filtres none/partial/paid', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m') && sql.includes('ORDER BY')) {
        return { rows: [
          memberRow,
          { ...memberRow, id: MEMBER2_UUID, member_id: 'KYO-002', first_name: 'Sara', last_name: 'Ziani' },
          { ...memberRow, id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', member_id: 'KYO-003', first_name: 'Mehdi', last_name: 'Amir' },
        ] };
      }
      return { rows: [] };
    }) as never);
    const matrix = new Map<string, Map<string, any>>();
    matrix.set(MEMBER_UUID, new Map([['kata', paidStatus('kata', 150, 150)], ['kumite', paidStatus('kumite', 100, 100)]]));
    matrix.set(MEMBER2_UUID, new Map([['kata', paidStatus('kata', 150, 0)], ['kumite', paidStatus('kumite', 100, 0)]]));
    matrix.set('dddddddd-dddd-4ddd-8ddd-dddddddddddd', new Map([['kata', paidStatus('kata', 150, 50)], ['kumite', paidStatus('kumite', 100, 100)]]));
    vi.mocked(computeStatusMatrix).mockResolvedValue(matrix as never);

    const base = { page: 1, page_size: 50, payment_type_codes: ['kata','kumite'] } as any;
    const paid = await paymentService.getPaymentStatus({ ...base, status_filter: 'paid' });
    expect(paid.total).toBe(1);
    expect(paid.data[0].member_code).toBe('KYO-001');

    const none = await paymentService.getPaymentStatus({ ...base, status_filter: 'none' });
    expect(none.total).toBe(1);
    expect(none.data[0].member_code).toBe('KYO-002');

    const partial = await paymentService.getPaymentStatus({ ...base, status_filter: 'partial' });
    expect(partial.total).toBe(1);
    expect(partial.data[0].member_code).toBe('KYO-003');
  });

  it('getPaymentStatus applique search/country/role et pagination', async () => {
    const queries: Array<{ sql: string; params: unknown[] }> = [];
    vi.mocked(db.query).mockImplementation(queryFrom((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes('FROM public.members m') && sql.includes('ORDER BY')) return { rows: [memberRow] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeStatusMatrix).mockResolvedValue(new Map([[MEMBER_UUID, new Map([['kata', paidStatus('kata', 150, 0)]])]]) as never);

    const result = await paymentService.getPaymentStatus({
      country_id: 1, role: 'athlete', search: 'Ali', status_filter: 'all', page: 1, page_size: 50,
    } as any);
    expect(result.total).toBe(1);
    const memberQuery = queries.find(q => q.sql.includes('FROM public.members m') && q.sql.includes('ORDER BY'));
    expect(memberQuery?.sql).toContain('m.country_id = $1');
    expect(memberQuery?.sql).toContain('m.role::text = $2');
    expect(memberQuery?.sql).toContain('ILIKE');
  });

  it('createIndividual refuse override pour non-admin', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus('kata', 150, 150) as never);
    await expect(paymentService.createIndividual({
      member_id: MEMBER_UUID, payment_type_code: 'kata', amount: 150, override_already_paid: true,
    } as any, ACTOR as any)).rejects.toMatchObject({ status: 403, code: 'override_forbidden' });
  });

  it('createIndividual refuse already_paid sans override', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus).mockResolvedValue(paidStatus('kata', 150, 150) as never);
    await expect(paymentService.createIndividual({
      member_id: MEMBER_UUID, payment_type_code: 'kata', amount: 150, override_already_paid: false,
    } as any, ACTOR as any)).rejects.toMatchObject({ status: 409, code: 'already_paid' });
  });

  it('createIndividual crée un paiement avec warning admin override', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus)
      .mockResolvedValueOnce(paidStatus('kata', 150, 150) as never)
      .mockResolvedValueOnce(paidStatus('kata', 150, 300) as never);
    const journal: string[] = [];
    const client = fakeClient((sql) => {
      if (sql.startsWith('INSERT INTO public.payment_transactions')) return { rows: [{ ...txRow, total_amount: '150' }] };
      if (sql.startsWith('INSERT INTO public.payment_allocations')) return { rows: [{ id: 'alloc-1', member_id: MEMBER_UUID, amount: '150' }] };
      return { rows: [] };
    }, journal);
    vi.mocked(db.connect).mockResolvedValue(client as never);

    const result = await paymentService.createIndividual({
      member_id: MEMBER_UUID, payment_type_code: 'kata', amount: 150, override_already_paid: true,
    } as any, ADMIN as any);
    expect(result.response.warning).toContain('double paiement');
    expect(result.response.new_status).toBe('paid');
    expect(journal).toContain('COMMIT');
  });


describe('payment-rates.service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(logAudit).mockClear();
  });

  function builder(result) {
    const b = {};
    const methods = ['select','insert','update','delete','eq','neq','is','in','gte','lte','order','limit','maybeSingle','single','contains','or','ilike'];
    for (const m of methods) b[m] = vi.fn(() => b);
    b.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
    return b;
  }

  const typeRow = { id: 1, code: 'kata', label: 'Kata', active: true };
  const countryRow = { id: 1, name: 'Algérie', iso2: 'DZ' };
  const rateRow = {
    id: 10, country_id: 1, member_role: 'athlete', amount: 150, currency: 'DZD',
    valid_from: '2026-01-01', valid_to: null, active: true,
    payment_type: { id: 1, code: 'kata', label: 'Kata' },
    country: { id: 1, name: 'Algérie', iso2: 'DZ' },
  };

  it('listRates retourne les tarifs mappés avec filtres', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    from.mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeRow, error: null });
      if (table === 'payment_rates') return builder({ data: [rateRow], error: null });
      return builder({ data: null, error: null });
    });
    const result = await ratesService.listRates({ payment_type_code: 'kata', country_id: 1, member_role: 'athlete', active: true });
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 10, amount: 150, currency: 'DZD', member_role: 'athlete' });
    expect(result[0].country?.iso2).toBe('DZ');
  });

  it('createRate crée un tarif', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    let rateSelectCount = 0;
    from.mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeRow, error: null });
      if (table === 'countries') return builder({ data: { id: 1 }, error: null });
      if (table === 'payment_rates') {
        const b = builder({ data: [], error: null });
        b.select = vi.fn(() => { rateSelectCount++; b.then = (r,j)=>Promise.resolve(rateSelectCount===1?{data:[],error:null}:{data:rateRow,error:null}).then(r,j); return b; });
        b.insert = vi.fn(() => b);
        b.single = vi.fn(() => Promise.resolve({ data: rateRow, error: null }));
        return b;
      }
      return builder({ data: null, error: null });
    });
    const result = await ratesService.createRate({ payment_type_code: 'kata', country_id: 1, member_role: 'athlete', amount: 150, currency: 'DZD', valid_from: '2026-01-01', valid_to: null });
    expect(result.id).toBe(10);
  });

  it('createRate refuse période invalide et chevauchement', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    from.mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeRow, error: null });
      if (table === 'countries') return builder({ data: { id: 1 }, error: null });
      if (table === 'payment_rates') return builder({ data: [rateRow], error: null });
      return builder({ data: null, error: null });
    });
    await expect(ratesService.createRate({ payment_type_code: 'kata', country_id: 1, member_role: 'athlete', amount: 150, currency: 'DZD', valid_from: '2026-06-01', valid_to: '2026-01-01' }))
      .rejects.toMatchObject({ status: 400, code: 'invalid_period' });
    await expect(ratesService.createRate({ payment_type_code: 'kata', country_id: 1, member_role: 'athlete', amount: 200, currency: 'DZD', valid_from: '2026-02-01', valid_to: null }))
      .rejects.toMatchObject({ status: 409, code: 'rate_overlap' });
  });

  it('createRate refuse type inconnu/inactif et pays absent', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    from.mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: { ...typeRow, active: false }, error: null });
      return builder({ data: null, error: null });
    });
    await expect(ratesService.createRate({ payment_type_code: 'kata', amount: 100, currency: 'DZD' })).rejects.toMatchObject({ status: 400, code: 'invalid_payment_type' });

    from.mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeRow, error: null });
      if (table === 'countries') return builder({ data: null, error: null });
      return builder({ data: null, error: null });
    });
    await expect(ratesService.createRate({ payment_type_code: 'kata', country_id: 99, amount: 100, currency: 'DZD', valid_from: '2026-01-01' }))
      .rejects.toMatchObject({ status: 400, code: 'country_not_found' });
  });

  it('updateRate met à jour et refuse not_found', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    let rateCall = 0;
    from.mockImplementation((table) => {
      if (table === 'payment_rates') {
        rateCall++;
        const b = builder({ data: rateRow, error: null });
        b.maybeSingle = vi.fn(() => Promise.resolve({ data: rateRow, error: null }));
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateRow, amount: 200 }, error: null }));
        b.select = vi.fn(() => { b.then = (r,j)=>Promise.resolve(rateCall===2?{data:[],error:null}:{data:rateRow,error:null}).then(r,j); return b; });
        b.update = vi.fn(() => b); b.eq = vi.fn(() => b); b.neq = vi.fn(() => b); b.is = vi.fn(() => b);
        return b;
      }
      return builder({ data: null, error: null });
    });
    const result = await ratesService.updateRate(10, { amount: 200 });
    expect(result.amount).toBe(200);

    from.mockImplementation((table) => {
      if (table === 'payment_rates') return builder({ data: null, error: null });
      return builder({ data: null, error: null });
    });
    await expect(ratesService.updateRate(999, { amount: 100 })).rejects.toMatchObject({ status: 404, code: 'rate_not_found' });
  });

  it('updateRate filtre le chevauchement avec un payment_type_id numérique', async () => {
    const from = vi.mocked(supabaseAdmin.from);
    const eqCalls: Array<[string, unknown]> = [];
    let rateCall = 0;
    from.mockImplementation((table) => {
      if (table === 'payment_rates') {
        rateCall++;
        const b = builder({ data: rateRow, error: null });
        b.maybeSingle = vi.fn(() => Promise.resolve({ data: rateRow, error: null }));
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateRow, amount: 200 }, error: null }));
        b.select = vi.fn(() => { b.then = (r,j)=>Promise.resolve(rateCall===2?{data:[],error:null}:{data:rateRow,error:null}).then(r,j); return b; });
        b.update = vi.fn(() => b);
        b.eq = vi.fn((column: string, value: unknown) => { eqCalls.push([column, value]); return b; });
        b.neq = vi.fn(() => b); b.is = vi.fn(() => b);
        return b;
      }
      return builder({ data: null, error: null });
    });
    await ratesService.updateRate(10, { amount: 200 });
    expect(eqCalls.find(([column]) => column === 'payment_type_id')?.[1]).toBe(1);
  });

  it('deactivateRate désactive un tarif', async () => {
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_rates') {
        const b = builder({ data: { ...rateRow, active: false }, error: null });
        b.maybeSingle = vi.fn(() => Promise.resolve({ data: rateRow, error: null }));
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateRow, active: false }, error: null }));
        b.update = vi.fn(() => b); b.select = vi.fn(() => b); b.eq = vi.fn(() => b);
        return b;
      }
      return builder({ data: null, error: null });
    });
    const result = await ratesService.deactivateRate(10);
    expect(result.active).toBe(false);
  });
});


describe('payments.controller/routes', () => {
  const app = express();
  app.use(express.json());
  app.use('/api/payments', paymentsRouter);

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(computeMemberStatus).mockReset();
    vi.mocked(computeMemberStatuses).mockReset();
    vi.mocked(computeMembersStatus).mockReset();
    vi.mocked(computeStatusMatrix).mockReset();
    vi.mocked(logAudit).mockClear();
  });

  it('GET /types retourne les types', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_types')) return { rows: [{ id: '1', code: 'kata', label: 'Kata', description: null, active: true }] };
      return { rows: [] };
    }) as never);
    const res = await request(app).get('/api/payments/types').set('x-test-roles', 'cashier');
    expect(res.status).toBe(200);
    expect(res.body.data[0].code).toBe('kata');
  });

  it('POST /individual crée un paiement et log audit', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatus)
      .mockResolvedValueOnce(paidStatus('kata', 150, 0) as never)
      .mockResolvedValueOnce(paidStatus('kata', 150, 150) as never);
    const client = fakeClient((sql) => {
      if (sql.startsWith('INSERT INTO public.payment_transactions')) return { rows: [txRow] };
      if (sql.startsWith('INSERT INTO public.payment_allocations')) return { rows: [{ id: 'alloc-1', member_id: MEMBER_UUID, amount: '150' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    const res = await request(app).post('/api/payments/individual').set('x-test-roles', 'cashier').send({
      member_id: MEMBER_UUID, payment_type_code: 'kata', amount: 150,
    });
    expect(res.status).toBe(201);
    expect(res.body.transaction.transaction_ref).toBe('PAY-2026-0001');
    expect(logAudit).toHaveBeenCalled();
  });

  it('POST /collective crée un paiement collectif', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_types')) return { rows: [typeRow] };
      if (sql.includes('FROM public.countries')) return { rows: [{ id: '1', name: 'Algérie', iso2: 'DZ' }] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeStatusMatrix).mockResolvedValue(new Map([[MEMBER_UUID, new Map([['kata', paidStatus('kata',150,0)]])]]) as never);
    const client = fakeClient((sql, params) => {
      if (sql.includes('FOR SHARE OF m')) return { rows: [memberRow] };
      if (sql.startsWith('INSERT INTO public.payment_transactions')) return { rows: [{ ...txRow, mode: 'collective', total_amount: '150', participant_count: 1 }] };
      if (sql.startsWith('INSERT INTO public.payment_allocations')) return { rows: [{ id: 'a1', member_id: MEMBER_UUID, amount: '150' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    const res = await request(app).post('/api/payments/collective').set('x-test-roles', 'cashier').send({
      payment_type_code: 'kata', country_id: 1, member_ids: [MEMBER_UUID], price_per_person: 150, exclude_already_paid: true,
    });
    expect(res.status).toBe(201);
    expect(res.body.transaction.mode).toBe('collective');
  });

  it('GET /transactions/:id retourne détail, 400 sur id invalide', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.payment_transactions tx') && sql.includes('WHERE tx.id = ')) return { rows: [txRow] };
      if (sql.includes('COUNT(*)::int AS count')) return { rows: [{ count: 0 }] };
      if (sql.includes('FROM public.payment_allocations pa')) return { rows: [] };
      return { rows: [] };
    }) as never);
    const ok = await request(app).get(`/api/payments/transactions/${TX_ID}`).set('x-test-roles', 'cashier');
    expect(ok.status).toBe(200);
    expect(ok.body.transaction.id).toBe(TX_ID);

    const bad = await request(app).get('/api/payments/transactions/not-a-uuid').set('x-test-roles', 'cashier');
    expect(bad.status).toBe(400);
  });

  it('POST /transactions/:id/cancel annule et log audit', async () => {
    const client = fakeClient((sql) => {
      if (sql.includes('FOR UPDATE OF tx')) return { rows: [txRow] };
      if (sql.includes('FROM public.receipts')) return { rows: [] };
      if (sql.startsWith('UPDATE public.payment_transactions')) return { rows: [{ ...txRow, status: 'cancelled', cancelled_at: new Date(), cancellation_reason: 'Erreur de saisie' }] };
      return { rows: [] };
    });
    vi.mocked(db.connect).mockResolvedValue(client as never);
    const res = await request(app).post(`/api/payments/transactions/${TX_ID}/cancel`).set('x-test-roles', 'finance_manager').send({ reason: 'Erreur de saisie confirmée' });
    expect(res.status).toBe(200);
    expect(res.body.transaction.status).toBe('cancelled');
    expect(logAudit).toHaveBeenCalled();
  });

  it('GET /member/:memberId retourne historique', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
      if (sql.includes('COUNT(*)::int AS total FROM public.payment_allocations')) return { rows: [{ total: 0 }] };
      if (sql.includes('my_allocation_amount')) return { rows: [] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([['kata', paidStatus('kata',150,0)]]) as never);
    const res = await request(app).get(`/api/payments/member/${MEMBER_UUID}`).set('x-test-roles', 'cashier');
    expect(res.status).toBe(200);
    expect(res.body.member.member_code).toBe('KYO-001');
  });

  it('GET /status retourne matrice avec summary', async () => {
    vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
      if (sql.includes('FROM public.members m') && sql.includes('ORDER BY')) return { rows: [memberRow] };
      if (sql.includes('SUM(total_amount)')) return { rows: [{ count: 1, total_amount: '150' }] };
      return { rows: [] };
    }) as never);
    vi.mocked(computeStatusMatrix).mockResolvedValue(new Map([[MEMBER_UUID, new Map([['kata', paidStatus('kata',150,150)]])]]) as never);
    const res = await request(app).get('/api/payments/status?summary=true&payment_type_codes=kata').set('x-test-roles', 'member_manager');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(1);
    expect(res.body.summary.count).toBe(1);
  });

  it('routes rates: list/create/update/deactivate', async () => {
    function builder(result) {
      const b = {};
      const methods = ['select','insert','update','delete','eq','neq','is','in','gte','lte','order','limit','maybeSingle','single','contains','or','ilike'];
      for (const m of methods) b[m] = vi.fn(() => b);
      b.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
      return b;
    }
    const typeR = { id: 1, code: 'kata', label: 'Kata', active: true };
    const rateR = { id: 10, country_id: null, member_role: null, amount: 150, currency: 'DZD', valid_from: '2026-01-01', valid_to: null, active: true, payment_type: { code: 'kata', label: 'Kata' }, country: null };

    // list
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeR, error: null });
      if (table === 'payment_rates') return builder({ data: [rateR], error: null });
      return builder({ data: null, error: null });
    });
    let res = await request(app).get('/api/payments/rates').set('x-test-roles', 'finance_manager');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);

    // create
    let rateSelectCount = 0;
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeR, error: null });
      if (table === 'payment_rates') {
        const b = builder({ data: [], error: null });
        b.select = vi.fn(() => { rateSelectCount++; b.then = (r,j)=>Promise.resolve(rateSelectCount===1?{data:[],error:null}:{data:rateR,error:null}).then(r,j); return b; });
        b.insert = vi.fn(() => b);
        b.single = vi.fn(() => Promise.resolve({ data: rateR, error: null }));
        return b;
      }
      return builder({ data: null, error: null });
    });
    res = await request(app).post('/api/payments/rates').set('x-test-roles', 'admin').send({ payment_type_code: 'kata', amount: 150, currency: 'DZD', valid_from: '2026-01-01' });
    expect(res.status).toBe(201);
    expect(res.body.rate.id).toBe(10);

    // create avec une devise étrangère
    rateSelectCount = 0;
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_types') return builder({ data: typeR, error: null });
      if (table === 'payment_rates') {
        const b = builder({ data: [], error: null });
        b.select = vi.fn(() => { rateSelectCount++; b.then = (r,j)=>Promise.resolve(rateSelectCount===1?{data:[],error:null}:{data:rateR,error:null}).then(r,j); return b; });
        b.insert = vi.fn(() => b);
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateR, currency: 'EUR' }, error: null }));
        return b;
      }
      return builder({ data: null, error: null });
    });
    res = await request(app).post('/api/payments/rates').set('x-test-roles', 'admin').send({ payment_type_code: 'kata', amount: 80, currency: 'EUR', valid_from: '2026-01-01' });
    expect(res.status).toBe(201);
    expect(res.body.rate.currency).toBe('EUR');

    // update
    let rateCall = 0;
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_rates') {
        rateCall++;
        const b = builder({ data: rateR, error: null });
        b.maybeSingle = vi.fn(() => Promise.resolve({ data: rateR, error: null }));
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateR, amount: 200 }, error: null }));
        b.select = vi.fn(() => { b.then = (r,j)=>Promise.resolve(rateCall===2?{data:[],error:null}:{data:rateR,error:null}).then(r,j); return b; });
        b.update = vi.fn(() => b); b.eq = vi.fn(() => b); b.neq = vi.fn(() => b); b.is = vi.fn(() => b);
        return b;
      }
      return builder({ data: null, error: null });
    });
    res = await request(app).put('/api/payments/rates/10').set('x-test-roles', 'finance_manager').send({ amount: 200 });
    expect(res.status).toBe(200);
    expect(res.body.rate.amount).toBe(200);

    // deactivate
    vi.mocked(supabaseAdmin.from).mockImplementation((table) => {
      if (table === 'payment_rates') {
        const b = builder({ data: { ...rateR, active: false }, error: null });
        b.maybeSingle = vi.fn(() => Promise.resolve({ data: rateR, error: null }));
        b.single = vi.fn(() => Promise.resolve({ data: { ...rateR, active: false }, error: null }));
        b.update = vi.fn(() => b); b.select = vi.fn(() => b); b.eq = vi.fn(() => b);
        return b;
      }
      return builder({ data: null, error: null });
    });
    res = await request(app).delete('/api/payments/rates/10').set('x-test-roles', 'admin');
    expect(res.status).toBe(200);
    expect(res.body.rate.active).toBe(false);
  });

  it('rejette id invalide sur routes paramétrées', async () => {
    const res1 = await request(app).put('/api/payments/rates/0').set('x-test-roles', 'admin').send({ amount: 100 });
    expect(res1.status).toBe(400);
    const res2 = await request(app).delete('/api/payments/rates/abc').set('x-test-roles', 'admin');
    expect(res2.status).toBe(400);
    const res3 = await request(app).post('/api/payments/transactions/bad/cancel').set('x-test-roles', 'admin').send({ reason: 'Motif valide suffisamment long' });
    expect(res3.status).toBe(400);
  });

  it('route inconnue retourne 404', async () => {
    const res = await request(app).get('/api/payments/does-not-exist').set('x-test-roles', 'admin');
    expect(res.status).toBe(404);
  });
});


describe('payment-status.service pure functions', () => {
  it('computePaymentTotals et computeGlobalStatus', async () => {
    const { computePaymentTotals, computeGlobalStatus, computeTypeStatus } = await import('../src/modules/payments/payment-status.service');
    const statuses = [
      { payment_type: 'kata', amount_paid: 150, amount_expected: 150, status: 'paid', currency: 'DZD' },
      { payment_type: 'kumite', amount_paid: 0, amount_expected: 100, status: 'none', currency: 'DZD' },
    ] as any;
    expect(computePaymentTotals(statuses)).toEqual({ total_paid: 150, total_expected: 250 });
    expect(computeGlobalStatus(statuses)).toBe('partial');
    expect(computeTypeStatus(100, 100)).toBe('paid');
    expect(computeTypeStatus(100, 0)).toBe('none');
    expect(computeTypeStatus(100, 50)).toBe('partial');
    expect(computeTypeStatus(0, 0)).toBe('not_applicable');

    expect(computeGlobalStatus([{ payment_type:'kata', amount_paid:0, amount_expected:0, status:'not_applicable', currency:'DZD' }] as any)).toBe('not_applicable_all');
    expect(computeGlobalStatus([{ payment_type:'kata', amount_paid:0, amount_expected:100, status:'none', currency:'DZD' }] as any)).toBe('none');
    expect(computeGlobalStatus([{ payment_type:'kata', amount_paid:100, amount_expected:100, status:'paid', currency:'DZD' }] as any)).toBe('paid');
  });
});
