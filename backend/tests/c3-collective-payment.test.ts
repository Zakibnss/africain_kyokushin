import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return { ...actual, computeStatusMatrix: vi.fn(), computeMemberStatus: vi.fn() };
});

import { db } from '../src/services/db';
import { computeStatusMatrix } from '../src/modules/payments/payment-status.service';
import { createCollective } from '../src/modules/payments/payments.service';
import { fakeClient, queryFrom } from './helpers/mocks';

const IDS = [
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
];
const ACTOR = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', roles: ['cashier'] as const };
const ADMIN = { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', roles: ['admin'] as const };
const TYPE = { id: '1', code: 'kata', label: 'Kata', description: null, active: true };
const COUNTRY = { id: '1', name: 'Algérie', iso2: 'DZ' };

function memberRow(id: string, index: number) {
  return {
    id,
    member_id: `KYO-${String(index).padStart(3, '0')}`,
    first_name: 'Membre',
    last_name: String(index),
    country_id: '1',
    role: 'athlete',
    country_name: 'Algérie',
    country_iso2: 'DZ',
  };
}

function statuses(paidIds: string[] = []) {
  const matrix = new Map<string, Map<string, unknown>>();
  for (const id of IDS) {
    const paid = paidIds.includes(id);
    matrix.set(id, new Map([['kata', {
      payment_type: 'kata',
      amount_paid: paid ? 150 : 0,
      amount_expected: 150,
      status: paid ? 'paid' : 'none',
      currency: 'DZD',
    }]]));
  }
  return matrix;
}

function installDb(paidIds: string[] = [], journal: string[] = [], overrides: {
  memberIds?: string[];
  wrongCountry?: boolean;
} = {}) {
  vi.mocked(computeStatusMatrix).mockResolvedValue(statuses(paidIds) as never);

  vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
    if (sql.includes('FROM public.payment_types')) return { rows: [TYPE] };
    if (sql.includes('FROM public.countries')) return { rows: [COUNTRY] };
    return { rows: [] };
  }) as never);

  const client = fakeClient((sql, params) => {
    if (sql.includes('FOR SHARE OF m')) {
      const requested = (params[0] as string[]) ?? [];
      const rows = overrides.memberIds ?? IDS;
      return {
        rows: rows.filter((id) => requested.includes(id)).map((id, index) => {
          const row = memberRow(id, index + 1);
          return overrides.wrongCountry ? { ...row, country_id: '2' } : row;
        }),
      };
    }
    if (sql.startsWith('INSERT INTO public.payment_transactions')) {
      return {
        rows: [{
          id: 'tx-1', transaction_ref: 'PAY-2026-0001', payment_type_id: '1',
          mode: 'collective', status: 'validated', country_id: '1',
          total_amount: String(params[2]), currency: 'DZD',
          participant_count: String(params[3]), payment_method: params[4],
          external_reference: params[5], notes: params[6], created_at: new Date(),
          created_by: ACTOR.id, cancelled_at: null, cancelled_by: null, cancellation_reason: null,
        }],
        rowCount: 1,
      };
    }
    if (sql.startsWith('INSERT INTO public.payment_allocations')) {
      const ids = (params[1] as string[]) ?? [];
      return {
        rows: ids.map((id, index) => ({ id: `alloc-${index}`, member_id: id, amount: String(params[2]) })),
        rowCount: ids.length,
      };
    }
    return { rows: [] };
  }, journal);
  vi.mocked(db.connect).mockResolvedValue(client as never);
  return client;
}

