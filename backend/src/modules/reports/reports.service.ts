import type { MemberRole, PaymentTypeCode } from '../../domain/roles';
import { db } from '../../services/db';
import { badRequest } from '../../types/errors';
import { ALGIERS_TIME_ZONE } from '../../utils/time';
import {
  computeGlobalStatus,
  computeTypeStatus,
  resolveExpectedAmountMatrix,
  type MemberPaymentStatus,
  type RateSubject,
} from '../payments/payment-status.service';
import { listPaymentTypes } from '../payments/payments.service';
import type { FinancialReportQuery } from './reports.schemas';

/**
 * Rapport financier agrégé — LECTURE SEULE.
 *
 * Les montants attendus sont résolus par `resolveExpectedAmountMatrix` (même
 * source que `resolveExpectedAmount`) et les montants reçus proviennent
 * exclusivement des allocations rattachées à des transactions `validated`.
 * Aucun statut précalculé n'est lu : les statuts sont dérivés des montants via
 * `computeTypeStatus` / `computeGlobalStatus`.
 */

export interface ReportFilters {
  payment_type_codes: string[];
  country_ids: number[];
  member_role?: MemberRole;
  from_date?: string;
  to_date?: string;
  include_zero: boolean;
  include_details: boolean;
  /** Libellés utiles aux exports (les lignes à zéro peuvent être masquées). */
  payment_type_labels: Record<string, string>;
  country_names: Record<number, string>;
}

export interface TypeBreakdown {
  payment_type_code: string;
  payment_type_label: string;
  expected: number;
  received: number;
  remaining: number;
  members_count: number;
  members_paid: number;
  members_partial: number;
  members_none: number;
}

export interface CountryBreakdown {
  country_id: number;
  country_name: string;
  country_iso2: string;
  by_type: TypeBreakdown[];
  total_expected: number;
  total_received: number;
  total_remaining: number;
  participants_count: number;
}

export interface ReportSummary {
  participants_count: number;
  payments_done: number;
  payments_partial: number;
  payments_none: number;
  total_expected: number;
  total_received: number;
  total_remaining: number;
  currency: 'DZD';
}

export interface ReportDetail {
  member_id: string;
  member_code: string;
  member_name: string;
  country_id: number;
  country_name: string;
  country_iso2: string;
  member_role: MemberRole;
  payment_type_code: string;
  payment_type_label: string;
  status: 'paid' | 'partial' | 'none';
  expected: number;
  received: number;
  remaining: number;
}

export interface FinancialReport {
  filters: ReportFilters;
  summary: ReportSummary;
  by_country: CountryBreakdown[];
  by_type: TypeBreakdown[];
  details?: ReportDetail[];
}

interface CountryRow {
  id: string | number;
  name: string;
  iso2: string;
}

interface MemberRow {
  id: string;
  member_code: string;
  first_name: string;
  last_name: string;
  country_id: string | number;
  role: MemberRole;
}

interface AllocationRow {
  member_id: string;
  payment_type_code: string;
  amount: string;
}

interface Bucket {
  expected: number;
  received: number;
  remaining: number;
  members_count: number;
  members_paid: number;
  members_partial: number;
  members_none: number;
}

const numeric = (value: string | number | null | undefined): number => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

/** Arrondi unique, appliqué uniquement à la sortie (jamais intermédiairement). */
const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const newBucket = (): Bucket => ({
  expected: 0,
  received: 0,
  remaining: 0,
  members_count: 0,
  members_paid: 0,
  members_partial: 0,
  members_none: 0,
});

function addToBucket(
  bucket: Bucket,
  expected: number,
  received: number,
  remaining: number,
  status: 'paid' | 'partial' | 'none',
): void {
  bucket.expected += expected;
  bucket.received += received;
  bucket.remaining += remaining;
  bucket.members_count += 1;
  if (status === 'paid') bucket.members_paid += 1;
  else if (status === 'partial') bucket.members_partial += 1;
  else bucket.members_none += 1;
}

async function loadCountries(): Promise<Array<{ id: number; name: string; iso2: string }>> {
  const { rows } = await db.query<CountryRow>(
    `SELECT id, name, trim(iso2) AS iso2
       FROM public.countries
      ORDER BY name`,
  );
  return rows.map((row) => ({
    id: numeric(row.id),
    name: row.name,
    iso2: row.iso2,
  }));
}

async function loadMembers(
  countryIds: number[],
  memberRole?: MemberRole,
): Promise<Array<MemberRow & RateSubject>> {
  const { rows } = await db.query<MemberRow>(
    `SELECT id::text AS id,
            member_id AS member_code,
            first_name,
            last_name,
            country_id,
            role::text AS role
       FROM public.members
      WHERE country_id = ANY($1::bigint[])
        AND ($2::text IS NULL OR role::text = $2::text)
      ORDER BY country_id, last_name, first_name`,
    [countryIds, memberRole ?? null],
  );
  return rows.map((row) => ({
    ...row,
    country_id: numeric(row.country_id),
  }));
}

