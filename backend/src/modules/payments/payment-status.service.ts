import type { PaymentTypeCode } from '../../domain/roles';
import { db } from '../../services/db';
import { notFound } from '../../types/errors';
import { algiersDate } from '../../utils/time';

/**
 * Point d'entrée UNIQUE de tout calcul de statut de paiement.
 *
 * Aucune autre couche (publique, paiements, rapports, phase 7) ne doit
 * résoudre un tarif ou comparer `amount_paid`/`amount_expected` elle-même.
 * Toutes les lectures sont hors transaction : ce module n'appelle jamais
 * `withTransaction`.
 */

export type PaymentStatusValue = 'none' | 'partial' | 'paid' | 'not_applicable';
export type GlobalPaymentStatus = 'none' | 'partial' | 'paid' | 'not_applicable_all';

export interface RateSubject {
  id: string;
  country_id: number | null;
  role: string;
}

export interface ExpectedAmount {
  amount: number;
  rate_id: number | null;
}

export interface MemberPaymentStatus {
  payment_type: PaymentTypeCode;
  amount_paid: number;
  amount_expected: number;
  status: PaymentStatusValue;
  currency: 'DZD';
}

interface RateRow {
  id: string;
  code: string;
  country_id: string | null;
  member_role: string | null;
  amount: string;
  valid_from: string;
}

interface PaidRow {
  member_uuid: string;
  payment_type: string;
  amount_paid: string;
}

interface MemberRow {
  id: string;
  country_id: string | null;
  role: string;
}

const numeric = (value: string | number | null | undefined): number => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

/** Règle de calcul partagée : une seule implémentation pour tout le backend. */
function statusFromAmounts(expected: number, paid: number): PaymentStatusValue {
  if (expected === 0 && paid === 0) return 'not_applicable';
  if (expected > 0 && paid >= expected) return 'paid';
  if (paid > 0) return 'partial';
  return 'none';
}

/**
 * Statut d'un couple membre/type, exposé aux modules agrégés (rapports) pour
 * éviter toute réimplémentation de la règle `paid`/`partial`/`none`.
 */
export function computeTypeStatus(expected: number, paid: number): PaymentStatusValue {
  return statusFromAmounts(expected, paid);
}

/**
 * Priorité de résolution (4 niveaux) :
 * 1. (pays, rôle)  2. (pays, rôle NULL)  3. (pays NULL, rôle)  4. défaut.
 * Un tarif `country_id=NULL` ne peut pas satisfaire un membre ayant un pays
 * au niveau 1 ou 2, et inversement.
 */
function ratePriority(rate: RateRow, subject: RateSubject): number | null {
  const sameCountry =
    rate.country_id !== null &&
    subject.country_id !== null &&
    numeric(rate.country_id) === subject.country_id;

  if (sameCountry && rate.member_role !== null && rate.member_role === subject.role) return 1;
  if (sameCountry && rate.member_role === null) return 2;
  if (rate.country_id === null && rate.member_role !== null && rate.member_role === subject.role) {
    return 3;
  }
  if (rate.country_id === null && rate.member_role === null) return 4;
  return null;
}

/**
 * Résout les tarifs attendus pour N membres × M types en UNE requête.
 * Le résultat est indexé par memberId puis par code de type.
 * Exporté pour que les rapports réutilisent EXACTEMENT la même résolution
 * de tarif, sans N+1 ni réimplémentation des règles de priorité.
 */
