import type { QueryResultRow } from 'pg';
import { env } from '../../config/env';
import type { PaymentTypeCode } from '../../domain/roles';
import { db } from '../../services/db';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError } from '../../types/errors';
import { ALGIERS_TIME_ZONE, algiersDate, algiersTime } from '../../utils/time';
import {
  computeGlobalStatus,
  computePaymentTotals,
  computeStatusMatrix,
  type MemberPaymentStatus,
  type RateSubject,
} from '../payments/payment-status.service';
import { withAccountingCache } from './accounting.cache';
import type { AccountingDashboardQuery } from './accounting.schemas';
import type {
  AccountingAlert,
  AccountingCountryBreakdown,
  AccountingDashboard,
  AccountingPaymentTypeBreakdown,
  AccountingRecentCancellation,
  AccountingRecentTransaction,
  ResolvedAccountingPeriod,
} from './accounting.types';

/** Même tolérance que `payment-status.service` : REST Supabase si PG est injoignable. */
function isDbTransportError(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code;
  return ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ETIMEDOUT', 'ECONNRESET'].includes(code ?? '');
}

async function rowsWithFallback<T extends QueryResultRow>(
  sql: string,
  params: unknown[],
  fallback: () => Promise<T[]>,
): Promise<T[]> {
  try {
    const { rows } = await db.query<T>(sql, params);
    return rows;
  } catch (error) {
    if (!isDbTransportError(error)) throw error;
    return fallback();
  }
}

const numeric = (value: string | number | null | undefined): number => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function algiersOffsetMinutes(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  const sample = new Date(Date.UTC(year, month - 1, day, 12));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ALGIERS_TIME_ZONE,
    timeZoneName: 'longOffset',
  }).formatToParts(sample);
  const label = parts.find((part) => part.type === 'timeZoneName')?.value ?? 'GMT+01:00';
  const match = /^GMT([+-])(\d{2}):(\d{2})$/.exec(label);
  if (!match) return 60;
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
}

/** Borne UTC incluse/exclusive correspondant à un jour civil à Africa/Algiers. */
function algiersBoundary(date: string, endOfDay = false): string {
  const target = endOfDay ? addDays(date, 1) : date;
  const [year, month, day] = target.split('-').map(Number);
  const offset = algiersOffsetMinutes(target);
  const instant = Date.UTC(year, month - 1, day) - offset * 60_000 - (endOfDay ? 1 : 0);
  return new Date(instant).toISOString();
}

const dayOf = (timestamp: string): string => algiersDate(new Date(timestamp));

function dateBounds(from: string, to: string): { gte: string; lte: string } {
  return { gte: algiersBoundary(from), lte: algiersBoundary(to, true) };
}

export function resolveAccountingPeriod(query: AccountingDashboardQuery): ResolvedAccountingPeriod {
  const today = algiersDate();
  const selected = query.period ?? 'all';
  const baseFrom =
    selected === 'today'
      ? today
      : selected === 'week'
        ? addDays(today, -((new Date(`${today}T12:00:00.000Z`).getUTCDay() + 6) % 7))
        : selected === 'month'
          ? `${today.slice(0, 7)}-01`
          : '1970-01-01';
  const baseTo = today;
  const from = query.from_date ?? baseFrom;
  const to = query.to_date ?? baseTo;
  const custom = query.from_date !== undefined || query.to_date !== undefined;
  const labels: Record<Exclude<ResolvedAccountingPeriod['key'], 'custom'>, string> = {
    today: "Aujourd'hui",
    week: 'Cette semaine',
    month: 'Ce mois',
    all: 'Tout',
  };
  return {
    key: custom ? 'custom' : selected,
    from,
    to,
    label: custom ? `${from} → ${to}` : labels[selected],
    // 'all' sans override reste réellement sans filtre date.
    sqlFrom: selected === 'all' && !query.from_date ? null : from,
    sqlTo: selected === 'all' && !query.to_date ? null : to,
  };
}

interface PaymentTypeRow extends QueryResultRow {
  id: string | number;
  code: string;
  label: string;
}

interface CountryRow extends QueryResultRow {
  id: string | number;
  name: string;
  iso2: string | null;
}

interface MemberRow extends QueryResultRow {
  id: string;
  member_id: string;
  country_id: string | number | null;
  role: string;
}

interface ProfileRow extends QueryResultRow {
  user_id: string;
  display_name: string | null;
}