describe('C.3 — paiement collectif atomique et calcul serveur du total', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(computeStatusMatrix).mockReset();
  });

  it('recalcule le total côté serveur (prix × éligibles) et crée une allocation par membre', async () => {
    const journal: string[] = [];
    installDb([], journal);

    const { response, audit, audits } = await createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: IDS, exclude_already_paid: true,
    }, ACTOR as never);

    expect(response.transaction.total_amount).toBe(450);
    expect(response.transaction.participant_count).toBe(3);
    expect(response.allocations).toHaveLength(3);
    expect(response.allocations.every((item) => item.amount === 150)).toBe(true);
    expect(response.excluded).toEqual([]);
    expect(response.price_per_person).toBe(150);
    expect(response.per_member_status).toHaveLength(3);
    expect(response.per_member_status.map((item) => item.member_code)).toEqual([
      'KYO-001', 'KYO-002', 'KYO-003',
    ]);
    expect(response.per_member_status.every((item) => item.amount_allocated === 150)).toBe(true);
    expect(response.per_member_status.every((item) => item.previous_status === 'none')).toBe(true);
    expect(response.per_member_status.every((item) => item.new_status === 'paid')).toBe(true);
    expect(audit.details.total_amount).toBe(450);
    expect(audits).toHaveLength(3);
    expect(audits?.every((item) => item.action === 'payment_collective_member_allocated')).toBe(true);
    expect(audits?.every((item) => item.entityTable === 'payment_allocations')).toBe(true);
    expect(audits?.[0]?.details).toMatchObject({
      transaction_id: 'tx-1', member_id: IDS[0], member_code: 'KYO-001', amount: 150,
    });
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('COMMIT');
    expect(journal.some((sql) => sql.includes('FOR SHARE OF m'))).toBe(true);
  });

  it('exclut les membres déjà payés et ne facture que les éligibles', async () => {
    installDb([IDS[0]!]);

    const { response } = await createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: IDS, exclude_already_paid: true,
    }, ACTOR as never);

    expect(response.transaction.total_amount).toBe(300);
    expect(response.transaction.participant_count).toBe(2);
    expect(response.allocations).toHaveLength(2);
    expect(response.per_member_status).toHaveLength(2);
    expect(response.per_member_status.some((item) => item.member_id === IDS[0])).toBe(false);
    expect(response.excluded).toEqual([{
      member_id: IDS[0], member_code: 'KYO-001', reason: 'already_paid',
    }]);
  });

  it('revérifie les statuts après commit et renvoie previous_status/new_status', async () => {
    installDb([]);
    const after = new Map<string, Map<string, unknown>>();
    IDS.forEach((id, index) => {
      const paid = index === 0 ? 150 : 75;
      after.set(id, new Map([['kata', {
        payment_type: 'kata',
        amount_paid: paid,
        amount_expected: 150,
        status: paid >= 150 ? 'paid' : 'partial',
        currency: 'DZD',
      }]]));
    });
    vi.mocked(computeStatusMatrix).mockReset();
    vi.mocked(computeStatusMatrix)
      .mockResolvedValueOnce(statuses([]) as never)
      .mockResolvedValueOnce(after as never);

    const { response } = await createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: IDS, exclude_already_paid: true,
    }, ACTOR as never);

    expect(vi.mocked(computeStatusMatrix)).toHaveBeenCalledTimes(2);
    expect(response.per_member_status.map((item) => item.new_status)).toEqual([
      'paid', 'partial', 'partial',
    ]);
    expect(response.per_member_status.every((item) => item.previous_status === 'none')).toBe(true);
  });

  it('refuse les doublons de member_ids dans la même transaction', async () => {
    const journal: string[] = [];
    installDb([], journal);

    await expect(createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: [IDS[0]!, IDS[0]!], exclude_already_paid: true,
    }, ACTOR as never)).rejects.toMatchObject({ status: 400, code: 'duplicate_member_ids' });
    expect(journal).toContain('ROLLBACK');
    expect(journal).not.toContain('COMMIT');
  });

  it('refuse un membre d’un autre pays', async () => {
    installDb([], [], { wrongCountry: true });

    await expect(createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: [IDS[0]!], exclude_already_paid: true,
    }, ACTOR as never)).rejects.toMatchObject({ status: 400, code: 'wrong_country' });
  });

  it('réserve l’inclusion de membres déjà payés aux administrateurs', async () => {
    installDb([IDS[0]!]);

    await expect(createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: IDS, exclude_already_paid: false,
    }, ACTOR as never)).rejects.toMatchObject({ status: 403, code: 'override_forbidden' });

    const { response } = await createCollective({
      payment_type_code: 'kata', country_id: 1, price_per_person: 150,
      member_ids: IDS, exclude_already_paid: false,
      override_confirmed: true, notes: 'Validation manuelle du double paiement',
    }, ADMIN as never);
    expect(response.transaction.total_amount).toBe(450);
    expect(response.warning).toContain('déjà payé');
  });
});