export async function resolveExpectedAmountMatrix(
  subjects: RateSubject[],
  codes: string[],
  atDate: Date,
): Promise<Map<string, Map<string, ExpectedAmount>>> {
  const result = new Map<string, Map<string, ExpectedAmount>>();
  for (const subject of subjects) result.set(subject.id, new Map());
  if (subjects.length === 0 || codes.length === 0) return result;

  const codeList = [...new Set(codes)];
  const countryIds = [
    ...new Set(subjects.map((subject) => subject.country_id).filter((id): id is number => id !== null)),
  ];
  const date = algiersDate(atDate);

  const { rows } = await db.query<RateRow>(
    `SELECT r.id, pt.code, r.country_id, r.member_role::text AS member_role,
            r.amount, r.valid_from
       FROM public.payment_rates r
       JOIN public.payment_types pt ON pt.id = r.payment_type_id
      WHERE pt.code = ANY($1::text[])
        AND pt.active = true
        AND r.active = true
        AND $2::date >= r.valid_from
        AND (r.valid_to IS NULL OR $2::date <= r.valid_to)
        AND (r.country_id IS NULL OR r.country_id = ANY($3::bigint[]))
      ORDER BY r.valid_from DESC, r.id DESC`,
    [codeList, date, countryIds],
  );

  const ratesByCode = new Map<string, RateRow[]>();
  for (const row of rows) {
    const list = ratesByCode.get(row.code) ?? [];
    list.push(row);
    ratesByCode.set(row.code, list);
  }

  for (const subject of subjects) {
    const byCode = result.get(subject.id)!;
    for (const code of codeList) {
      let best: RateRow | null = null;
      let bestPriority = Number.POSITIVE_INFINITY;
      for (const rate of ratesByCode.get(code) ?? []) {
        const priority = ratePriority(rate, subject);
        if (priority !== null && priority < bestPriority) {
          best = rate;
          bestPriority = priority;
        }
      }
      byCode.set(code, {
        amount: best ? numeric(best.amount) : 0,
        rate_id: best ? Number(best.id) : null,
      });
    }
  }
  return result;
}

async function loadPaidAmounts(
  memberIds: string[],
  codes: string[],
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>();
  for (const id of memberIds) result.set(id, new Map());
  if (memberIds.length === 0 || codes.length === 0) return result;

  const { rows } = await db.query<PaidRow>(
    `SELECT member_uuid, payment_type, amount_paid
       FROM public.member_payment_totals
      WHERE member_uuid = ANY($1::uuid[])
        AND payment_type = ANY($2::text[])`,
    [memberIds, [...new Set(codes)]],
  );

  for (const row of rows) {
    const byCode = result.get(row.member_uuid);
    if (!byCode) continue;
    byCode.set(row.payment_type, numeric(row.amount_paid));
  }
  return result;
}

async function loadSubjects(memberIds: string[]): Promise<RateSubject[]> {
  if (memberIds.length === 0) return [];
  const { rows } = await db.query<MemberRow>(
    `SELECT id, country_id, role::text AS role
       FROM public.members
      WHERE id = ANY($1::uuid[])`,
    [memberIds],
  );
  return rows.map((row) => ({
    id: row.id,
    country_id: row.country_id === null ? null : numeric(row.country_id),
    role: row.role,
  }));
}

/** Résolution d'un tarif attendu pour un membre et un type, à une date donnée. */
export async function resolveExpectedAmount(
  member: Pick<RateSubject, 'country_id' | 'role'>,
  paymentTypeCode: string,
  atDate: Date = new Date(),
): Promise<ExpectedAmount> {
  const subject: RateSubject = { id: 'single', ...member };
  const matrix = await resolveExpectedAmountMatrix([subject], [paymentTypeCode], atDate);
  return matrix.get('single')?.get(paymentTypeCode) ?? { amount: 0, rate_id: null };
}

/**
 * Matrice complète memberId → code → statut, calculée en 3 requêtes maximum,
 * indépendamment du nombre de membres (pas de N+1).
 */