interface TransactionRow extends QueryResultRow {
  id: string;
  transaction_ref: string;
  created_at: string;
  created_by: string | null;
  payment_type_id: string | number;
  mode: string;
  status: string;
  country_id: string | number | null;
  total_amount: string | number;
  currency: string;
  participant_count: string | number;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
}

interface AllocationRow extends QueryResultRow {
  transaction_id: string;
  member_id: string;
  amount: string | number;
}

interface ReceiptRow extends QueryResultRow {
  id: string;
  status: string;
  issued_at: string;
  cancelled_at: string | null;
}

interface AggregateRow extends QueryResultRow {
  total_received: string | number;
  total_cancelled: string | number;
  transactions_validated: string | number;
  transactions_cancelled: string | number;
}

type NormalizedTransaction = Omit<
  TransactionRow,
  'payment_type_id' | 'country_id' | 'total_amount' | 'participant_count'
> & {
  payment_type_id: number;
  country_id: number | null;
  total_amount: number;
  participant_count: number;
};

type NormalizedAllocation = Omit<AllocationRow, 'amount'> & { amount: number };

const mapType = (row: PaymentTypeRow) => ({
  id: numeric(row.id),
  code: row.code as PaymentTypeCode,
  label: row.label,
});

const mapCountry = (row: CountryRow) => ({
  id: numeric(row.id),
  name: row.name,
  iso2: row.iso2 === null ? null : String(row.iso2).trim(),
});

const mapMember = (row: MemberRow): MemberRow & RateSubject => ({
  ...row,
  country_id: row.country_id === null ? null : numeric(row.country_id),
});

const mapTransaction = (row: TransactionRow): NormalizedTransaction => ({
  ...row,
  id: String(row.id),
  payment_type_id: numeric(row.payment_type_id),
  country_id: row.country_id === null ? null : numeric(row.country_id),
  total_amount: numeric(row.total_amount),
  participant_count: numeric(row.participant_count),
  currency: String(row.currency).trim(),
});

async function loadPaymentTypes(): Promise<Array<{ id: number; code: PaymentTypeCode; label: string }>> {
  const rows = await rowsWithFallback<PaymentTypeRow>(
    `SELECT id, code, label FROM public.payment_types
      WHERE active = true ORDER BY code`,
    [],
    async () => {
      const { data, error } = await supabaseAdmin
        .from('payment_types')
        .select('id, code, label')
        .eq('active', true)
        .order('code');
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les types de paiement.');
      return (data ?? []) as PaymentTypeRow[];
    },
  );
  return rows.map(mapType);
}

async function loadCountries(): Promise<Array<{ id: number; name: string; iso2: string | null }>> {
  const rows = await rowsWithFallback<CountryRow>(
    `SELECT id, name, trim(iso2) AS iso2 FROM public.countries ORDER BY name`,
    [],
    async () => {
      const { data, error } = await supabaseAdmin
        .from('countries')
        .select('id, name, iso2')
        .order('name');
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les pays.');
      return (data ?? []).map((row) => ({
        ...row,
        iso2: row.iso2 === null ? null : String(row.iso2).trim(),
      })) as CountryRow[];
    },
  );
  return rows.map(mapCountry);
}

async function loadMembers(): Promise<Array<MemberRow & RateSubject>> {
  const rows = await rowsWithFallback<MemberRow>(
    `SELECT id::text AS id, member_id, country_id, role::text AS role
       FROM public.members ORDER BY member_id`,
    [],
    async () => {
      const { data, error } = await supabaseAdmin
        .from('members')
        .select('id, member_id, country_id, role')
        .order('member_id');
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les membres.');
      return (data ?? []).map((row) => ({ ...row, id: String(row.id) })) as MemberRow[];
    },
  );
  return rows.map(mapMember);
}

async function loadProfiles(): Promise<Map<string, string | null>> {
  const rows = await rowsWithFallback<ProfileRow>(
    `SELECT user_id::text AS user_id, display_name FROM public.profiles`,
    [],
    async () => {
      const { data, error } = await supabaseAdmin.from('profiles').select('user_id, display_name');
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les profils.');
      return (data ?? []).map((row) => ({ ...row, user_id: String(row.user_id) })) as ProfileRow[];
    },
  );
  return new Map(rows.map((row) => [row.user_id, row.display_name]));
}

async function fetchTransactions(
  sql: string,
  params: unknown[],
  fallback: () => Promise<TransactionRow[]>,
): Promise<NormalizedTransaction[]> {
  const rows = await rowsWithFallback<TransactionRow>(sql, params, fallback);
  return rows.map(mapTransaction);
}

