import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});
vi.mock('../src/modules/receipts/receipt-pdf.service', () => ({
  generatePdfBuffer: vi.fn(async () => Buffer.from('%PDF-1.4 test')),
}));
vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return { ...actual, computeMemberStatuses: vi.fn(), computeMembersStatus: vi.fn() };
});

import { db } from '../src/services/db';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { computeMemberStatuses, computeMembersStatus } from '../src/modules/payments/payment-status.service';
import { generateIndividual, generateCollective } from '../src/modules/receipts/receipts.service';
import { fakeClient, queryFrom } from './helpers/mocks';

const MEMBER = '66666666-6666-4666-8666-666666666666';
const OTHER = '77777777-7777-4777-8777-777777777777';
const TX = '88888888-8888-4888-8888-888888888888';
const ACTOR = '99999999-9999-4999-8999-999999999999';

const memberRow = {
  id: MEMBER, member_id: 'KYO-030', first_name: 'Nadia', last_name: 'Bouzid',
  country_id: '1', role: 'athlete', country_name: 'Algérie', country_iso2: 'DZ',
};
const typeRows = [
  { code: 'kata', label: 'Kata' },
  { code: 'kumite', label: 'Kumite' },
  { code: 'technical_stage', label: 'Stage technique' },
];
const contribution = {
  id: TX, transaction_ref: 'PAY-2026-0010', mode: 'individual', payment_method: 'cash',
  external_reference: null, tx_notes: null, created_at: new Date(), created_by_name: 'Caissier',
  type_code: 'kata', type_label: 'Kata', amount: '150',
};
const txRow = {
  id: TX, transaction_ref: 'PAY-2026-0011', mode: 'collective', status: 'validated',
  type_code: 'kata', type_label: 'Kata', total_amount: '300', payment_method: 'cash',
  created_by_name: 'Caissier', notes: null,
};
const allocationRows = [
  {
    id: 'alloc-1', member_id: MEMBER, amount: '150', member_code: 'KYO-030',
    first_name: 'Nadia', last_name: 'Bouzid', role: 'athlete', country_name: 'Algérie', country_iso2: 'DZ',
  },
  {
    id: 'alloc-2', member_id: OTHER, amount: '150', member_code: 'KYO-031',
    first_name: 'Karim', last_name: 'Amrani', role: 'coach', country_name: 'Algérie', country_iso2: 'DZ',
  },
];

const paidStatus = (expected: number, paid: number) => ({
  payment_type: 'kata' as const,
  amount_expected: expected,
  amount_paid: paid,
  status: paid === 0 ? 'none' as const : paid >= expected ? 'paid' as const : 'partial' as const,
  currency: 'DZD' as const,
});

function installReads(options: {
  contributions?: typeof contribution[];
  transaction?: typeof txRow;
  allocations?: typeof allocationRows[];
  existingReceipts?: Array<Record<string, unknown>>;
} = {}) {
  vi.mocked(db.query).mockImplementation(queryFrom((sql) => {
    if (sql.includes('FROM public.members m')) return { rows: [memberRow] };
    if (sql.includes('FROM public.payment_types')) return { rows: typeRows };
    if (sql.includes('FROM public.payment_allocations pa') && sql.includes('tx.status')) {
      return { rows: options.contributions ?? [contribution] };
    }
    if (sql.includes('FROM public.payment_transactions tx')) return { rows: [options.transaction ?? txRow] };
    if (sql.includes('FROM public.payment_allocations pa') && sql.includes('pa.transaction_id')) {
      return { rows: options.allocations ?? allocationRows };
    }
    if (sql.includes('FROM public.receipts')) return { rows: options.existingReceipts ?? [] };
    return { rows: [] };
  }) as never);
}

function installInserts(journal: string[], rows: Array<Record<string, unknown>> = []) {
  let index = 0;
  const client = fakeClient((sql) => {
    if (sql.startsWith('INSERT INTO public.receipts')) {
      index += 1;
      const fallback = {
        id: `receipt-${index}`,
        receipt_number: `REC-2026-${String(index).padStart(4, '0')}`,
        issued_at: new Date(),
        status: 'issued',
      };
      return { rows: [rows[index - 1] ?? fallback] };
    }
    return { rows: [] };
  }, journal);
  vi.mocked(db.connect).mockResolvedValue(client as never);
  return client;
}