export async function computeStatusMatrix(
  subjects: RateSubject[],
  codes: string[],
  atDate: Date = new Date(),
): Promise<Map<string, Map<string, MemberPaymentStatus>>> {
  const result = new Map<string, Map<string, MemberPaymentStatus>>();
  for (const subject of subjects) result.set(subject.id, new Map());
  if (subjects.length === 0 || codes.length === 0) return result;

  const [expectedMatrix, paidMatrix] = await Promise.all([
    resolveExpectedAmountMatrix(subjects, codes, atDate),
    loadPaidAmounts(
      subjects.map((subject) => subject.id),
      codes,
    ),
  ]);

  for (const subject of subjects) {
    const byCode = result.get(subject.id)!;
    for (const code of codes) {
      const expected = expectedMatrix.get(subject.id)?.get(code) ?? { amount: 0, rate_id: null };
      const paid = paidMatrix.get(subject.id)?.get(code) ?? 0;
      byCode.set(code, {
        payment_type: code as PaymentTypeCode,
        amount_paid: paid,
        amount_expected: expected.amount,
        status: statusFromAmounts(expected.amount, paid),
        currency: 'DZD',
      });
    }
  }
  return result;
}

export async function computeMemberStatus(
  memberId: string,
  paymentTypeCode: string,
  atDate: Date = new Date(),
): Promise<MemberPaymentStatus> {
  const subjects = await loadSubjects([memberId]);
  if (subjects.length === 0) throw notFound('member_not_found', 'Membre introuvable.');
  const matrix = await computeStatusMatrix(subjects, [paymentTypeCode], atDate);
  return (
    matrix.get(memberId)?.get(paymentTypeCode) ?? {
      payment_type: paymentTypeCode as PaymentTypeCode,
      amount_paid: 0,
      amount_expected: 0,
      status: 'not_applicable',
      currency: 'DZD',
    }
  );
}

/** Version batch pour un type et N membres (évite le N+1 de la page statut). */
export async function computeMembersStatus(
  memberIds: string[],
  paymentTypeCode: string,
  atDate: Date = new Date(),
): Promise<Map<string, MemberPaymentStatus>> {
  const subjects = await loadSubjects(memberIds);
  const matrix = await computeStatusMatrix(subjects, [paymentTypeCode], atDate);
  const result = new Map<string, MemberPaymentStatus>();
  for (const id of memberIds) {
    const status = matrix.get(id)?.get(paymentTypeCode);
    if (status) result.set(id, status);
  }
  return result;
}

/** Variante « 1 membre × N types », utilisée par la fiche publique et l'historique. */
export async function computeMemberStatuses(
  memberId: string,
  paymentTypeCodes: string[],
  atDate: Date = new Date(),
): Promise<Map<string, MemberPaymentStatus>> {
  const subjects = await loadSubjects([memberId]);
  if (subjects.length === 0) throw notFound('member_not_found', 'Membre introuvable.');
  const matrix = await computeStatusMatrix(subjects, paymentTypeCodes, atDate);
  return matrix.get(memberId) ?? new Map();
}

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Totaux dérivés des statuts par type (jamais recalculés côté frontend ni
 * réimplémentés dans un autre service). Seuls les types applicables comptent.
 */
export function computePaymentTotals(statuses: MemberPaymentStatus[]): {
  total_paid: number;
  total_expected: number;
} {
  const applicable = statuses.filter((status) => status.status !== 'not_applicable');
  return {
    total_paid: roundMoney(applicable.reduce((sum, status) => sum + status.amount_paid, 0)),
    total_expected: roundMoney(applicable.reduce((sum, status) => sum + status.amount_expected, 0)),
  };
}

/** Agrégat dérivé des montants, sans réimplémenter le statut par type. */
export function computeGlobalStatus(statuses: MemberPaymentStatus[]): GlobalPaymentStatus {
  const { total_paid, total_expected } = computePaymentTotals(statuses);
  const everyTypeFree = statuses.every((status) => status.amount_expected === 0);
  if (everyTypeFree) return 'not_applicable_all';
  if (total_paid === 0 && total_expected > 0) return 'none';
  if (total_paid > 0 && total_paid < total_expected) return 'partial';
  if (total_expected > 0 && total_paid >= total_expected) return 'paid';
  // total_expected = 0 avec un montant payé : aucun tarif applicable (ex. don).
  return 'not_applicable_all';
}