async function loadCreatedTransactions(from: string | null, to: string | null): Promise<NormalizedTransaction[]> {
  const bounds = from && to ? dateBounds(from, to) : null;
  return fetchTransactions(
    `SELECT id::text AS id, transaction_ref, created_at, created_by::text AS created_by,
            payment_type_id, mode::text AS mode, status::text AS status, country_id,
            total_amount::text AS total_amount, currency, participant_count,
            cancelled_at, cancelled_by::text AS cancelled_by, cancellation_reason
       FROM public.payment_transactions
      WHERE ($1::text IS NULL OR (created_at AT TIME ZONE $1)::date >= $2::date)
        AND ($1::text IS NULL OR (created_at AT TIME ZONE $1)::date <= $3::date)
      ORDER BY created_at DESC`,
    [ALGIERS_TIME_ZONE, from, to],
    async () => {
      let query = supabaseAdmin.from('payment_transactions').select(
        'id, transaction_ref, created_at, created_by, payment_type_id, mode, status, country_id, total_amount, currency, participant_count, cancelled_at, cancelled_by, cancellation_reason',
      );
      if (bounds) query = query.gte('created_at', bounds.gte).lte('created_at', bounds.lte);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les transactions.');
      return (data ?? []).map((row) => ({ ...row, id: String(row.id) })) as TransactionRow[];
    },
  );
}

async function loadCancelledToday(date: string): Promise<NormalizedTransaction[]> {
  const bounds = dateBounds(date, date);
  return fetchTransactions(
    `SELECT id::text AS id, transaction_ref, created_at, created_by::text AS created_by,
            payment_type_id, mode::text AS mode, status::text AS status, country_id,
            total_amount::text AS total_amount, currency, participant_count,
            cancelled_at, cancelled_by::text AS cancelled_by, cancellation_reason
       FROM public.payment_transactions
      WHERE status = 'cancelled'
        AND (cancelled_at AT TIME ZONE $1)::date = $2::date
      ORDER BY cancelled_at DESC`,
    [ALGIERS_TIME_ZONE, date],
    async () => {
      const { data, error } = await supabaseAdmin
        .from('payment_transactions')
        .select(
          'id, transaction_ref, created_at, created_by, payment_type_id, mode, status, country_id, total_amount, currency, participant_count, cancelled_at, cancelled_by, cancellation_reason',
        )
        .eq('status', 'cancelled')
        .gte('cancelled_at', bounds.gte)
        .lte('cancelled_at', bounds.lte)
        .order('cancelled_at', { ascending: false });
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les annulations du jour.');
      return (data ?? []).map((row) => ({ ...row, id: String(row.id) })) as TransactionRow[];
    },
  );
}

async function loadAllocationsByTransactionIds(ids: string[]): Promise<NormalizedAllocation[]> {
  if (ids.length === 0) return [];
  const rows = await rowsWithFallback<AllocationRow>(
    `SELECT pa.transaction_id::text AS transaction_id, pa.member_id::text AS member_id,
            pa.amount::text AS amount
       FROM public.payment_allocations pa
      WHERE pa.transaction_id = ANY($1::uuid[])`,
    [ids],
    async () => {
      const chunks: string[][] = [];
      for (let index = 0; index < ids.length; index += 200) chunks.push(ids.slice(index, index + 200));
      const batches = await Promise.all(
        chunks.map(async (chunk) => {
          const { data, error } = await supabaseAdmin
            .from('payment_allocations')
            .select('transaction_id, member_id, amount')
            .in('transaction_id', chunk);
          if (error) {
            throw new AppError(500, 'database_error', 'Impossible de charger les allocations.');
          }
          return (data ?? []) as AllocationRow[];
        }),
      );
      return batches.flat();
    },
  );
  return rows.map((row) => ({
    ...row,
    transaction_id: String(row.transaction_id),
    member_id: String(row.member_id),
    amount: numeric(row.amount),
  }));
}

