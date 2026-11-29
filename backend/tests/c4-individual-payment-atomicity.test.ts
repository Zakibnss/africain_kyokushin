import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return { ...actual, computeMemberStatus: vi.fn(), computeMemberStatuses: vi.fn() };
});

import { db } from '../src/services/db';
import { computeMemberStatus } from '../src/modules/payments/payment-status.service';
import { createIndividual } from '../src/modules/payments/payments.service';
import { fakeClient, queryFrom } from './helpers/mocks';

const MEMBER = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const CASHIER = { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', roles: ['cashier'] as const };
const ADMIN = { id: 'ffffffff-ffff-4fff-8fff-ffffffffffff', roles: ['admin'] as const };
const TYPE = { id: '2', code: 'kumite', label: 'Kumite', description: null, active: true };
const memberRow = {
  id: MEMBER, member_id: 'KYO-010', first_name: 'Sarah', last_name: 'Hamidi',
  country_id: '1', role: 'athlete', country_name: 'Algérie', country_iso2: 'DZ',
};

function status(paid: number) {
  return {
    payment_type: 'kumite' as const,
    amount_paid: paid,
    amount_expected: 100,
    status: paid >= 100 ? 'paid' as const : paid > 0 ? 'partial' as const : 'none' as const,
    currency: 'DZD' as const,
  };
}

function installDb(paid: number, journal: string[] = [], failAllocation = false) {
  vi.mocked(computeMemberStatus).mockResolvedValue(status(paid) as never);
  vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
    if (sql.includes('FROM public.members')) return { rows: [memberRow] };
    if (sql.includes('FROM public.payment_types')) return { rows: [TYPE] };
    return { rows: [] };
  }) as never);

  let writeCount = 0;
  const client = fakeClient((sql, params) => {
    writeCount += 1;
    if (sql.startsWith('INSERT INTO public.payment_transactions')) {
      return {
        rows: [{
          id: 'tx-ind-1', transaction_ref: 'PAY-2026-0002', payment_type_id: '2',
          mode: 'individual', status: 'validated', country_id: '1',
          total_amount: String(params[2]), currency: 'DZD', participant_count: 1,
          payment_method: params[3], external_reference: params[4], notes: params[5],
          created_at: new Date(), created_by: CASHIER.id,
          cancelled_at: null, cancelled_by: null, cancellation_reason: null,
        }],
        rowCount: 1,
      };
    }
    if (sql.startsWith('INSERT INTO public.payment_allocations')) {
      if (failAllocation) throw Object.assign(new Error('constraint violation'), { code: '23503' });
      return {
        rows: [{ id: 'alloc-ind-1', member_id: MEMBER, amount: String(params[2]) }],
        rowCount: 1,
      };
    }
    return { rows: [] };
  }, journal);
  vi.mocked(db.connect).mockResolvedValue(client as never);
  return { client, get writeCount() { return writeCount; } };
}

const input = {
  member_id: MEMBER,
  payment_type_code: 'kumite' as const,
  amount: 100,
};

describe('C.4 — atomicité du paiement individuel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(computeMemberStatus).mockReset();
  });

  it('inscrit la transaction et l’allocation dans une seule transaction', async () => {
    const journal: string[] = [];
    installDb(0, journal);

    const { response, audit } = await createIndividual(input, CASHIER as never);

    expect(response.transaction.total_amount).toBe(100);
    expect(response.transaction.mode).toBe('individual');
    expect(response.allocation.amount).toBe(100);
    expect(response.new_status).toBe('none');
    expect(audit.action).toBe('payment_individual_created');
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('COMMIT');
  });

  it('rollback intégral si l’allocation échoue', async () => {
    const journal: string[] = [];
    const installed = installDb(0, journal, true);

    await expect(createIndividual(input, CASHIER as never)).rejects.toMatchObject({ code: '23503' });
    expect(installed.writeCount).toBeGreaterThanOrEqual(2);
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('ROLLBACK');
    expect(journal).not.toContain('COMMIT');
  });

  it('refuse le double paiement avant toute écriture', async () => {
    const journal: string[] = [];
    const { writeCount } = installDb(100, journal);

    await expect(createIndividual(input, CASHIER as never)).rejects.toMatchObject({
      status: 409, code: 'already_paid',
    });
    expect(writeCount).toBe(0);
    expect(journal).toEqual([]);
  });

  it('réserve l’override « déjà payé » aux administrateurs et l’audite', async () => {
    installDb(100);
    await expect(createIndividual({ ...input, override_already_paid: true }, CASHIER as never))
      .rejects.toMatchObject({ status: 403, code: 'override_forbidden' });

    const { response } = await createIndividual({ ...input, override_already_paid: true }, ADMIN as never);
    expect(response.warning).toContain('double paiement');
  });
});
