import { PAYMENT_TYPE_CODES, type AppRole, type PaymentTypeCode } from '../../domain/roles';
import { invalidateAccountingCache } from '../accounting/accounting.cache';
import { db, withTransaction } from '../../services/db';
import { badRequest, conflict, forbidden, notFound } from '../../types/errors';
import { ALGIERS_TIME_ZONE, algiersDate } from '../../utils/time';
import {
  computeMemberStatus,
  computeMemberStatuses,
  computeGlobalStatus,
  computePaymentTotals,
  computeStatusMatrix,
  type MemberPaymentStatus,
  type PaymentStatusValue,
} from './payment-status.service';
import type {
  CancelPaymentInput,
  CollectivePaymentInput,
  IndividualPaymentInput,
  MemberHistoryQuery,
  PaymentStatusQuery,
} from './payments.schemas';

/**
 * Écritures financières : TOUTES passent par `withTransaction` (pg).
 * Lectures : requêtes pg simples, jamais dans une transaction.
 * Le total collectif est toujours recalculé ici, jamais reçu du frontend.
 */

interface AuditHint {
  action: string;
  entityTable: string;
  entityId: string;
  details: Record<string, unknown>;
}

interface ServiceResult<T> {
  response: T;
  audit: AuditHint;
  /** Audits supplémentaires (ex. une allocation par participant collectif). */
  audits?: AuditHint[];
}

export interface Actor {
  id: string;
  roles: AppRole[];
}

interface MemberRow {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  country_id: string | null;
  role: string;
  country_name: string | null;
  country_iso2: string | null;
}

interface TypeRow {
  id: string;
  code: string;
  label: string;
  description: string | null;
  active: boolean;
}

interface CountryRow {
  id: string;
  name: string;
  iso2: string;
}

interface TransactionRow {
  id: string;
  transaction_ref: string;
  payment_type_id: string;
  mode: 'individual' | 'collective';
  status: 'validated' | 'cancelled';
  country_id: string | null;
  total_amount: string;
  currency: string;
  participant_count: number | string;
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  created_at: Date | string;
  created_by: string | null;
  cancelled_at: Date | string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  type_code?: string;
  type_label?: string;
  country_name?: string | null;
  country_iso2?: string | null;
  created_by_name?: string | null;
  cancelled_by_name?: string | null;
}

interface AllocationRow {
  id: string;
  member_id: string;
  amount: string;
  member_code?: string;
  first_name?: string;
  last_name?: string;
}

interface ReceiptRow {
  id: string;
  receipt_number: string;
  member_id: string | null;
  status: string;
  issued_at: Date | string;
}

