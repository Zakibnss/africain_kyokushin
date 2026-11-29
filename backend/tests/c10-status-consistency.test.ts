import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../src/services/db';
import {
  computeGlobalStatus,
  computePaymentTotals,
  computeStatusMatrix,
  computeTypeStatus,
  resolveExpectedAmountMatrix,
  type MemberPaymentStatus,
  type RateSubject,
} from '../src/modules/payments/payment-status.service';
import { queryFrom } from './helpers/mocks';

const M1 = 'bbbb1111-1111-4111-8111-111111111111';
const M2 = 'bbbb2222-2222-4222-8222-222222222222';
const M3 = 'bbbb3333-3333-4333-8333-333333333333';
const AT_DATE = new Date('2026-06-15T12:00:00.000Z');

const rates = [
  { id: '10', code: 'kata', country_id: '1', member_role: 'athlete', amount: '150', valid_from: '2026-01-01' },
  { id: '11', code: 'kata', country_id: '1', member_role: null, amount: '200', valid_from: '2026-01-01' },
  { id: '12', code: 'kata', country_id: null, member_role: 'athlete', amount: '100', valid_from: '2026-01-01' },
  { id: '13', code: 'kata', country_id: null, member_role: null, amount: '50', valid_from: '2026-01-01' },
];

const subjects: RateSubject[] = [
  { id: M1, country_id: 1, role: 'athlete' },
  { id: M2, country_id: 1, role: 'coach' },
  { id: M3, country_id: 2, role: 'athlete' },
];

function status(
  code: string, expected: number, paid: number,
): MemberPaymentStatus {
  return {
    payment_type: code as MemberPaymentStatus['payment_type'],
    amount_expected: expected,
    amount_paid: paid,
    status: computeTypeStatus(expected, paid),
    currency: 'DZD',
  };
}

describe('C.10 — statuts et tarifs : une seule source de vérité', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
  });

  it('applique la même règle de statut à tous les couples montant attendu / reçu', () => {
    expect(computeTypeStatus(0, 0)).toBe('not_applicable');
    expect(computeTypeStatus(150, 0)).toBe('none');
    expect(computeTypeStatus(150, 50)).toBe('partial');
    expect(computeTypeStatus(150, 149)).toBe('partial');
    expect(computeTypeStatus(150, 150)).toBe('paid');
    expect(computeTypeStatus(150, 200)).toBe('paid');
    expect(computeTypeStatus(0, 50)).toBe('partial');
  });

  it('dérive les totaux et le statut global des statuts par type, sans réimplémentation', () => {
    const allFree = [status('kata', 0, 0), status('kumite', 0, 0)];
    expect(computePaymentTotals(allFree)).toEqual({ total_paid: 0, total_expected: 0 });
    expect(computeGlobalStatus(allFree)).toBe('not_applicable_all');

    expect(computeGlobalStatus([status('kata', 150, 0), status('kumite', 100, 0)])).toBe('none');
    expect(computeGlobalStatus([status('kata', 150, 50), status('kumite', 100, 100)])).toBe('partial');
    expect(computeGlobalStatus([status('kata', 150, 150), status('kumite', 100, 80)])).toBe('partial');
    expect(computeGlobalStatus([status('kata', 150, 150), status('kumite', 100, 100)])).toBe('paid');
    expect(computeGlobalStatus([status('kata', 150, 200), status('kumite', 100, 100)])).toBe('paid');
    expect(computeGlobalStatus([status('kata', 0, 40)])).toBe('not_applicable_all');

    const withNotApplicable = [status('kata', 150, 40), status('kumite', 0, 0)];
    expect(computePaymentTotals(withNotApplicable)).toEqual({ total_paid: 40, total_expected: 150 });
  });

  it('résout les tarifs par priorité pays/rôle en une seule requête', async () => {
    const sql: string[] = [];
    vi.mocked(db.query).mockImplementation(queryFrom((statement) => {
      sql.push(statement);
      if (statement.includes('FROM public.payment_rates')) return { rows: rates };
      return { rows: [] };
    }) as never);

    const matrix = await resolveExpectedAmountMatrix(subjects, ['kata', 'kumite'], AT_DATE);

    expect(sql).toHaveLength(1);
    expect(sql[0]).toContain('pt.active = true');
    expect(sql[0]).toContain('r.active = true');
    expect(matrix.get(M1)!.get('kata')).toEqual({ amount: 150, rate_id: 10 });
    expect(matrix.get(M2)!.get('kata')).toEqual({ amount: 200, rate_id: 11 });
    expect(matrix.get(M3)!.get('kata')).toEqual({ amount: 100, rate_id: 12 });
    expect(matrix.get(M1)!.get('kumite')).toEqual({ amount: 0, rate_id: null });

    // Un pays sans tarif dédié tombe sur le tarif global (niveau 4).
    const globalOnly = await resolveExpectedAmountMatrix(
      [{ id: M3, country_id: 2, role: 'coach' }], ['kata'], AT_DATE,
    );
    expect(globalOnly.get(M3)!.get('kata')).toEqual({ amount: 50, rate_id: 13 });
  });

  it('construit la matrice des statuts en deux requêtes, sans N+1', async () => {
    const sql: string[] = [];
    vi.mocked(db.query).mockImplementation(queryFrom((statement) => {
      sql.push(statement);
      if (statement.includes('FROM public.payment_rates')) return { rows: rates };
      if (statement.includes('FROM public.member_payment_totals')) {
        return { rows: [
          { member_uuid: M1, payment_type: 'kata', amount_paid: '150' },
          { member_uuid: M2, payment_type: 'kata', amount_paid: '80' },
          { member_uuid: M3, payment_type: 'kata', amount_paid: '0' },
        ] };
      }
      return { rows: [] };
    }) as never);

    const matrix = await computeStatusMatrix(subjects, ['kata'], AT_DATE);

    expect(sql).toHaveLength(2);
    expect(matrix.get(M1)!.get('kata')).toMatchObject({ amount_expected: 150, amount_paid: 150, status: 'paid' });
    expect(matrix.get(M2)!.get('kata')).toMatchObject({ amount_expected: 200, amount_paid: 80, status: 'partial' });
    expect(matrix.get(M3)!.get('kata')).toMatchObject({ amount_expected: 100, amount_paid: 0, status: 'none' });
  });

  it('interdit toute réimplémentation locale du calcul de statut dans les autres modules', () => {
    const root = resolve(__dirname, '../src/modules');
    const files = [
      'public/public.routes.ts',
      'receipts/receipts.service.ts',
      'reports/reports.service.ts',
      'payments/payments.service.ts',
    ];
    for (const file of files) {
      const source = readFileSync(resolve(root, file), 'utf8');
      expect(source, `${file} doit réutiliser payment-status.service`).toMatch(/payment-status\.service/);
      expect(source, `${file} ne doit pas recalculer amount >= expected`).not.toMatch(/amount_paid\s*>=\s*amount_expected/);
    }
  });
});