async function loadAggregates(
  from: string | null,
  to: string | null,
  transactions: NormalizedTransaction[],
  allocations: NormalizedAllocation[],
): Promise<AggregateRow> {
  const rows = await rowsWithFallback<AggregateRow>(
    `SELECT
       (SELECT COALESCE(SUM(pa.amount), 0)::text
          FROM public.payment_allocations pa
          JOIN public.payment_transactions tx ON tx.id = pa.transaction_id
         WHERE tx.status = 'validated'
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date >= $2::date)
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date <= $3::date)) AS total_received,
       (SELECT COUNT(*)::text FROM public.payment_transactions tx
         WHERE tx.status = 'validated'
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date >= $2::date)
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date <= $3::date)) AS transactions_validated,
       (SELECT COALESCE(SUM(tx.total_amount), 0)::text FROM public.payment_transactions tx
         WHERE tx.status = 'cancelled'
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date >= $2::date)
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date <= $3::date)) AS total_cancelled,
       (SELECT COUNT(*)::text FROM public.payment_transactions tx
         WHERE tx.status = 'cancelled'
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date >= $2::date)
           AND ($1::text IS NULL OR (tx.created_at AT TIME ZONE $1)::date <= $3::date)) AS transactions_cancelled`,
    [ALGIERS_TIME_ZONE, from, to],
    async () => {
      const validated = transactions.filter((tx) => tx.status === 'validated');
      const cancelled = transactions.filter((tx) => tx.status === 'cancelled');
      const received = allocations.reduce((sum, row) => sum + numeric(row.amount), 0);
      return [
        {
          total_received: received,
          transactions_validated: validated.length,
          total_cancelled: cancelled.reduce((sum, tx) => sum + numeric(tx.total_amount), 0),
          transactions_cancelled: cancelled.length,
        },
      ];
    },
  );
  return rows[0] ?? {
    total_received: 0,
    transactions_validated: 0,
    total_cancelled: 0,
    transactions_cancelled: 0,
  };
}

async function loadReceipts(): Promise<ReceiptRow[]> {
  const rows = await rowsWithFallback<ReceiptRow>(
    `SELECT id::text AS id, status::text AS status, issued_at, cancelled_at
       FROM public.receipts`,
    [],
    async () => {
      const { data, error } = await supabaseAdmin
        .from('receipts')
        .select('id, status, issued_at, cancelled_at');
      if (error) throw new AppError(500, 'database_error', 'Impossible de charger les reçus.');
      return (data ?? []).map((row) => ({ ...row, id: String(row.id) })) as ReceiptRow[];
    },
  );
  return rows.map((row) => ({ ...row, status: String(row.status), id: String(row.id) }));
}

function memberGlobalStatuses(
  members: Array<MemberRow & RateSubject>,
  matrix: Awaited<ReturnType<typeof computeStatusMatrix>>,
): {
  paid: number;
  partial: number;
  none: number;
  expectedByCode: Map<PaymentTypeCode, number>;
  surplusIds: string[];
  paidByCountry: Map<number, number>;
} {
  let paid = 0;
  let partial = 0;
  let none = 0;
  const expectedByCode = new Map<PaymentTypeCode, number>();
  const surplusIds: string[] = [];
  const paidByCountry = new Map<number, number>();

  for (const member of members) {
    const statuses: MemberPaymentStatus[] = [...(matrix.get(member.id)?.values() ?? [])];
    const applicable = statuses.filter((status) => status.status !== 'not_applicable');
    if (applicable.length === 0) continue;

    const totals = computePaymentTotals(statuses);
    const global = computeGlobalStatus(statuses);
    if (global === 'paid') paid += 1;
    else if (global === 'partial') partial += 1;
    else none += 1; // 'none' et 'not_applicable_all' sont comptés comme impayés.

    if (global === 'paid' && member.country_id !== null) {
      paidByCountry.set(member.country_id, (paidByCountry.get(member.country_id) ?? 0) + 1);
    }
    if (totals.total_paid > totals.total_expected) surplusIds.push(member.id);
    for (const status of applicable) {
      expectedByCode.set(
        status.payment_type,
        (expectedByCode.get(status.payment_type) ?? 0) + status.amount_expected,
      );
    }
  }
  return { paid, partial, none, expectedByCode, surplusIds, paidByCountry };
}