export interface TransactionDTO {
  id: string;
  transaction_ref: string;
  payment_type_code: string;
  payment_type_label: string;
  mode: 'individual' | 'collective';
  status: 'validated' | 'cancelled';
  total_amount: number;
  currency: 'DZD';
  participant_count: number;
  country: { id: number | null; name: string | null; iso2: string | null };
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  created_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancellation_reason: string | null;
  has_issued_receipts?: boolean;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const numeric = (value: string | number | null | undefined): number => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/**
 * Statut attendu après ajout d'une allocation, sans requête supplémentaire.
 * Sert de garde atomique avant COMMIT ; le statut est revérifié après commit.
 */
function statusAfterAllocation(
  previous: MemberPaymentStatus | undefined,
  amount: number,
): PaymentStatusValue {
  const expected = previous?.amount_expected ?? 0;
  const paid = (previous?.amount_paid ?? 0) + amount;
  if (expected === 0 && paid === 0) return 'not_applicable';
  if (expected > 0 && paid >= expected) return 'paid';
  if (paid > 0) return 'partial';
  return 'none';
}

const optionalText = (value: string | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

const isoDate = (value: Date | string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const isAdmin = (actor: Actor): boolean => actor.roles.includes('admin');

function mapTransaction(row: TransactionRow, hasIssuedReceipts?: boolean): TransactionDTO {
  const result: TransactionDTO = {
    id: row.id,
    transaction_ref: row.transaction_ref,
    payment_type_code: row.type_code ?? '',
    payment_type_label: row.type_label ?? '',
    mode: row.mode,
    status: row.status,
    total_amount: roundMoney(numeric(row.total_amount)),
    currency: (row.currency.trim() || 'DZD') as 'DZD',
    participant_count: numeric(row.participant_count),
    country: {
      id: row.country_id === null ? null : numeric(row.country_id),
      name: row.country_name ?? null,
      iso2: row.country_iso2?.trim() ?? null,
    },
    payment_method: row.payment_method ?? null,
    external_reference: row.external_reference ?? null,
    notes: row.notes ?? null,
    created_at: isoDate(row.created_at) ?? new Date().toISOString(),
    created_by: row.created_by ?? null,
    created_by_name: row.created_by_name ?? null,
    cancelled_at: isoDate(row.cancelled_at),
    cancelled_by: row.cancelled_by ?? null,
    cancelled_by_name: row.cancelled_by_name ?? null,
    cancellation_reason: row.cancellation_reason ?? null,
  };
  if (hasIssuedReceipts !== undefined) result.has_issued_receipts = hasIssuedReceipts;
  return result;
}

function mapMember(row: MemberRow) {
  return {
    id: row.id,
    member_code: row.member_id,
    first_name: row.first_name,
    last_name: row.last_name,
    country_id: row.country_id === null ? null : numeric(row.country_id),
    role: row.role,
    country: {
      id: row.country_id === null ? null : numeric(row.country_id),
      name: row.country_name ?? null,
      iso2: row.country_iso2?.trim() ?? null,
    },
  };
}

async function resolveMember(value: string, by?: 'member_id' | 'uuid'): Promise<MemberRow> {
  if (by === 'uuid' && !UUID_PATTERN.test(value)) {
    throw badRequest('invalid_id', 'UUID membre invalide.');
  }
  const column = by === 'member_id' || (!by && !UUID_PATTERN.test(value)) ? 'm.member_id' : 'm.id';
  const { rows } = await db.query<MemberRow>(
    `SELECT m.id, m.member_id, m.first_name, m.last_name, m.country_id, m.role::text AS role,
            c.name AS country_name, c.iso2 AS country_iso2
       FROM public.members m
       LEFT JOIN public.countries c ON c.id = m.country_id
      WHERE ${column} = $1`,
    [value],
  );
  if (rows.length === 0) throw notFound('member_not_found', 'Membre introuvable.');
  return rows[0]!;
}

async function assertActiveType(code: string): Promise<TypeRow> {
  const { rows } = await db.query<TypeRow>(
    `SELECT id, code, label, description, active
       FROM public.payment_types
      WHERE code = $1 AND active = true`,
    [code],
  );
  if (rows.length === 0) {
    throw badRequest('invalid_payment_type', 'Type de paiement inconnu ou inactif.');
  }
  return rows[0]!;
}

async function assertCountry(countryId: number): Promise<CountryRow> {
  const { rows } = await db.query<CountryRow>(
    'SELECT id, name, iso2 FROM public.countries WHERE id = $1',
    [countryId],
  );
  if (rows.length === 0) throw badRequest('country_not_found', 'Pays introuvable.');
  return rows[0]!;
}

export async function listPaymentTypes(): Promise<Array<{
  id: number;
  code: string;
  label: string;
  description: string | null;
  active: boolean;
}>> {
  const { rows } = await db.query<TypeRow>(
    `SELECT id, code, label, description, active
       FROM public.payment_types
      WHERE active = true
      ORDER BY id`,
  );
  return rows.map((row) => ({
    id: Number(row.id),
    code: row.code,
    label: row.label,
    description: row.description ?? null,
    active: row.active === true,
  }));
}

export async function createIndividual(
  input: IndividualPaymentInput,
  actor: Actor,
): Promise<ServiceResult<{
  transaction: TransactionDTO;
  allocation: { id: string; member_id: string; amount: number };
  new_status: PaymentStatusValue;
  member: { member_id: string; member_code: string; first_name: string; last_name: string };
  warning?: string;
}>> {
  if (input.override_already_paid && !isAdmin(actor)) {
    throw forbidden('override_forbidden', 'Le dépassement de paiement est réservé aux administrateurs.');
  }

  const lookup = input.member_id ?? input.member_code!;
  const member = await resolveMember(lookup, input.member_id ? 'uuid' : 'member_id');
  const type = await assertActiveType(input.payment_type_code);
  const current = await computeMemberStatus(member.id, input.payment_type_code);

  if (current.status === 'paid' && !input.override_already_paid) {
    throw conflict('already_paid', 'Ce membre est déjà intégralement payé pour ce type.', {
      current: { amount_paid: current.amount_paid, amount_expected: current.amount_expected },
      hint: 'Utilisez override_already_paid si vous êtes admin.',
    });
  }

  const amount = roundMoney(input.amount);
  const written = await withTransaction(async (client) => {
    const transactionResult = await client.query<TransactionRow>(
      `INSERT INTO public.payment_transactions
         (payment_type_id, mode, status, country_id, total_amount, currency,
          participant_count, payment_method, external_reference, notes, created_by)
       VALUES ($1, 'individual', 'validated', $2, $3, 'DZD', 1, $4, $5, $6, $7)
       RETURNING *`,
      [
        Number(type.id),
        member.country_id,
        amount,
        optionalText(input.payment_method),
        optionalText(input.external_reference),
        optionalText(input.notes),
        actor.id,
      ],
    );
    const transaction = transactionResult.rows[0]!;

    const allocationResult = await client.query<AllocationRow>(
      `INSERT INTO public.payment_allocations (transaction_id, member_id, amount)
       VALUES ($1, $2, $3)
       RETURNING id, member_id, amount`,
      [transaction.id, member.id, amount],
    );
    return { transaction, allocation: allocationResult.rows[0]! };
  });
  invalidateAccountingCache();

  const newStatus = await computeMemberStatus(member.id, input.payment_type_code);
  const warning = input.override_already_paid
    ? 'Paiement enregistré malgré un statut « payé » : vérifiez le double paiement.'
    : undefined;

  const response: {
    transaction: TransactionDTO;
    allocation: { id: string; member_id: string; amount: number };
    new_status: PaymentStatusValue;
    member: { member_id: string; member_code: string; first_name: string; last_name: string };
    warning?: string;
  } = {
    transaction: mapTransaction(
      {
        ...written.transaction,
        type_code: type.code,
        type_label: type.label,
        country_name: member.country_name ?? null,
        country_iso2: member.country_iso2 ?? null,
      },
      false,
    ),
    allocation: {
      id: written.allocation.id,
      member_id: written.allocation.member_id,
      amount: roundMoney(numeric(written.allocation.amount)),
    },
    new_status: newStatus.status,
    member: {
      member_id: member.id,
      member_code: member.member_id,
      first_name: member.first_name,
      last_name: member.last_name,
    },
  };
  if (warning) response.warning = warning;

  return {
    response,
    audit: {
      action: 'payment_individual_created',
      entityTable: 'payment_transactions',
      entityId: written.transaction.id,
      details: {
        transaction_ref: written.transaction.transaction_ref,
        member_id: member.member_id,
        member_uuid: member.id,
        amount,
        type: input.payment_type_code,
        override_already_paid: input.override_already_paid,
      },
    },
  };
}

export async function createCollective(
  input: CollectivePaymentInput,
  actor: Actor,
): Promise<ServiceResult<{
  transaction: TransactionDTO;
  allocations: Array<{ id: string; member_id: string; member_code: string; amount: number }>;
  excluded: Array<{ member_id: string; member_code: string; reason: 'already_paid' }>;
  member: { country: { id: number; name: string; iso2: string } };
  price_per_person: number;
  per_member_status: Array<{
    member_id: string;
    member_code: string;
    amount_allocated: number;
    previous_status: PaymentStatusValue;
    new_status: PaymentStatusValue;
  }>;
  warning?: string;
}>> {
  const override = !input.exclude_already_paid;
  if (override && !isAdmin(actor)) {
    throw forbidden('override_forbidden', 'Inclure des membres déjà payés est réservé aux administrateurs.');
  }

  const type = await assertActiveType(input.payment_type_code);
  const country = await assertCountry(input.country_id);
  const pricePerPerson = roundMoney(input.price_per_person);

  const written = await withTransaction(async (client) => {
    const uniqueIds = [...new Set(input.member_ids)];
    const duplicates = input.member_ids.filter((id, index) => input.member_ids.indexOf(id) !== index);
    if (duplicates.length > 0) {
      throw badRequest('duplicate_member_ids', 'member_ids contient des doublons.', {
        duplicates: [...new Set(duplicates)],
      });
    }

    const lockResult = await client.query<MemberRow>(
      `SELECT m.id, m.member_id, m.first_name, m.last_name, m.country_id, m.role::text AS role,
              c.name AS country_name, c.iso2 AS country_iso2
         FROM public.members m
         LEFT JOIN public.countries c ON c.id = m.country_id
        WHERE m.id = ANY($1::uuid[])
        FOR SHARE OF m`,
      [uniqueIds],
    );
    const byId = new Map(lockResult.rows.map((row) => [row.id, row]));
    const missingMembers = uniqueIds.filter((id) => !byId.has(id));
    if (missingMembers.length > 0) {
      throw notFound('missing_members', 'Certains membres sont introuvables.', {
        members: missingMembers,
      });
    }

    const members = uniqueIds.map((id) => byId.get(id)!);
    const wrongCountry = members
      .filter((member) => member.country_id === null || numeric(member.country_id) !== input.country_id)
      .map((member) => ({
        member_id: member.id,
        member_code: member.member_id,
        country_id: member.country_id === null ? null : numeric(member.country_id),
      }));
    if (wrongCountry.length > 0) {
      throw badRequest('wrong_country', 'Certains membres n’appartiennent pas au pays sélectionné.', {
        members: wrongCountry,
        country_id: input.country_id,
      });
    }

    const statuses = await computeStatusMatrix(
      members.map((member) => ({
        id: member.id,
        country_id: member.country_id === null ? null : numeric(member.country_id),
        role: member.role,
      })),
      [input.payment_type_code],
    );

    const paidMembers = members.filter(
      (member) => statuses.get(member.id)?.get(input.payment_type_code)?.status === 'paid',
    );
    let eligible = members;
    let excluded: Array<{ member_id: string; member_code: string; reason: 'already_paid' }> = [];

    if (input.exclude_already_paid) {
      excluded = paidMembers.map((member) => ({
        member_id: member.id,
        member_code: member.member_id,
        reason: 'already_paid',
      }));
      eligible = members.filter((member) => !paidMembers.includes(member));
    } else if (paidMembers.length > 0) {
      if (!isAdmin(actor) || !input.override_confirmed || !optionalText(input.notes)) {
        throw conflict('members_already_paid', 'Des membres sont déjà intégralement payés.', {
          members: paidMembers.map((member) => ({
            member_id: member.id,
            member_code: member.member_id,
            amount_paid: statuses.get(member.id)?.get(input.payment_type_code)?.amount_paid ?? 0,
          })),
          hint: 'Relancez en excluant les payés ou confirmez l’override admin avec des notes.',
        });
      }
    }

    if (eligible.length === 0) {
      throw badRequest('no_eligible_members', 'Aucun membre éligible après exclusion.', {
        excluded,
      });
    }

    // Garde atomique : statut attendu après allocation, avant COMMIT.
    const predictedStatuses = new Map<
      string,
      { previous_status: PaymentStatusValue; new_status: PaymentStatusValue }
    >();
    for (const member of eligible) {
      const previous = statuses.get(member.id)?.get(input.payment_type_code);
      predictedStatuses.set(member.id, {
        previous_status: previous?.status ?? 'none',
        new_status: statusAfterAllocation(previous, pricePerPerson),
      });
    }

    // Recalcul serveur : le body ne contient aucun total.
    const totalAmount = roundMoney(pricePerPerson * eligible.length);
    const transactionResult = await client.query<TransactionRow>(
      `INSERT INTO public.payment_transactions
         (payment_type_id, mode, status, country_id, total_amount, currency,
          participant_count, payment_method, external_reference, notes, created_by)
       VALUES ($1, 'collective', 'validated', $2, $3, 'DZD', $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        Number(type.id),
        input.country_id,
        totalAmount,
        eligible.length,
        optionalText(input.payment_method),
        optionalText(input.external_reference),
        optionalText(input.notes),
        actor.id,
      ],
    );
    const transaction = transactionResult.rows[0]!;

    const allocationResult = await client.query<AllocationRow>(
      `INSERT INTO public.payment_allocations (transaction_id, member_id, amount)
       SELECT $1, unnest($2::uuid[]), $3
       RETURNING id, member_id, amount`,
      [transaction.id, eligible.map((member) => member.id), pricePerPerson],
    );
    if (allocationResult.rows.length !== eligible.length) {
      throw conflict(
        'allocation_count_mismatch',
        'Toutes les allocations participantes n’ont pas pu être créées.',
        { expected: eligible.length, inserted: allocationResult.rows.length },
      );
    }

    return {
      transaction,
      allocations: allocationResult.rows,
      eligible,
      excluded,
      totalAmount,
      paidMembers,
      predictedStatuses,
    };
  });
  invalidateAccountingCache();

  const memberById = new Map(written.eligible.map((member) => [member.id, member]));
  const warning =
    override && written.paidMembers.length > 0
      ? `${written.paidMembers.length} membre(s) déjà payé(s) ont été inclus sur confirmation admin.`
      : undefined;

  // Vérification post-commit : le statut réel doit refléter l'allocation écrite.
  let verifiedStatuses: Map<string, Map<string, MemberPaymentStatus>> | null = null;
  try {
    verifiedStatuses = await computeStatusMatrix(
      written.eligible.map((member) => ({
        id: member.id,
        country_id: member.country_id === null ? null : numeric(member.country_id),
        role: member.role,
      })),
      [input.payment_type_code],
    );
  } catch (error) {
    console.error('[payments] collective post-commit status verification failed', {
      transaction_id: written.transaction.id,
      error: error instanceof Error ? error.message : error,
    });
  }

  const perMemberStatus = written.allocations.map((allocation) => {
    const member = memberById.get(allocation.member_id)!;
    const predicted = written.predictedStatuses.get(member.id) ?? {
      previous_status: 'none' as PaymentStatusValue,
      new_status: 'none' as PaymentStatusValue,
    };
    const verified = verifiedStatuses?.get(member.id)?.get(input.payment_type_code)?.status;

    let newStatus = predicted.new_status;
    if (verified === 'paid' || verified === 'partial') {
      newStatus = verified;
    } else if (verified) {
      console.error('[payments] collective status verification mismatch', {
        transaction_id: written.transaction.id,
        member_id: member.id,
        predicted: predicted.new_status,
        verified,
      });
    }
    if (newStatus === 'none') {
      console.error('[payments] collective allocation left member unpaid', {
        transaction_id: written.transaction.id,
        member_id: member.id,
      });
      newStatus = 'partial';
    }

    return {
      member_id: member.id,
      member_code: member.member_id,
      amount_allocated: roundMoney(numeric(allocation.amount)),
      previous_status: predicted.previous_status,
      new_status: newStatus,
    };
  });

  const audits: AuditHint[] = written.allocations.map((allocation) => {
    const member = memberById.get(allocation.member_id)!;
    return {
      action: 'payment_collective_member_allocated',
      entityTable: 'payment_allocations',
      entityId: allocation.id,
      details: {
        transaction_id: written.transaction.id,
        member_id: member.id,
        member_code: member.member_id,
        amount: roundMoney(numeric(allocation.amount)),
      },
    };
  });

  const response: {
    transaction: TransactionDTO;
    allocations: Array<{ id: string; member_id: string; member_code: string; amount: number }>;
    excluded: Array<{ member_id: string; member_code: string; reason: 'already_paid' }>;
    member: { country: { id: number; name: string; iso2: string } };
    price_per_person: number;
    per_member_status: Array<{
      member_id: string;
      member_code: string;
      amount_allocated: number;
      previous_status: PaymentStatusValue;
      new_status: PaymentStatusValue;
    }>;
    warning?: string;
  } = {
    transaction: mapTransaction(
      {
        ...written.transaction,
        type_code: type.code,
        type_label: type.label,
        country_name: country.name,
        country_iso2: country.iso2,
      },
      false,
    ),
    allocations: written.allocations.map((allocation) => ({
      id: allocation.id,
      member_id: allocation.member_id,
      member_code: memberById.get(allocation.member_id)?.member_id ?? '',
      amount: roundMoney(numeric(allocation.amount)),
    })),
    excluded: written.excluded,
    member: {
      country: {
        id: numeric(country.id),
        name: country.name,
        iso2: country.iso2.trim(),
      },
    },
    price_per_person: pricePerPerson,
    per_member_status: perMemberStatus,
  };
  if (warning) response.warning = warning;

  return {
    response,
    audit: {
      action: 'payment_collective_created',
      entityTable: 'payment_transactions',
      entityId: written.transaction.id,
      details: {
        transaction_ref: written.transaction.transaction_ref,
        country_id: input.country_id,
        type: input.payment_type_code,
        price_per_person: pricePerPerson,
        eligible_count: written.eligible.length,
        excluded_already_paid: written.excluded.map((item) => item.member_id),
        override_included: written.paidMembers.map((member) => member.id),
        total_amount: written.totalAmount,
      },
    },
    audits,
  };
}

export async function getTransaction(id: string): Promise<{
  transaction: TransactionDTO;
  allocations: Array<{
    id: string;
    member_id: string;
    member_code: string;
    first_name: string;
    last_name: string;
    amount: number;
  }>;
}> {
  const { rows } = await db.query<TransactionRow>(
    `SELECT tx.*, pt.code AS type_code, pt.label AS type_label,
            c.name AS country_name, c.iso2 AS country_iso2,
            creator.display_name AS created_by_name, canceller.display_name AS cancelled_by_name
       FROM public.payment_transactions tx
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.countries c ON c.id = tx.country_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
       LEFT JOIN public.profiles canceller ON canceller.user_id = tx.cancelled_by
      WHERE tx.id = $1`,
    [id],
  );
  const transaction = rows[0];
  if (!transaction) throw notFound('transaction_not_found', 'Transaction introuvable.');

  const receipts = await db.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
       FROM public.receipts
      WHERE transaction_id = $1 AND status = 'issued'`,
    [id],
  );
  const hasIssuedReceipts = numeric(receipts.rows[0]?.count) > 0;

  const allocationsResult = await db.query<AllocationRow>(
    `SELECT pa.id, pa.member_id, pa.amount, m.member_id AS member_code,
            m.first_name, m.last_name
       FROM public.payment_allocations pa
       JOIN public.members m ON m.id = pa.member_id
      WHERE pa.transaction_id = $1
      ORDER BY m.last_name, m.first_name`,
    [id],
  );

  return {
    transaction: mapTransaction(transaction, hasIssuedReceipts),
    allocations: allocationsResult.rows.map((allocation) => ({
      id: allocation.id,
      member_id: allocation.member_id,
      member_code: allocation.member_code ?? '',
      first_name: allocation.first_name ?? '',
      last_name: allocation.last_name ?? '',
      amount: roundMoney(numeric(allocation.amount)),
    })),
  };
}

export async function getMemberHistory(
  value: string,
  query: MemberHistoryQuery,
): Promise<{
  member: {
    member_id: string;
    member_code: string;
    first_name: string;
    last_name: string;
    country: { id: number | null; name: string | null; iso2: string | null };
    role: string;
  };
  summary: { total_paid: number; by_type: MemberPaymentStatus[] };
  transactions: Array<Record<string, unknown>>;
  total: number;
  page: number;
  page_size: number;
}> {
  const member = await resolveMember(value, query.by);
  const mapped = mapMember(member);
  const statuses = await computeMemberStatuses(member.id, [...PAYMENT_TYPE_CODES]);
  const byType = PAYMENT_TYPE_CODES.map(
    (code) => statuses.get(code) ?? {
      payment_type: code,
      amount_paid: 0,
      amount_expected: 0,
      status: 'not_applicable' as const,
      currency: 'DZD' as const,
    },
  );
  const totalPaid = roundMoney(byType.reduce((sum, status) => sum + status.amount_paid, 0));

  const countResult = await db.query<{ total: number }>(
    'SELECT COUNT(*)::int AS total FROM public.payment_allocations WHERE member_id = $1',
    [member.id],
  );
  const offset = (query.page - 1) * query.page_size;
  const historyResult = await db.query<TransactionRow & { my_allocation_amount: string }>(
    `SELECT tx.*, pt.code AS type_code, pt.label AS type_label,
            pa.amount AS my_allocation_amount,
            creator.display_name AS created_by_name
       FROM public.payment_allocations pa
       JOIN public.payment_transactions tx ON tx.id = pa.transaction_id
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
      WHERE pa.member_id = $1
      ORDER BY tx.created_at DESC, tx.id DESC
      LIMIT $2 OFFSET $3`,
    [member.id, query.page_size, offset],
  );

  return {
    member: {
      member_id: mapped.id,
      member_code: mapped.member_code,
      first_name: mapped.first_name,
      last_name: mapped.last_name,
      country: mapped.country,
      role: mapped.role,
    },
    summary: { total_paid: totalPaid, by_type: byType },
    transactions: historyResult.rows.map((row) => ({
      id: row.id,
      transaction_ref: row.transaction_ref,
      type_code: row.type_code ?? '',
      type_label: row.type_label ?? '',
      mode: row.mode,
      status: row.status,
      total_amount: roundMoney(numeric(row.total_amount)),
      my_allocation_amount: roundMoney(numeric(row.my_allocation_amount)),
      payment_method: row.payment_method ?? null,
      external_reference: row.external_reference ?? null,
      created_at: isoDate(row.created_at),
      created_by_name: row.created_by_name ?? null,
      cancelled_at: isoDate(row.cancelled_at),
      cancellation_reason: row.cancellation_reason ?? null,
    })),
    total: numeric(countResult.rows[0]?.total),
    page: query.page,
    page_size: query.page_size,
  };
}

export async function cancelTransaction(
  id: string,
  input: CancelPaymentInput,
  actorId: string,
): Promise<ServiceResult<{ transaction: TransactionDTO }>> {
  const cancelled = await withTransaction(async (client) => {
    const lockResult = await client.query<TransactionRow>(
      `SELECT tx.*, pt.code AS type_code, pt.label AS type_label,
              c.name AS country_name, c.iso2 AS country_iso2
         FROM public.payment_transactions tx
         JOIN public.payment_types pt ON pt.id = tx.payment_type_id
         LEFT JOIN public.countries c ON c.id = tx.country_id
        WHERE tx.id = $1
        FOR UPDATE OF tx`,
      [id],
    );
    const current = lockResult.rows[0];
    if (!current) throw notFound('transaction_not_found', 'Transaction introuvable.');
    if (current.status === 'cancelled') {
      throw conflict('already_cancelled', 'Cette transaction est déjà annulée.', {
        transaction_ref: current.transaction_ref,
      });
    }

    const receiptResult = await client.query<ReceiptRow>(
      `SELECT id, receipt_number, member_id, status, issued_at
         FROM public.receipts
        WHERE transaction_id = $1 AND status = 'issued'
        ORDER BY issued_at`,
      [id],
    );
    if (receiptResult.rows.length > 0) {
      throw conflict('has_issued_receipts', 'Des reçus émis sont liés à cette transaction.', {
        receipts: receiptResult.rows.map((receipt) => ({
          id: receipt.id,
          receipt_number: receipt.receipt_number,
          member_id: receipt.member_id,
          issued_at: isoDate(receipt.issued_at),
        })),
        hint: 'Annulez d’abord les reçus concernés.',
      });
    }

    const updateResult = await client.query<TransactionRow>(
      `UPDATE public.payment_transactions
          SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2,
              cancellation_reason = $3
        WHERE id = $1
        RETURNING *`,
      [id, actorId, input.reason],
    );
    return { transaction: updateResult.rows[0]!, reference: current };
  });
  invalidateAccountingCache();

  return {
    response: { transaction: mapTransaction(cancelled.transaction, false) },
    audit: {
      action: 'payment_cancelled',
      entityTable: 'payment_transactions',
      entityId: id,
      details: {
        transaction_ref: cancelled.reference.transaction_ref,
        reason: input.reason,
        amount: roundMoney(numeric(cancelled.transaction.total_amount)),
      },
    },
  };
}

interface StatusMemberRow extends MemberRow {}

export async function getPaymentStatus(query: PaymentStatusQuery): Promise<{
  data: Array<Record<string, unknown>>;
  total: number;
  page: number;
  page_size: number;
  summary?: { date: string; count: number; total_amount: number };
}> {
  const codes = query.payment_type_codes?.length ? query.payment_type_codes : [...PAYMENT_TYPE_CODES];
  const conditions: string[] = [];
  const params: unknown[] = [];
  /** Chaque `$?` est remplacé par son index PostgreSQL, même après d'autres filtres. */
  const add = (sql: string, values: unknown[]): void => {
    let index = params.length + 1;
    params.push(...values);
    conditions.push(sql.replace(/\$\?/g, () => `$${index++}`));
  };

  if (query.country_id !== undefined) add('m.country_id = $?', [query.country_id]);
  if (query.role !== undefined) add('m.role::text = $?', [query.role]);
  if (query.search) {
    const like = `%${query.search}%`;
    add('(m.member_id ILIKE $? OR m.first_name ILIKE $? OR m.last_name ILIKE $?)', [like, like, like]);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows } = await db.query<StatusMemberRow>(
    `SELECT m.id, m.member_id, m.first_name, m.last_name, m.country_id, m.role::text AS role,
            c.name AS country_name, c.iso2 AS country_iso2
       FROM public.members m
       LEFT JOIN public.countries c ON c.id = m.country_id
       ${where}
      ORDER BY m.last_name, m.first_name, m.member_id`,
    params,
  );

  const matrix = await computeStatusMatrix(
    rows.map((row) => ({
      id: row.id,
      country_id: row.country_id === null ? null : numeric(row.country_id),
      role: row.role,
    })),
    codes,
  );

  const allData = rows.map((row) => {
    const mapped = mapMember(row);
    const statuses = codes.map(
      (code) => matrix.get(row.id)?.get(code) ?? {
        payment_type: code as PaymentTypeCode,
        amount_paid: 0,
        amount_expected: 0,
        status: 'not_applicable' as const,
        currency: 'DZD' as const,
      },
    );
    return {
      member_id: mapped.id,
      member_code: mapped.member_code,
      first_name: mapped.first_name,
      last_name: mapped.last_name,
      country: mapped.country,
      role: mapped.role,
      by_type: statuses,
      ...computePaymentTotals(statuses),
      global_status: computeGlobalStatus(statuses),
    };
  });

  /**
   * Filtres Phase 7 : 'none' = aucun type payé, 'partial' = au moins un type
   * partiel et aucun type 'none' sur les types applicables, 'paid' = tous payés.
   */
  const applicable = (statuses: MemberPaymentStatus[]): MemberPaymentStatus[] =>
    statuses.filter((status) => status.status !== 'not_applicable');
  const filtered = allData.filter((item) => {
    switch (query.status_filter) {
      case 'none':
        return item.global_status === 'none';
      case 'partial':
        return (
          item.by_type.some((status) => status.status === 'partial') &&
          !applicable(item.by_type).some((status) => status.status === 'none')
        );
      case 'paid': {
        const statuses = applicable(item.by_type);
        return statuses.length > 0 && statuses.every((status) => status.status === 'paid');
      }
      default:
        return true;
    }
  });
  const offset = (query.page - 1) * query.page_size;
  const result: {
    data: Array<Record<string, unknown>>;
    total: number;
    page: number;
    page_size: number;
    summary?: { date: string; count: number; total_amount: number };
  } = {
    data: filtered.slice(offset, offset + query.page_size),
    total: filtered.length,
    page: query.page,
    page_size: query.page_size,
  };
  if (query.summary === true) result.summary = await getTodaySummary();
  return result;
}

async function getTodaySummary(): Promise<{ date: string; count: number; total_amount: number }> {
  const date = algiersDate();
  const { rows } = await db.query<{ count: number; total_amount: string }>(
    `SELECT COUNT(*)::int AS count, COALESCE(SUM(total_amount), 0)::numeric AS total_amount
       FROM public.payment_transactions
      WHERE status = 'validated'
        AND (created_at AT TIME ZONE $1)::date = $2::date`,
    [ALGIERS_TIME_ZONE, date],
  );
  return {
    date,
    count: numeric(rows[0]?.count),
    total_amount: roundMoney(numeric(rows[0]?.total_amount)),
  };
}