async function loadPaidAmounts(
  memberIds: string[],
  typeIds: number[],
  fromDate?: string,
  toDate?: string,
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  for (const id of memberIds) result.set(id, new Map());
  if (memberIds.length === 0 || typeIds.length === 0) return result;

  // Une seule requête : allocations ↔ transactions validées, filtrées par type,
  // membre et période (dates comparées dans le fuseau officiel de l'événement).
  // Les transactions 'cancelled' ne peuvent jamais satisfaire ce filtre.
  const { rows } = await db.query<AllocationRow>(
    `SELECT pa.member_id::text AS member_id,
            pt.code AS payment_type_code,
            pa.amount::text AS amount
       FROM public.payment_allocations pa
       JOIN public.payment_transactions tx ON tx.id = pa.transaction_id
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
      WHERE tx.status = 'validated'
        AND tx.payment_type_id = ANY($1::bigint[])
        AND pa.member_id = ANY($2::uuid[])
        AND ($3::date IS NULL OR (tx.created_at AT TIME ZONE $4)::date >= $3::date)
        AND ($5::date IS NULL OR (tx.created_at AT TIME ZONE $4)::date <= $5::date)`,
    [typeIds, memberIds, fromDate ?? null, ALGIERS_TIME_ZONE, toDate ?? null],
  );

  for (const row of rows) {
    const byCode = result.get(row.member_id);
    if (!byCode) continue;
    byCode.set(row.payment_type_code, (byCode.get(row.payment_type_code) ?? 0) + numeric(row.amount));
  }
  return result;
}

function toTypeBreakdown(
  code: string,
  label: string,
  bucket: Bucket,
): TypeBreakdown {
  return {
    payment_type_code: code,
    payment_type_label: label,
    expected: roundMoney(bucket.expected),
    received: roundMoney(bucket.received),
    remaining: roundMoney(bucket.remaining),
    members_count: bucket.members_count,
    members_paid: bucket.members_paid,
    members_partial: bucket.members_partial,
    members_none: bucket.members_none,
  };
}