async function buildDashboard(
  resolved: ResolvedAccountingPeriod,
  members: Array<MemberRow & RateSubject>,
  types: Array<{ id: number; code: PaymentTypeCode; label: string }>,
  countries: Array<{ id: number; name: string; iso2: string | null }>,
  profiles: Map<string, string | null>,
): Promise<AccountingDashboard> {
  const codes = types.map((type) => type.code);
  const [periodTx, receipts, statusMatrix] = await Promise.all([
    loadCreatedTransactions(resolved.sqlFrom, resolved.sqlTo),
    loadReceipts(),
    computeStatusMatrix(
      members.map((member) => ({ id: member.id, country_id: member.country_id, role: member.role })),
      codes,
    ),
  ]);

  const validatedTx = periodTx.filter((tx) => tx.status === 'validated');
  const cancelledTx = periodTx.filter((tx) => tx.status === 'cancelled');
  const txById = new Map(periodTx.map((tx) => [tx.id, tx]));
  const typeById = new Map(types.map((type) => [type.id, type]));
  const countryById = new Map(countries.map((country) => [country.id, country]));

  const allocations = await loadAllocationsByTransactionIds(validatedTx.map((tx) => tx.id));
  const aggregates = await loadAggregates(resolved.sqlFrom, resolved.sqlTo, periodTx, allocations);

  const today = algiersDate();
  const todayTx = await loadCreatedTransactions(today, today);
  const todayCancelled = await loadCancelledToday(today);
  const todayValidated = todayTx.filter((tx) => tx.status === 'validated');
  const todayAllocations = await loadAllocationsByTransactionIds(todayValidated.map((tx) => tx.id));
  const receiptsIssued = receipts.filter(
    (receipt) => receipt.status === 'issued' && dayOf(receipt.issued_at) >= resolved.from && dayOf(receipt.issued_at) <= resolved.to,
  );
  const receiptsCancelled = receipts.filter(
    (receipt) =>
      receipt.status === 'cancelled' &&
      receipt.cancelled_at !== null &&
      dayOf(receipt.cancelled_at) >= resolved.from &&
      dayOf(receipt.cancelled_at) <= resolved.to,
  );
  const receiptCancelledToday = receipts.filter(
    (receipt) => receipt.status === 'cancelled' && receipt.cancelled_at !== null && dayOf(receipt.cancelled_at) === today,
  );
  const lastTodayTx = todayValidated.reduce<string | null>(
    (latest, tx) => (!latest || tx.created_at > latest ? tx.created_at : latest),
    null,
  );

  const memberStats = memberGlobalStatuses(members, statusMatrix);

  const receivedByCode = new Map<PaymentTypeCode, number>();
  const receivedByCountry = new Map<number, number>();
  for (const allocation of allocations) {
    const tx = txById.get(allocation.transaction_id);
    if (!tx) continue;
    const type = typeById.get(tx.payment_type_id);
    if (type) {
      receivedByCode.set(type.code, (receivedByCode.get(type.code) ?? 0) + numeric(allocation.amount));
    }
    if (tx.country_id !== null) {
      receivedByCountry.set(tx.country_id, (receivedByCountry.get(tx.country_id) ?? 0) + numeric(allocation.amount));
    }
  }

  const transactionsByCode = new Map<PaymentTypeCode, number>();
  for (const tx of validatedTx) {
    const type = typeById.get(tx.payment_type_id);
    if (type) transactionsByCode.set(type.code, (transactionsByCode.get(type.code) ?? 0) + 1);
  }

  const byPaymentType: AccountingPaymentTypeBreakdown[] = types.map((type) => {
    const received = roundMoney(receivedByCode.get(type.code) ?? 0);
    const expected = roundMoney(memberStats.expectedByCode.get(type.code) ?? 0);
    return {
      code: type.code,
      label: type.label,
      received,
      expected,
      remaining: roundMoney(Math.max(0, expected - received)),
      transactions_count: transactionsByCode.get(type.code) ?? 0,
    };
  });

  const membersByCountry = new Map<number, number>();
  for (const member of members) {
    if (member.country_id === null) continue;
    membersByCountry.set(member.country_id, (membersByCountry.get(member.country_id) ?? 0) + 1);
  }
  const byCountry: AccountingCountryBreakdown[] = countries.map((country) => ({
    country_id: country.id,
    country_name: country.name,
    iso2: country.iso2,
    received: roundMoney(receivedByCountry.get(country.id) ?? 0),
    members_count: membersByCountry.get(country.id) ?? 0,
    paid_count: memberStats.paidByCountry.get(country.id) ?? 0,
  }));

  const labelOf = (tx: NormalizedTransaction): string => typeById.get(tx.payment_type_id)?.label ?? '';
  const countryOf = (tx: NormalizedTransaction): string | null =>
    tx.country_id === null ? null : countryById.get(tx.country_id)?.name ?? null;
  const userOf = (userId: string | null): string | null => (userId ? profiles.get(userId) ?? null : null);

  const recentTransactions: AccountingRecentTransaction[] = [...periodTx]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 10)
    .map((tx) => ({
      id: tx.id,
      transaction_ref: tx.transaction_ref,
      created_at: tx.created_at,
      created_by_name: userOf(tx.created_by),
      payment_type_label: labelOf(tx),
      mode: tx.mode === 'collective' ? 'collective' : 'individual',
      total_amount: roundMoney(tx.total_amount),
      currency: 'DZD',
      status: tx.status === 'cancelled' ? 'cancelled' : 'validated',
      participant_count: tx.participant_count,
      country_name: countryOf(tx),
    }));

  const recentCancellations: AccountingRecentCancellation[] = [...cancelledTx]
    .sort((a, b) => (b.cancelled_at ?? '').localeCompare(a.cancelled_at ?? ''))
    .slice(0, 5)
    .map((tx) => ({
      id: tx.id,
      transaction_ref: tx.transaction_ref,
      cancelled_at: tx.cancelled_at ?? tx.created_at,
      cancelled_by_name: userOf(tx.cancelled_by),
      payment_type_label: labelOf(tx),
      amount: roundMoney(tx.total_amount),
      reason: tx.cancellation_reason,
    }));

  const alerts: AccountingAlert[] = [];
  if (todayCancelled.length > 3) {
    alerts.push({
      type: 'many_cancellations_today',
      severity: 'warning',
      message: `${todayCancelled.length} annulations aujourd’hui.`,
      related_ids: todayCancelled.map((tx) => tx.id),
    });
  }
  if (receiptCancelledToday.length >= 1) {
    alerts.push({
      type: 'receipt_cancelled_today',
      severity: 'info',
      message: `${receiptCancelledToday.length} reçu(s) annulé(s) aujourd’hui.`,
      related_ids: receiptCancelledToday.map((receipt) => receipt.id),
    });
  }
  const large = todayValidated.filter(
    (tx) => tx.total_amount > env.ACCOUNTING_LARGE_TRANSACTION_THRESHOLD,
  );
  if (large.length > 0) {
    alerts.push({
      type: 'large_transaction',
      severity: 'info',
      message: `${large.length} transaction(s) supérieure(s) à ${env.ACCOUNTING_LARGE_TRANSACTION_THRESHOLD.toLocaleString('fr-FR')} DZD aujourd’hui.`,
      related_ids: large.map((tx) => tx.id),
    });
  }
  if (memberStats.surplusIds.length > 0) {
    alerts.push({
      type: 'surplus_payment',
      severity: 'warning',
      message: `${memberStats.surplusIds.length} membre(s) en surpaiement.`,
      related_ids: memberStats.surplusIds,
    });
  }

  return {
    period: { from: resolved.from, to: resolved.to, label: resolved.label },
    kpis: {
      total_received: roundMoney(numeric(aggregates.total_received)),
      total_cancelled: roundMoney(numeric(aggregates.total_cancelled)),
      transactions_validated: numeric(aggregates.transactions_validated),
      transactions_cancelled: numeric(aggregates.transactions_cancelled),
      receipts_issued: receiptsIssued.length,
      receipts_cancelled: receiptsCancelled.length,
      members_paid: memberStats.paid,
      members_partial: memberStats.partial,
      members_unpaid: memberStats.none,
      currency: 'DZD',
    },
    today: {
      date: today,
      total_received: roundMoney(todayAllocations.reduce((sum, row) => sum + numeric(row.amount), 0)),
      transactions_count: todayValidated.length,
      receipts_count: receipts.filter(
        (receipt) => receipt.status === 'issued' && dayOf(receipt.issued_at) === today,
      ).length,
      last_transaction_at: lastTodayTx ? algiersTime(new Date(lastTodayTx)) : null,
    },
    by_payment_type: byPaymentType,
    by_country: byCountry,
    recent_transactions: recentTransactions,
    recent_cancellations: recentCancellations,
    alerts,
  };
}

export async function getAccountingDashboard(
  query: AccountingDashboardQuery,
): Promise<AccountingDashboard> {
  const resolved = resolveAccountingPeriod(query);
  return withAccountingCache(`${resolved.key}:${resolved.from}:${resolved.to}`, async () => {
    const [types, countries, members, profiles] = await Promise.all([
      loadPaymentTypes(),
      loadCountries(),
      loadMembers(),
      loadProfiles(),
    ]);
    return buildDashboard(resolved, members, types, countries, profiles);
  });
}