describe('C.8 — reçus : aucune émission sans paiement, collectif contrôlé', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
    vi.mocked(computeMemberStatuses).mockReset();
    vi.mocked(computeMembersStatus).mockReset();
  });

  it('n’émet de reçu que pour les prestations réellement payées', async () => {
    installReads();
    const journal: string[] = [];
    installInserts(journal);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([
      ['kata', paidStatus(150, 150)],
      ['kumite', paidStatus(100, 0)],
      ['technical_stage', {
        payment_type: 'technical_stage', amount_expected: 0, amount_paid: 0,
        status: 'not_applicable', currency: 'DZD',
      }],
    ]) as never);

    const { response, audits } = await generateIndividual({
      member_id: MEMBER,
      payment_type_codes: ['kata', 'kumite', 'technical_stage'],
    }, { id: ACTOR, roles: ['cashier'] } as never);

    expect(response.receipts).toHaveLength(1);
    expect(response.receipts[0]!.types[0]!.amount_paid).toBe(150);
    expect(response.receipts[0]!.types[0]!.amount_remaining).toBe(0);
    expect(response.excluded).toEqual([
      { code: 'kumite', reason: 'no_payment' },
      { code: 'technical_stage', reason: 'not_applicable' },
    ]);
    expect(response.receipts[0]!.pdf_ready).toBe(true);
    expect(audits).toHaveLength(1);
    expect(audits[0]!.action).toBe('receipt_issued');
    expect(journal.filter((entry) => entry.startsWith('INSERT INTO public.receipts'))).toHaveLength(1);
    expect(journal).toContain('COMMIT');
    expect(supabaseAdmin.storage.from).toHaveBeenCalledWith('receipts');
  });

  it('refuse toute génération quand aucune prestation n’est payée', async () => {
    installReads();
    const journal: string[] = [];
    installInserts(journal);
    vi.mocked(computeMemberStatuses).mockResolvedValue(new Map([
      ['kumite', paidStatus(100, 0)],
    ]) as never);

    await expect(generateIndividual({
      member_code: 'KYO-030', payment_type_codes: ['kumite'],
    }, { id: ACTOR, roles: ['cashier'] } as never)).rejects.toMatchObject({
      status: 400, code: 'no_payable_types',
    });
    expect(journal).toEqual([]);
  });

  it('refuse un reçu sur transaction collective annulée', async () => {
    installReads({ transaction: { ...txRow, status: 'cancelled' } });
    const journal: string[] = [];
    installInserts(journal);

    await expect(generateCollective({
      transaction_id: TX, scope: 'both',
    }, { id: ACTOR, roles: ['cashier'] } as never, false)).rejects.toMatchObject({
      status: 409, code: 'cancelled',
    });
    expect(journal).toEqual([]);
  });

  it('bloque la duplication puis autorise la réémission explicite (?reissue=true)', async () => {
    installReads({ existingReceipts: [{ id: 'r-old', receipt_number: 'REC-2025-0001', member_id: null }] });
    const journal: string[] = [];
    installInserts(journal);
    vi.mocked(computeMembersStatus).mockResolvedValue(new Map([
      [MEMBER, paidStatus(150, 150)],
      [OTHER, paidStatus(150, 150)],
    ]) as never);

    const input = { transaction_id: TX, scope: 'both' as const };
    await expect(generateCollective(input, { id: ACTOR, roles: ['cashier'] } as never, false))
      .rejects.toMatchObject({
        status: 409,
        code: 'receipt_already_issued',
        details: { hint: expect.stringContaining('reissue=true') },
      });
    expect(journal).toEqual([]);

    const { response, audits } = await generateCollective(
      input, { id: ACTOR, roles: ['cashier'] } as never, true,
    );
    expect(response.global).toBeDefined();
    expect(response.per_member).toHaveLength(2);
    expect(response.per_member.reduce((sum, item) => sum + item.amount, 0)).toBe(300);
    expect(audits.every((audit) => audit.action === 'receipt_reissued')).toBe(true);
    expect(journal.filter((entry) => entry.startsWith('INSERT INTO public.receipts'))).toHaveLength(3);
    expect(journal).toContain('COMMIT');
  });
});