export async function buildFinancialReport(query: FinancialReportQuery): Promise<FinancialReport> {
  const [types, allCountries] = await Promise.all([listPaymentTypes(), loadCountries()]);
  const typeByCode = new Map(types.map((type) => [type.code, type]));
  const countryById = new Map(allCountries.map((country) => [country.id, country]));

  const codes = [...new Set(query.payment_type_codes ?? types.map((type) => type.code))];
  const unknownTypes = codes.filter((code) => !typeByCode.has(code));
  if (unknownTypes.length > 0) {
    throw badRequest('invalid_payment_type', `Type de paiement inconnu : ${unknownTypes.join(', ')}.`);
  }

  const countryIds = [...new Set(query.country_ids ?? allCountries.map((country) => country.id))];
  const unknownCountries = countryIds.filter((id) => !countryById.has(id));
  if (unknownCountries.length > 0) {
    throw badRequest('invalid_country', `Pays inconnu : ${unknownCountries.join(', ')}.`);
  }
  const selectedCountries = allCountries.filter((country) => countryIds.includes(country.id));
  const selectedTypeIds = codes.map((code) => typeByCode.get(code)!.id);

  // Un seul lot de membres, une résolution de tarifs groupée, une seule
  // requête d'allocations : pas de N+1, même à 1000 membres × 5 types.
  const members = await loadMembers(countryIds, query.member_role);
  const atDate = query.to_date ? new Date(`${query.to_date}T12:00:00.000Z`) : new Date();
  const [expectedMatrix, paidMatrix] = await Promise.all([
    resolveExpectedAmountMatrix(members, codes, atDate),
    loadPaidAmounts(
      members.map((member) => member.id),
      selectedTypeIds,
      query.from_date,
      query.to_date,
    ),
  ]);

  const globalBuckets = new Map<string, Bucket>(codes.map((code) => [code, newBucket()]));
  const countryBuckets = new Map<number, Map<string, Bucket>>();
  const countryParticipants = new Map<number, Set<string>>();
  for (const country of selectedCountries) {
    countryBuckets.set(
      country.id,
      new Map(codes.map((code) => [code, newBucket()])),
    );
    countryParticipants.set(country.id, new Set());
  }

  const globalStatuses = new Map<string, MemberPaymentStatus[]>();
  const details: ReportDetail[] = [];
  let paymentsDone = 0;
  let paymentsPartial = 0;
  let paymentsNone = 0;

  for (const member of members) {
    const memberStatuses: MemberPaymentStatus[] = [];
    const countryName = countryById.get(member.country_id)?.name ?? '';
    const countryIso2 = countryById.get(member.country_id)?.iso2 ?? '';

    for (const code of codes) {
      const expected = expectedMatrix.get(member.id)?.get(code)?.amount ?? 0;
      const received = paidMatrix.get(member.id)?.get(code) ?? 0;
      // Un couple membre × type sans tarif et sans paiement est non concerné.
      if (expected === 0 && received === 0) continue;

      const status = computeTypeStatus(expected, received);
      if (status === 'not_applicable') continue;
      const remaining = Math.max(0, expected - received);

      addToBucket(globalBuckets.get(code)!, expected, received, remaining, status);
      addToBucket(countryBuckets.get(member.country_id)!.get(code)!, expected, received, remaining, status);
      countryParticipants.get(member.country_id)!.add(member.id);
      memberStatuses.push({
        payment_type: code as PaymentTypeCode,
        amount_paid: received,
        amount_expected: expected,
        status,
        currency: 'DZD',
      });

      details.push({
        member_id: member.id,
        member_code: member.member_code,
        member_name: `${member.first_name} ${member.last_name}`,
        country_id: member.country_id,
        country_name: countryName,
        country_iso2: countryIso2,
        member_role: member.role,
        payment_type_code: code,
        payment_type_label: typeByCode.get(code)!.label,
        status,
        expected: roundMoney(expected),
        received: roundMoney(received),
        remaining: roundMoney(remaining),
      });
    }

    if (memberStatuses.length === 0) continue;
    globalStatuses.set(member.id, memberStatuses);
    const globalStatus = computeGlobalStatus(memberStatuses);
    if (globalStatus === 'paid') paymentsDone += 1;
    else if (globalStatus === 'partial') paymentsPartial += 1;
    else paymentsNone += 1; // 'none' ET 'not_applicable_all' (pair donnée sans tarif)
  }

  const rawExpected = codes.reduce((sum, code) => sum + globalBuckets.get(code)!.expected, 0);
  const rawReceived = codes.reduce((sum, code) => sum + globalBuckets.get(code)!.received, 0);

  const byType: TypeBreakdown[] = [];
  for (const code of codes) {
    const bucket = globalBuckets.get(code)!;
    if (!query.include_zero && bucket.members_count === 0) continue;
    byType.push(toTypeBreakdown(code, typeByCode.get(code)!.label, bucket));
  }

  const byCountry: CountryBreakdown[] = [];
  for (const country of selectedCountries) {
    const participantsCount = countryParticipants.get(country.id)!.size;
    if (!query.include_zero && participantsCount === 0) continue;

    const buckets = countryBuckets.get(country.id)!;
    const visibleTypes = codes
      .filter((code) => query.include_zero || buckets.get(code)!.members_count > 0)
      .map((code) => toTypeBreakdown(code, typeByCode.get(code)!.label, buckets.get(code)!));

    byCountry.push({
      country_id: country.id,
      country_name: country.name,
      country_iso2: country.iso2,
      by_type: visibleTypes,
      total_expected: roundMoney(codes.reduce((sum, code) => sum + buckets.get(code)!.expected, 0)),
      total_received: roundMoney(codes.reduce((sum, code) => sum + buckets.get(code)!.received, 0)),
      // Somme des restes par couple membre × type (jamais négatif), pas un
      // max(0, total_expected - total_received) qui masquerait les trop-perçus.
      total_remaining: roundMoney(codes.reduce((sum, code) => sum + buckets.get(code)!.remaining, 0)),
      participants_count: participantsCount,
    });
  }

  details.sort(
    (a, b) =>
      a.country_name.localeCompare(b.country_name, 'fr') ||
      a.member_name.localeCompare(b.member_name, 'fr') ||
      a.payment_type_code.localeCompare(b.payment_type_code),
  );

  const report: FinancialReport = {
    filters: {
      payment_type_codes: codes,
      country_ids: countryIds,
      member_role: query.member_role,
      from_date: query.from_date,
      to_date: query.to_date,
      include_zero: query.include_zero,
      include_details: query.include_details,
      payment_type_labels: Object.fromEntries(codes.map((code) => [code, typeByCode.get(code)!.label])),
      country_names: Object.fromEntries(countryIds.map((id) => [id, countryById.get(id)!.name])),
    },
    summary: {
      participants_count: globalStatuses.size,
      payments_done: paymentsDone,
      payments_partial: paymentsPartial,
      payments_none: paymentsNone,
      total_expected: roundMoney(rawExpected),
      total_received: roundMoney(rawReceived),
      // Agrégat global : peut être négatif en cas de trop-perçu (règle A.1).
      total_remaining: roundMoney(rawExpected - rawReceived),
      currency: 'DZD',
    },
    by_country: byCountry,
    by_type: byType,
  };

  if (query.include_details) report.details = details;
  return report;
}
