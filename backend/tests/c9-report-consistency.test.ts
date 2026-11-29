import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/modules/payments/payments.service', () => ({
  listPaymentTypes: vi.fn(async () => [
    { id: 1, code: 'kata', label: 'Kata', description: null, active: true },
    { id: 2, code: 'kumite', label: 'Kumite', description: null, active: true },
  ]),
}));
vi.mock('../src/modules/payments/payment-status.service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/modules/payments/payment-status.service')>();
  return { ...actual, resolveExpectedAmountMatrix: vi.fn() };
});

import { db } from '../src/services/db';
import { resolveExpectedAmountMatrix } from '../src/modules/payments/payment-status.service';
import { buildFinancialReport } from '../src/modules/reports/reports.service';
import { queryFrom } from './helpers/mocks';
import type { FinancialReportQuery } from '../src/modules/reports/reports.schemas';

const M1 = 'aaaa1111-1111-4111-8111-111111111111';
const M2 = 'aaaa2222-2222-4222-8222-222222222222';
const M3 = 'aaaa3333-3333-4333-8333-333333333333';

const countries = [
  { id: '1', name: 'Algérie', iso2: 'DZ ' },
  { id: '2', name: 'Maroc', iso2: 'MA' },
];
const members = [
  { id: M1, member_code: 'KYO-001', first_name: 'Amina', last_name: 'Benzaid', country_id: '1', role: 'athlete' },
  { id: M2, member_code: 'KYO-002', first_name: 'Karim', last_name: 'Amrani', country_id: '1', role: 'coach' },
  { id: M3, member_code: 'KYO-003', first_name: 'Inès', last_name: 'Kaci', country_id: '2', role: 'athlete' },
];

const query: FinancialReportQuery = {
  payment_type_codes: ['kata', 'kumite'],
  country_ids: [1, 2],
  include_zero: true,
  include_details: true,
};

function matrix(amount = 150) {
  const byMember = (kata: number, kumite: number) => new Map([
    ['kata', { amount: kata, rate_id: 1 }],
    ['kumite', { amount: kumite, rate_id: 2 }],
  ]);
  return new Map([
    [M1, byMember(amount, 100)],
    [M2, byMember(amount, 100)],
    [M3, byMember(amount, 100)],
  ]);
}

function paidRows(rows: Array<[string, string, string]>) {
  return rows.map(([member_id, payment_type_code, amount]) => ({
    member_id, payment_type_code, amount,
  }));
}

function install(paid: Array<[string, string, string]>, expected = matrix()) {
  vi.mocked(resolveExpectedAmountMatrix).mockResolvedValue(expected as never);
  const sql: string[] = [];
  vi.mocked(db.query).mockImplementation(queryFrom((statement) => {
    sql.push(statement);
    if (statement.includes('FROM public.countries')) return { rows: countries };
    if (statement.includes('FROM public.members')) return { rows: members };
    if (statement.includes('FROM public.payment_allocations')) return { rows: paidRows(paid) };
    return { rows: [] };
  }) as never);
  return sql;
}

describe('C.9 — cohérence des rapports financiers', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.mocked(resolveExpectedAmountMatrix).mockReset();
  });

  it('ne comptabilise que les transactions validées et garde des restes par ligne ≥ 0', async () => {
    const sql = install([
      [M1, 'kata', '150'], [M1, 'kumite', '40'],
      [M2, 'kumite', '100'],
      [M3, 'kata', '75'],
    ]);

    const report = await buildFinancialReport(query);

    const allocationQuery = sql.find((statement) => statement.includes('FROM public.payment_allocations'))!;
    expect(allocationQuery).toContain("tx.status = 'validated'");
    expect(allocationQuery).toContain('AT TIME ZONE');

    expect(report.summary.total_expected).toBe(750);
    expect(report.summary.total_received).toBe(365);
    expect(report.summary.total_remaining).toBe(385);
    expect(report.summary.total_remaining).toBe(
      report.summary.total_expected - report.summary.total_received,
    );
    expect(report.summary.currency).toBe('DZD');
    expect(report.summary.payments_partial).toBe(3);
    expect(report.summary.participants_count).toBe(3);

    expect(report.details).toHaveLength(6);
    expect(report.details!.every((line) => line.remaining >= 0)).toBe(true);
    expect(report.details!.every((line) => ['paid', 'partial', 'none'].includes(line.status))).toBe(true);
    expect(report.details!.find((line) => line.member_id === M1 && line.payment_type_code === 'kata'))
      .toMatchObject({ status: 'paid', expected: 150, received: 150, remaining: 0 });
    expect(report.details!.find((line) => line.member_id === M3 && line.payment_type_code === 'kata'))
      .toMatchObject({ status: 'partial', expected: 150, received: 75, remaining: 75 });

    const typeRemaining = report.by_type.reduce((sum, type) => sum + type.remaining, 0);
    const countryRemaining = report.by_country.reduce((sum, country) => sum + country.total_remaining, 0);
    expect(typeRemaining).toBe(385);
    expect(countryRemaining).toBe(385);
    expect(report.by_country.find((country) => country.country_id === 1))
      .toMatchObject({ participants_count: 2, total_expected: 500, total_received: 290, total_remaining: 210 });
  });

  it('conserve un reste global négatif en cas de trop-perçu sans rendre les lignes négatives', async () => {
    install([[M1, 'kata', '200']], new Map([
      [M1, new Map([['kata', { amount: 150, rate_id: 1 }]])],
      [M2, new Map([['kata', { amount: 0, rate_id: null }]])],
      [M3, new Map([['kata', { amount: 0, rate_id: null }]])],
    ]));

    const report = await buildFinancialReport({ ...query, payment_type_codes: ['kata'] });

    expect(report.summary.total_received).toBe(200);
    expect(report.summary.total_remaining).toBe(-50);
    expect(report.details!.every((line) => line.remaining >= 0)).toBe(true);
    expect(report.by_country.find((country) => country.country_id === 1)!.total_remaining).toBe(0);
    expect(report.summary.payments_done).toBe(1);
  });

  it('arrondit une seule fois en DZD et rejette les filtres inconnus', async () => {
    install([[M1, 'kata', '40.005']], new Map([
      [M1, new Map([['kata', { amount: 100.004, rate_id: 1 }]])],
      [M2, new Map([['kata', { amount: 0, rate_id: null }]])],
      [M3, new Map([['kata', { amount: 0, rate_id: null }]])],
    ]));

    const report = await buildFinancialReport({ ...query, payment_type_codes: ['kata'] });
    expect(report.summary.total_expected).toBe(100);
    expect(report.summary.total_received).toBe(40.01);
    expect(report.details![0]!.remaining).toBe(60);

    await expect(buildFinancialReport({ ...query, payment_type_codes: ['unknown' as never] }))
      .rejects.toMatchObject({ status: 400, code: 'invalid_payment_type' });
    await expect(buildFinancialReport({ ...query, country_ids: [999] }))
      .rejects.toMatchObject({ status: 400, code: 'invalid_country' });
  });
});
