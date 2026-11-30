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
  return { ...actual, computeStatusMatrix: vi.fn() };
});

vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const header = req.header('x-test-roles');
    if (!header) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    req.user = {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'staff@test.local',
      display_name: null,
      roles: String(header).split(','),
    };
    next();
  },
  currentUser: (req: any) => req.user,
}));

import express from 'express';
import request from 'supertest';
import { logAudit } from '../src/services/audit.service';
import { db } from '../src/services/db';
import { computeStatusMatrix } from '../src/modules/payments/payment-status.service';
import { algiersDate } from '../src/utils/time';
import { accountingRouter } from '../src/modules/accounting';
import {
  getAccountingDashboard,
  resolveAccountingPeriod,
} from '../src/modules/accounting/accounting.service';
import { accountingCacheSize, invalidateAccountingCache } from '../src/modules/accounting/accounting.cache';
import { queryFrom } from './helpers/mocks';

const M1 = 'aaaa1111-1111-4111-8111-111111111111';
const M2 = 'aaaa2222-2222-4222-8222-222222222222';
const T1 = 'bbbb1111-1111-4111-8111-111111111111';
const U1 = 'cccc1111-1111-4111-8111-111111111111';
const REASON = 'Motif interne très détaillé qui ne doit jamais être exposé en entier au caissier.';

const types = [
  { id: 1, code: 'kata', label: 'Kata' },
  { id: 2, code: 'kumite', label: 'Kumite' },
];
const countries = [{ id: 1, name: 'Algérie', iso2: 'DZ' }];
const members = [
  { id: M1, member_id: 'KYK-001', country_id: 1, role: 'athlete' },
  { id: M2, member_id: 'KYK-002', country_id: 1, role: 'coach' },
];
const profiles = [{ user_id: U1, display_name: 'Caissier Test' }];

function status(code: string, expected: number, paid: number) {
  return {
    payment_type: code,
    amount_expected: expected,
    amount_paid: paid,
    status: expected === 0 && paid === 0 ? 'not_applicable' : paid >= expected ? 'paid' : paid > 0 ? 'partial' : 'none',
    currency: 'DZD',
  };
}

function fixtures() {
  const today = algiersDate();
  const createdAt = `${today}T10:30:00+01:00`;
  const validated = {
    id: T1,
    transaction_ref: 'PAY-TEST-001',
    created_at: createdAt,
    created_by: U1,
    payment_type_id: 1,
    mode: 'individual',
    status: 'validated',
    country_id: 1,
    total_amount: '600000',
    currency: 'DZD',
    participant_count: 1,
    cancelled_at: null,
    cancelled_by: null,
    cancellation_reason: null,
  };
  const cancelled = [1, 2, 3, 4].map((index) => ({
    ...validated,
    id: `bbbb2222-2222-4222-8222-22222222222${index}`,
    transaction_ref: `PAY-CANCEL-00${index}`,
    total_amount: '50000',
    status: 'cancelled',
    cancelled_at: `${today}T${String(11 + index).padStart(2, '0')}:00:00+01:00`,
    cancelled_by: U1,
    cancellation_reason: REASON,
  }));
  const transactions = [validated, ...cancelled];
  const allocations = [{ transaction_id: T1, member_id: M1, amount: '600000' }];
  const receipts = [
    { id: 'dddd1111-1111-4111-8111-111111111111', status: 'issued', issued_at: createdAt, cancelled_at: null },
    {
      id: 'dddd2222-2222-4222-8222-222222222222',
      status: 'cancelled',
      issued_at: createdAt,
      cancelled_at: `${today}T15:00:00+01:00`,
    },
  ];
  return { today, createdAt, transactions, cancelled, allocations, receipts };
}

function install(sqlLog: string[] = []) {
  const fx = fixtures();
  vi.mocked(computeStatusMatrix).mockResolvedValue(
    new Map([
      [M1, new Map([['kata', status('kata', 100_000, 600_000)]])],
      [M2, new Map([['kata', status('kata', 100_000, 0)]])],
    ]) as never,
  );
  vi.mocked(db.query).mockImplementation(
    queryFrom((statement) => {
      sqlLog.push(statement);
      if (statement.includes('FROM public.payment_types')) return { rows: types };
      if (statement.includes('FROM public.countries')) return { rows: countries };
      if (statement.includes('FROM public.members')) return { rows: members };
      if (statement.includes('FROM public.profiles')) return { rows: profiles };
      if (statement.includes('COALESCE(SUM(pa.amount)')) {
        return {
          rows: [
            {
              total_received: '600000',
              transactions_validated: '1',
              total_cancelled: '200000',
              transactions_cancelled: '4',
            },
          ],
        };
      }
      if (statement.includes('FROM public.payment_allocations')) return { rows: fx.allocations };
      if (statement.includes("status = 'cancelled' AND (cancelled_at")) return { rows: fx.cancelled };
      if (statement.includes('FROM public.payment_transactions')) return { rows: fx.transactions };
      if (statement.includes('FROM public.receipts')) return { rows: fx.receipts };
      return { rows: [] };
    }) as never,
  );
  return fx;
}

describe('Phase 9 — dashboard comptable', () => {
  beforeEach(() => {
    invalidateAccountingCache();
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.mocked(computeStatusMatrix).mockReset();
    vi.mocked(logAudit).mockClear();
  });

  it('résout les périodes et conserve des bornes SQL vides pour "all"', () => {
    const all = resolveAccountingPeriod({ period: 'all' });
    expect(all.key).toBe('all');
    expect(all.sqlFrom).toBeNull();
    expect(all.sqlTo).toBeNull();

    const custom = resolveAccountingPeriod({ period: 'month', from_date: '2026-01-01' });
    expect(custom.key).toBe('custom');
    expect(custom.from).toBe('2026-01-01');
    expect(custom.label).toBe(`2026-01-01 → ${custom.to}`);
    expect(custom.sqlFrom).toBe('2026-01-01');

    const week = resolveAccountingPeriod({ period: 'week' });
    const monday = new Date(`${week.from}T12:00:00.000Z`);
    expect(monday.getUTCDay()).toBe(1);
  });

  it('agrège les KPI, statuts, répartitions et alertes sans N+1', async () => {
    const sqlLog: string[] = [];
    install(sqlLog);

    const dashboard = await getAccountingDashboard({ period: 'today' });

    const aggregateSql = sqlLog.find((statement) => statement.includes('COALESCE(SUM(pa.amount)'))!;
    expect(aggregateSql).toContain("tx.status = 'validated'");
    expect(aggregateSql).toContain('SUM(pa.amount)');
    expect(aggregateSql).toContain("tx.status = 'cancelled'");

    expect(dashboard.kpis).toMatchObject({
      total_received: 600_000,
      total_cancelled: 200_000,
      transactions_validated: 1,
      transactions_cancelled: 4,
      receipts_issued: 1,
      receipts_cancelled: 1,
      members_paid: 1,
      members_partial: 0,
      members_unpaid: 1,
      currency: 'DZD',
    });
    expect(dashboard.today.total_received).toBe(600_000);
    expect(dashboard.today.last_transaction_at).toBe('10:30');
    expect(dashboard.by_payment_type[0]).toMatchObject({
      code: 'kata',
      received: 600_000,
      expected: 200_000,
      remaining: 0,
      transactions_count: 1,
    });
    expect(dashboard.by_country[0]).toMatchObject({
      country_name: 'Algérie',
      received: 600_000,
      members_count: 2,
      paid_count: 1,
    });
    expect(dashboard.recent_transactions).toHaveLength(5);
    expect(dashboard.recent_cancellations).toHaveLength(4);
    expect(dashboard.alerts.map((alert) => alert.type)).toEqual([
      'many_cancellations_today',
      'receipt_cancelled_today',
      'large_transaction',
      'surplus_payment',
    ]);
  });

  it('sert le cache pendant 5 minutes et le vide sur invalidation', async () => {
    install();
    await getAccountingDashboard({ period: 'all' });
    const callsAfterFirst = vi.mocked(db.query).mock.calls.length;
    expect(accountingCacheSize()).toBe(1);

    await getAccountingDashboard({ period: 'all' });
    expect(vi.mocked(db.query).mock.calls.length).toBe(callsAfterFirst);

    invalidateAccountingCache();
    expect(accountingCacheSize()).toBe(0);
    await getAccountingDashboard({ period: 'all' });
    expect(vi.mocked(db.query).mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it('applique le garde de rôle, tronque le motif du caissier et audite sans montant', async () => {
    install();
    const app = express();
    app.use(express.json());
    app.use('/api/accounting', accountingRouter);

    const denied = await request(app)
      .get('/api/accounting/dashboard')
      .set('x-test-roles', 'member_manager');
    expect(denied.status).toBe(403);

    const cashier = await request(app)
      .get('/api/accounting/dashboard?period=today')
      .set('x-test-roles', 'cashier');
    expect(cashier.status).toBe(200);
    const cashierReason = cashier.body.recent_cancellations[0].reason as string;
    expect(cashierReason.length).toBeLessThanOrEqual(51);
    expect(cashierReason).toContain('…');

    const auditDetails = vi.mocked(logAudit).mock.calls[0]?.[0].details as Record<string, unknown>;
    expect(auditDetails).toEqual({
      period: 'today',
      from_date: expect.any(String),
      to_date: expect.any(String),
    });
    expect(JSON.stringify(auditDetails)).not.toContain('600000');

    invalidateAccountingCache();
    const admin = await request(app)
      .get('/api/accounting/dashboard?period=today')
      .set('x-test-roles', 'admin');
    expect(admin.status).toBe(200);
    expect(admin.body.recent_cancellations[0].reason).toBe(REASON);
  });
});
