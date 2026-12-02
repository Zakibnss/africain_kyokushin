import { PAYMENT_TYPE_CODES, type AppRole, type PaymentTypeCode } from '../../domain/roles';
import { invalidateAccountingCache } from '../accounting/accounting.cache';
import { db, withTransaction } from '../../services/db';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, badRequest, conflict, notFound } from '../../types/errors';
import { algiersDate } from '../../utils/time';
import {
  computeMemberStatus,
  computeMemberStatuses,
  computeMembersStatus,
  type MemberPaymentStatus,
} from '../payments/payment-status.service';
import {
  generatePdfBuffer,
  type ReceiptPdfContext,
  type ReceiptPdfLine,
  type ReceiptPdfParticipant,
} from './receipt-pdf.service';
import type {
  CancelReceiptInput,
  GenerateCollectiveInput,
  GenerateIndividualInput,
  ListReceiptsQuery,
} from './receipts.schemas';

/**
 * Module Reçus (Phase 6).
 *
 * Deux règles structurantes :
 *  1. Aucun reçu n'est créé pour une prestation non payée : la décision vient
 *     exclusivement de payment-status.service (unique source de vérité).
 *  2. Un reçu = UNE transaction (receipts.transaction_id est NOT NULL). Quand
 *     plusieurs transactions ont contribué, on crée plusieurs reçus ; le
 *     « reçu total » est une vue groupée côté frontend / un PDF multi-pages.
 *
 * Les INSERT sont atomiques (pg). La génération PDF et l'upload Storage sont
 * postérieurs et non rollbackés : un reçu existant sans PDF se répare via
 * GET /api/receipts/:id/pdf (audit receipt_pdf_regenerated).
 */

export interface Actor {
  id: string;
  roles: AppRole[];
}

export interface AuditHint {
  action: string;
  entityTable: string;
  entityId: string;
  details: Record<string, unknown>;
}

export interface ReceiptDTO {
  id: string;
  receipt_number: string;
  transaction_id: string;
  transaction_ref: string;
  member: {
    uuid: string;
    member_id: string;
    first_name: string;
    last_name: string;
    country: { name: string | null; iso2: string | null } | null;
    role: string;
  } | null;
  status: 'issued' | 'cancelled';
  issued_at: string;
  issued_by: string | null;
  issued_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancellation_reason: string | null;
  mode: 'individual' | 'collective';
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  type: { code: string; label: string };
  lines: ReceiptPdfLine[];
  total_amount: number;
  total_remaining: number;
  participants: ReceiptPdfParticipant[];
  pdf_url: string | null;
  pdf_ready: boolean;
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

interface TypeLabelRow {
  code: string;
  label: string;
}

interface ContributionRow {
  id: string;
  transaction_ref: string;
  mode: 'individual' | 'collective';
  payment_method: string | null;
  external_reference: string | null;
  tx_notes: string | null;
  created_at: Date | string;
  created_by_name: string | null;
  type_code: string;
  type_label: string;
  amount: string;
}

interface TxRow {
  id: string;
  transaction_ref: string;
  mode: 'individual' | 'collective';
  status: 'validated' | 'cancelled';
  total_amount: string;
  currency: string;
  country_id: string | null;
  payment_method: string | null;
  external_reference: string | null;
  notes: string | null;
  created_at: Date | string;
  created_by: string | null;
  type_code: string;
  type_label: string;
  created_by_name: string | null;
}

interface AllocationRow {
  id: string;
  member_id: string;
  amount: string;
  member_code: string;
  first_name: string;
  last_name: string;
  role: string;
  country_name: string | null;
  country_iso2: string | null;
}

interface ReceiptRow {
  id: string;
  receipt_number: string;
  transaction_id: string;
  member_id: string | null;
  status: 'issued' | 'cancelled';
  issued_at: Date | string;
  issued_by: string | null;
  cancelled_at: Date | string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
  transaction_ref: string;
  mode: 'individual' | 'collective';
  payment_method: string | null;
  external_reference: string | null;
  tx_notes: string | null;
  type_code: string;
  type_label: string;
  member_code: string | null;
  first_name: string | null;
  last_name: string | null;
  role: string | null;
  country_name: string | null;
  country_iso2: string | null;
  created_by_name: string | null;
  issued_by_name: string | null;
  cancelled_by_name: string | null;
  total_amount: string;
}

interface InsertedReceipt {
  id: string;
  receipt_number: string;
  issued_at: Date | string;
  status: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BUCKET = 'receipts';

const numeric = (value: string | number | null | undefined): number => {
  const result = Number(value ?? 0);
  return Number.isFinite(result) ? result : 0;
};

const roundMoney = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

const isoDate = (value: Date | string | null | undefined): string | null => {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const storagePath = (receiptNumber: string): string => `receipts/${receiptNumber}.pdf`;

const fullName = (first: string | null | undefined, last: string | null | undefined): string =>
  [first, last].filter(Boolean).join(' ').trim();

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

async function loadTypeLabels(codes: string[]): Promise<Map<string, string>> {
  const { rows } = await db.query<TypeLabelRow>(
    'SELECT code, label FROM public.payment_types WHERE code::text = ANY($1::text[])',
    [codes],
  );
  return new Map(rows.map((row) => [row.code, row.label]));
}

async function loadContributions(memberId: string, codes: string[]): Promise<ContributionRow[]> {
  const { rows } = await db.query<ContributionRow>(
    `SELECT tx.id, tx.transaction_ref, tx.mode, tx.payment_method, tx.external_reference,
            tx.notes AS tx_notes, tx.created_at, creator.display_name AS created_by_name,
            pt.code AS type_code, pt.label AS type_label, pa.amount
       FROM public.payment_allocations pa
       JOIN public.payment_transactions tx ON tx.id = pa.transaction_id
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
      WHERE pa.member_id = $1
        AND tx.status = 'validated'
        AND pt.code::text = ANY($2::text[])
      ORDER BY tx.created_at, tx.id`,
    [memberId, codes],
  );
  return rows;
}

async function loadTransaction(id: string): Promise<TxRow> {
  const { rows } = await db.query<TxRow>(
    `SELECT tx.*, pt.code AS type_code, pt.label AS type_label,
            creator.display_name AS created_by_name
       FROM public.payment_transactions tx
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
      WHERE tx.id = $1`,
    [id],
  );
  const tx = rows[0];
  if (!tx) throw notFound('transaction_not_found', 'Transaction introuvable.');
  return tx;
}

async function loadAllocations(transactionId: string): Promise<AllocationRow[]> {
  const { rows } = await db.query<AllocationRow>(
    `SELECT pa.id, pa.member_id, pa.amount, m.member_id AS member_code,
            m.first_name, m.last_name, m.role::text AS role,
            c.name AS country_name, c.iso2 AS country_iso2
       FROM public.payment_allocations pa
       JOIN public.members m ON m.id = pa.member_id
       LEFT JOIN public.countries c ON c.id = m.country_id
      WHERE pa.transaction_id = $1
      ORDER BY m.last_name, m.first_name`,
    [transactionId],
  );
  return rows;
}

/** UUID interne ou numéro lisible `REC-…` (pour l'impression multi-reçus). */
async function loadReceiptRow(id: string): Promise<ReceiptRow> {
  const { rows } = await db.query<ReceiptRow>(
    `SELECT r.*, tx.transaction_ref, tx.mode, tx.payment_method, tx.external_reference,
            tx.notes AS tx_notes, pt.code AS type_code, pt.label AS type_label,
            m.member_id AS member_code, m.first_name, m.last_name, m.role::text AS role,
            c.name AS country_name, c.iso2 AS country_iso2,
            creator.display_name AS created_by_name,
            issuer.display_name AS issued_by_name,
            canceller.display_name AS cancelled_by_name,
            COALESCE((
              SELECT SUM(pa.amount) FROM public.payment_allocations pa
               WHERE pa.transaction_id = r.transaction_id
                 AND (r.member_id IS NULL OR pa.member_id = r.member_id)
            ), 0)::numeric AS total_amount
       FROM public.receipts r
       JOIN public.payment_transactions tx ON tx.id = r.transaction_id
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.members m ON m.id = r.member_id
       LEFT JOIN public.countries c ON c.id = m.country_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
       LEFT JOIN public.profiles issuer ON issuer.user_id = r.issued_by
       LEFT JOIN public.profiles canceller ON canceller.user_id = r.cancelled_by
      WHERE r.id::text = $1 OR r.receipt_number = $1`,
    [id],
  );
  const row = rows[0];
  if (!row) throw notFound('receipt_not_found', 'Reçu introuvable.');
  return row;
}

async function uploadPdf(receiptNumber: string, buffer: Buffer, upsert = false): Promise<boolean> {
  const { error } = await supabaseAdmin.storage
    .from(BUCKET)
    .upload(storagePath(receiptNumber), buffer, { contentType: 'application/pdf', upsert });
  if (error) {
    console.error(`[receipts] Upload PDF ${receiptNumber} : ${error.message}`);
    return false;
  }
  return true;
}

async function downloadPdf(receiptNumber: string): Promise<Buffer | null> {
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).download(storagePath(receiptNumber));
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}

async function signedUrl(receiptNumber: string, filename?: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from(BUCKET)
    .createSignedUrl(storagePath(receiptNumber), 3600, filename ? { download: filename } : undefined);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

interface ReceiptContent {
  context: ReceiptPdfContext;
  lines: ReceiptPdfLine[];
  participants: ReceiptPdfParticipant[];
  totalRemaining: number;
}

/** Construit le contenu PDF depuis la base : aucun montant n'est inventé ici. */
async function buildReceiptContent(row: ReceiptRow): Promise<ReceiptContent> {
  const allocations = await loadAllocations(row.transaction_id);
  const relevant = row.member_id === null
    ? allocations
    : allocations.filter((allocation) => allocation.member_id === row.member_id);

  let status: MemberPaymentStatus | null = null;
  if (row.member_id !== null) {
    status = await computeMemberStatus(row.member_id, row.type_code);
  }

  const lines: ReceiptPdfLine[] = [];
  const participants: ReceiptPdfParticipant[] = [];
  let totalRemaining = 0;

  if (row.member_id === null) {
    for (const allocation of relevant) {
      participants.push({
        code: allocation.member_code,
        name: fullName(allocation.first_name, allocation.last_name),
        amount: roundMoney(numeric(allocation.amount)),
      });
    }
    lines.push({ label: row.type_label, amount: roundMoney(numeric(row.total_amount)) });
  } else {
    const paid = roundMoney(relevant.reduce((sum, item) => sum + numeric(item.amount), 0));
    const remaining = status ? Math.max(roundMoney(status.amount_expected - status.amount_paid), 0) : 0;
    totalRemaining = remaining;
    lines.push({ label: row.type_label, amount: paid, remaining });
  }

  const context: ReceiptPdfContext = {
    receiptNumber: row.receipt_number,
    issuedAt: row.issued_at,
    member: row.member_id === null
      ? null
      : {
          code: row.member_code ?? '',
          name: fullName(row.first_name, row.last_name),
          country: row.country_name ? `${row.country_name} (${(row.country_iso2 ?? '').trim()})` : null,
          role: row.role,
        },
    transactionRef: row.transaction_ref,
    mode: row.mode,
    paymentMethod: row.payment_method,
    cashierName: row.created_by_name ?? row.issued_by_name ?? null,
    lines,
    totalAmount: roundMoney(numeric(row.total_amount)),
    totalRemaining,
    notes: row.tx_notes ?? null,
    participants,
  };
  return { context, lines, participants, totalRemaining };
}

async function finalizePdf(
  receiptNumber: string,
  context: ReceiptPdfContext,
  warnings: string[],
): Promise<{ pdf_url: string | null; pdf_ready: boolean; audit?: AuditHint }> {
  let buffer = await downloadPdf(receiptNumber);
  let audit: AuditHint | undefined;
  if (!buffer) {
    buffer = await generatePdfBuffer(context);
    if (!(await uploadPdf(receiptNumber, buffer, true))) {
      warnings.push(`PDF indisponible pour ${receiptNumber} : régénération via GET /api/receipts/:id/pdf.`);
      return { pdf_url: null, pdf_ready: false };
    }
    audit = {
      action: 'receipt_pdf_regenerated',
      entityTable: 'receipts',
      entityId: receiptNumber,
      details: { receipt_number: receiptNumber },
    };
  }
  const url = await signedUrl(receiptNumber, `${receiptNumber}.pdf`);
  if (!url) {
    warnings.push(`URL signée indisponible pour ${receiptNumber}.`);
    return { pdf_url: null, pdf_ready: true, audit };
  }
  return { pdf_url: url, pdf_ready: true, audit };
}

function mapRow(row: ReceiptRow, content?: ReceiptContent, pdfUrl: string | null = null): ReceiptDTO {
  const member = row.member_id === null
    ? null
    : {
        uuid: row.member_id,
        member_id: row.member_code ?? '',
        first_name: row.first_name ?? '',
        last_name: row.last_name ?? '',
        country: {
          name: row.country_name ?? null,
          iso2: row.country_iso2?.trim() ?? null,
        },
        role: row.role ?? '',
      };
  return {
    id: row.id,
    receipt_number: row.receipt_number,
    transaction_id: row.transaction_id,
    transaction_ref: row.transaction_ref,
    member,
    status: row.status,
    issued_at: isoDate(row.issued_at) ?? new Date().toISOString(),
    issued_by: row.issued_by,
    issued_by_name: row.issued_by_name ?? null,
    cancelled_at: isoDate(row.cancelled_at),
    cancelled_by: row.cancelled_by,
    cancelled_by_name: row.cancelled_by_name ?? null,
    cancellation_reason: row.cancellation_reason ?? null,
    mode: row.mode,
    payment_method: row.payment_method ?? null,
    external_reference: row.external_reference ?? null,
    notes: row.tx_notes ?? null,
    type: { code: row.type_code, label: row.type_label },
    lines: content?.lines ?? [],
    total_amount: roundMoney(numeric(row.total_amount)),
    total_remaining: content?.totalRemaining ?? 0,
    participants: content?.participants ?? [],
    pdf_url: pdfUrl,
    pdf_ready: pdfUrl !== null,
  };
}

export interface IndividualReceiptSummary {
  id: string;
  receipt_number: string;
  transaction_id: string;
  transaction_ref: string;
  member: { member_id: string; first_name: string; last_name: string };
  types: Array<{ code: string; label: string; amount_paid: number; amount_remaining: number }>;
  total_amount: number;
  issued_at: string;
  pdf_url: string | null;
  pdf_ready: boolean;
}

export async function generateIndividual(
  input: GenerateIndividualInput,
  actor: Actor,
): Promise<{
  response: { receipts: IndividualReceiptSummary[]; excluded: Array<{ code: string; reason: string }>; warnings: string[] };
  audits: AuditHint[];
}> {
  const member = await resolveMember(input.member_id ?? input.member_code!, input.member_id ? 'uuid' : 'member_id');
  const labels = await loadTypeLabels(input.payment_type_codes);
  const statuses = await computeMemberStatuses(member.id, input.payment_type_codes);

  const excluded: Array<{ code: string; reason: string }> = [];
  const messages: string[] = [];
  const payableCodes: string[] = [];
  for (const code of input.payment_type_codes) {
    const status = statuses.get(code);
    const label = labels.get(code) ?? code;
    if (!status || status.status === 'not_applicable') {
      excluded.push({ code, reason: 'not_applicable' });
      messages.push(`Aucun tarif n'est applicable pour la prestation ${label}.`);
    } else if (status.status === 'none') {
      excluded.push({ code, reason: 'no_payment' });
      messages.push(`Le paiement de la participation ${label.toLowerCase()} n'a pas encore été effectué.`);
    } else {
      payableCodes.push(code);
    }
  }

  if (payableCodes.length === 0) {
    throw badRequest('no_payable_types', 'Aucune prestation payée ne permet de générer un reçu.', {
      excluded,
      messages,
    });
  }

  const contributions = await loadContributions(member.id, payableCodes);
  let selected = contributions;
  if (input.transaction_ids) {
    const requested = new Set(input.transaction_ids);
    const invalid = [...requested].filter((id) => !contributions.some((item) => item.id === id));
    if (invalid.length > 0) {
      throw badRequest(
        'invalid_transaction_ids',
        'Certaines transactions ne correspondent pas aux paiements du membre et des types demandés.',
        { transaction_ids: invalid },
      );
    }
    selected = contributions.filter((item) => requested.has(item.id));
  }
  if (selected.length === 0) {
    throw badRequest('no_payable_types', 'Aucune transaction payée ne correspond à cette demande.', {
      excluded,
      messages,
    });
  }

  const inserted = await withTransaction(async (client) => {
    const created: Array<{ receipt: InsertedReceipt; contribution: ContributionRow }> = [];
    for (const contribution of selected) {
      const { rows } = await client.query<InsertedReceipt>(
        `INSERT INTO public.receipts (transaction_id, member_id, issued_by, status)
         VALUES ($1, $2, $3, 'issued')
         RETURNING id, receipt_number, issued_at, status`,
        [contribution.id, member.id, actor.id],
      );
      created.push({ receipt: rows[0]!, contribution });
    }
    return created;
  });
  invalidateAccountingCache();

  const warnings: string[] = [];
  const audits: AuditHint[] = [];
  const receipts: IndividualReceiptSummary[] = [];

  for (const { receipt, contribution } of inserted) {
    const status = statuses.get(contribution.type_code);
    const remaining = Math.max(roundMoney((status?.amount_expected ?? 0) - (status?.amount_paid ?? 0)), 0);
    const amountPaid = roundMoney(numeric(contribution.amount));
    const notes = input.notes?.trim() || contribution.tx_notes || null;
    const context: ReceiptPdfContext = {
      receiptNumber: receipt.receipt_number,
      issuedAt: receipt.issued_at,
      member: {
        code: member.member_id,
        name: fullName(member.first_name, member.last_name),
        country: member.country_name ? `${member.country_name} (${(member.country_iso2 ?? '').trim()})` : null,
        role: member.role,
      },
      transactionRef: contribution.transaction_ref,
      mode: contribution.mode,
      paymentMethod: contribution.payment_method,
      cashierName: contribution.created_by_name,
      lines: [{ label: contribution.type_label, amount: amountPaid, remaining }],
      totalAmount: amountPaid,
      totalRemaining: remaining,
      notes,
    };

    const buffer = await generatePdfBuffer(context);
    let pdfUrl: string | null = null;
    let pdfReady = false;
    if (await uploadPdf(receipt.receipt_number, buffer, false)) {
      pdfUrl = await signedUrl(receipt.receipt_number, `${receipt.receipt_number}.pdf`);
      pdfReady = pdfUrl !== null;
      if (!pdfUrl) {
        warnings.push(`URL signée indisponible pour ${receipt.receipt_number}.`);
      }
    } else {
      warnings.push(`PDF non stocké pour ${receipt.receipt_number} : régénération possible via /pdf.`);
    }

    receipts.push({
      id: receipt.id,
      receipt_number: receipt.receipt_number,
      transaction_id: contribution.id,
      transaction_ref: contribution.transaction_ref,
      member: {
        member_id: member.member_id,
        first_name: member.first_name,
        last_name: member.last_name,
      },
      types: [{ code: contribution.type_code, label: contribution.type_label, amount_paid: amountPaid, amount_remaining: remaining }],
      total_amount: amountPaid,
      issued_at: isoDate(receipt.issued_at) ?? new Date().toISOString(),
      pdf_url: pdfUrl,
      pdf_ready: pdfReady,
    });

    audits.push({
      action: 'receipt_issued',
      entityTable: 'receipts',
      entityId: receipt.id,
      details: {
        receipt_number: receipt.receipt_number,
        transaction_id: contribution.id,
        member_id: member.member_id,
        types: [contribution.type_code],
        amount: amountPaid,
        reissue: false,
      },
    });
  }

  return { response: { receipts, excluded, warnings }, audits };
}

export async function generateCollective(
  input: GenerateCollectiveInput,
  actor: Actor,
  reissue: boolean,
): Promise<{
  response: {
    global?: { id: string; receipt_number: string; pdf_url: string | null; pdf_ready: boolean };
    per_member: Array<{ id: string; receipt_number: string; member: { member_id: string; first_name: string; last_name: string }; amount: number; pdf_url: string | null; pdf_ready: boolean }>;
    warnings: string[];
  };
  audits: AuditHint[];
}> {
  const tx = await loadTransaction(input.transaction_id);
  if (tx.mode !== 'collective') {
    throw badRequest('not_collective', 'La transaction n’est pas un paiement collectif.');
  }
  if (tx.status === 'cancelled') {
    throw conflict('cancelled', 'La transaction est annulée : aucun reçu ne peut être généré.');
  }

  const allocations = await loadAllocations(tx.id);
  if (allocations.length === 0) {
    throw badRequest('no_allocations', 'Aucun participant n’est rattaché à cette transaction.');
  }

  const wantsGlobal = input.scope === 'global' || input.scope === 'both';
  const wantsPerMember = input.scope === 'per_member' || input.scope === 'both';
  const { rows: existingRows } = await db.query<{ id: string; receipt_number: string; member_id: string | null }>(
    `SELECT id, receipt_number, member_id FROM public.receipts
      WHERE transaction_id = $1 AND status = 'issued'`,
    [tx.id],
  );

  if (!reissue) {
    const globalExists = wantsGlobal && existingRows.some((row) => row.member_id === null);
    const perMemberExists = wantsPerMember && existingRows.some((row) => row.member_id !== null);
    if (globalExists || perMemberExists) {
      throw conflict('receipt_already_issued', 'Un reçu émis existe déjà pour cette transaction.', {
        receipts: existingRows.map((row) => ({
          id: row.id,
          receipt_number: row.receipt_number,
          member_id: row.member_id,
        })),
        hint: 'Utilisez ?reissue=true pour créer de nouveaux reçus (duplication contrôlée).',
      });
    }
  }

  const statuses = await computeMembersStatus(
    allocations.map((allocation) => allocation.member_id),
    tx.type_code,
  );

  const desired: Array<{ memberId: string | null; allocation: AllocationRow | null }> = [];
  if (wantsGlobal) desired.push({ memberId: null, allocation: null });
  if (wantsPerMember) {
    for (const allocation of allocations) desired.push({ memberId: allocation.member_id, allocation });
  }

  const inserted = await withTransaction(async (client) => {
    const created: Array<{ receipt: InsertedReceipt; memberId: string | null; allocation: AllocationRow | null }> = [];
    for (const item of desired) {
      const { rows } = await client.query<InsertedReceipt>(
        `INSERT INTO public.receipts (transaction_id, member_id, issued_by, status)
         VALUES ($1, $2, $3, 'issued')
         RETURNING id, receipt_number, issued_at, status`,
        [tx.id, item.memberId, actor.id],
      );
      created.push({ receipt: rows[0]!, memberId: item.memberId, allocation: item.allocation });
    }
    return created;
  });
  invalidateAccountingCache();

  const warnings: string[] = [];
  const audits: AuditHint[] = [];
  const result: {
    global?: { id: string; receipt_number: string; pdf_url: string | null; pdf_ready: boolean };
    per_member: Array<{ id: string; receipt_number: string; member: { member_id: string; first_name: string; last_name: string }; amount: number; pdf_url: string | null; pdf_ready: boolean }>;
    warnings: string[];
  } = { per_member: [], warnings };

  for (const { receipt, memberId, allocation } of inserted) {
    const isGlobal = memberId === null;
    const participants: ReceiptPdfParticipant[] = allocations.map((item) => ({
      code: item.member_code,
      name: fullName(item.first_name, item.last_name),
      amount: roundMoney(numeric(item.amount)),
    }));
    const remainingByMember = new Map<string, number>();
    for (const item of allocations) {
      const status = statuses.get(item.member_id);
      remainingByMember.set(
        item.member_id,
        Math.max(roundMoney((status?.amount_expected ?? 0) - (status?.amount_paid ?? 0)), 0),
      );
    }

    const amount = isGlobal ? roundMoney(numeric(tx.total_amount)) : roundMoney(numeric(allocation!.amount));
    const remaining = isGlobal
      ? 0
      : (remainingByMember.get(allocation!.member_id) ?? 0);
    const context: ReceiptPdfContext = {
      receiptNumber: receipt.receipt_number,
      issuedAt: receipt.issued_at,
      member: isGlobal || !allocation
        ? null
        : {
            code: allocation.member_code,
            name: fullName(allocation.first_name, allocation.last_name),
            country: allocation.country_name ? `${allocation.country_name} (${(allocation.country_iso2 ?? '').trim()})` : null,
            role: allocation.role,
          },
      transactionRef: tx.transaction_ref,
      mode: 'collective',
      paymentMethod: tx.payment_method,
      cashierName: tx.created_by_name,
      lines: [{ label: tx.type_label, amount, remaining: roundMoney(remaining) }],
      totalAmount: amount,
      totalRemaining: roundMoney(remaining),
      notes: input.notes?.trim() || tx.notes || null,
      participants: isGlobal ? participants : undefined,
    };

    const buffer = await generatePdfBuffer(context);
    let pdfUrl: string | null = null;
    let pdfReady = false;
    if (await uploadPdf(receipt.receipt_number, buffer, false)) {
      pdfUrl = await signedUrl(receipt.receipt_number, `${receipt.receipt_number}.pdf`);
      pdfReady = pdfUrl !== null;
    } else {
      warnings.push(`PDF non stocké pour ${receipt.receipt_number} : régénération possible via /pdf.`);
    }

    if (isGlobal) {
      result.global = { id: receipt.id, receipt_number: receipt.receipt_number, pdf_url: pdfUrl, pdf_ready: pdfReady };
    } else if (allocation) {
      result.per_member.push({
        id: receipt.id,
        receipt_number: receipt.receipt_number,
        member: {
          member_id: allocation.member_code,
          first_name: allocation.first_name,
          last_name: allocation.last_name,
        },
        amount,
        pdf_url: pdfUrl,
        pdf_ready: pdfReady,
      });
    }

    audits.push({
      action: reissue
        ? 'receipt_reissued'
        : isGlobal
          ? 'receipt_collective_issued'
          : 'receipt_collective_member_issued',
      entityTable: 'receipts',
      entityId: receipt.id,
      details: {
        receipt_number: receipt.receipt_number,
        transaction_id: tx.id,
        transaction_ref: tx.transaction_ref,
        member_id: memberId,
        amount,
        scope: input.scope,
        reissue,
      },
    });
  }

  return { response: result, audits };
}

export async function getReceipt(id: string): Promise<ReceiptDTO> {
  const row = await loadReceiptRow(id);
  const content = await buildReceiptContent(row);
  const pdfUrl = await signedUrl(row.receipt_number, `${row.receipt_number}.pdf`);
  return mapRow(row, content, pdfUrl);
}

export async function listReceipts(query: ListReceiptsQuery): Promise<{
  data: ReceiptDTO[];
  total: number;
  page: number;
  page_size: number;
}> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, values: unknown[]): void => {
    let index = params.length + 1;
    params.push(...values);
    conditions.push(sql.replace(/\$\?/g, () => `$${index++}`));
  };

  if (query.member_id) add('r.member_id = $?', [query.member_id]);
  if (query.member_code) add('m.member_id ILIKE $?', [`%${query.member_code}%`]);
  if (query.transaction_id) add('r.transaction_id = $?', [query.transaction_id]);
  if (query.status) add('r.status = $?', [query.status]);
  if (query.from_date) add('r.issued_at >= $?::date', [query.from_date]);
  if (query.to_date) add('r.issued_at < ($?::date + INTERVAL \'1 day\')', [query.to_date]);
  if (query.search) {
    const like = `%${query.search}%`;
    add(
      '(r.receipt_number ILIKE $? OR m.member_id ILIKE $? OR m.first_name ILIKE $? OR m.last_name ILIKE $? OR tx.transaction_ref ILIKE $?)',
      [like, like, like, like, like],
    );
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await db.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
       FROM public.receipts r
       JOIN public.payment_transactions tx ON tx.id = r.transaction_id
       LEFT JOIN public.members m ON m.id = r.member_id
       ${where}`,
    params,
  );
  const offset = (query.page - 1) * query.page_size;
  const { rows } = await db.query<ReceiptRow>(
    `SELECT r.*, tx.transaction_ref, tx.mode, tx.payment_method, tx.external_reference,
            tx.notes AS tx_notes, pt.code AS type_code, pt.label AS type_label,
            m.member_id AS member_code, m.first_name, m.last_name, m.role::text AS role,
            c.name AS country_name, c.iso2 AS country_iso2,
            creator.display_name AS created_by_name,
            issuer.display_name AS issued_by_name,
            canceller.display_name AS cancelled_by_name,
            COALESCE((
              SELECT SUM(pa.amount) FROM public.payment_allocations pa
               WHERE pa.transaction_id = r.transaction_id
                 AND (r.member_id IS NULL OR pa.member_id = r.member_id)
            ), 0)::numeric AS total_amount
       FROM public.receipts r
       JOIN public.payment_transactions tx ON tx.id = r.transaction_id
       JOIN public.payment_types pt ON pt.id = tx.payment_type_id
       LEFT JOIN public.members m ON m.id = r.member_id
       LEFT JOIN public.countries c ON c.id = m.country_id
       LEFT JOIN public.profiles creator ON creator.user_id = tx.created_by
       LEFT JOIN public.profiles issuer ON issuer.user_id = r.issued_by
       LEFT JOIN public.profiles canceller ON canceller.user_id = r.cancelled_by
       ${where}
      ORDER BY r.issued_at DESC, r.id DESC
      LIMIT $1 OFFSET $2`,
    [...params, query.page_size, offset],
  );

  return {
    data: rows.map((row) => mapRow(row)),
    total: numeric(countResult.rows[0]?.total),
    page: query.page,
    page_size: query.page_size,
  };
}

export async function getPdf(id: string): Promise<{
  url?: string;
  buffer?: Buffer;
  filename: string;
  audit?: AuditHint;
}> {
  const row = await loadReceiptRow(id);
  const content = await buildReceiptContent(row);
  const filename = `${row.receipt_number}.pdf`;

  if (row.status === 'cancelled') {
    // Le PDF stocké n'est pas réécrit : on génère à la volée avec filigrane.
    const buffer = await generatePdfBuffer({
      ...content.context,
      cancelled: true,
      cancellationReason: row.cancellation_reason ?? null,
    });
    return { buffer, filename };
  }

  const result = await finalizePdf(row.receipt_number, content.context, []);
  if (!result.pdf_url) {
    throw new AppError(500, 'storage_error', 'Impossible de générer l’URL signée du PDF.');
  }
  return { url: result.pdf_url, filename, audit: result.audit };
}

export async function cancelReceipt(
  id: string,
  input: CancelReceiptInput,
  actorId: string,
): Promise<{ receipt: ReceiptDTO; audit: AuditHint }> {
  const updated = await withTransaction(async (client) => {
    const { rows: currentRows } = await client.query<{ id: string; status: string; receipt_number: string }>(
      `SELECT id, status, receipt_number FROM public.receipts WHERE id = $1 FOR UPDATE OF receipts`,
      [id],
    );
    const current = currentRows[0];
    if (!current) throw notFound('receipt_not_found', 'Reçu introuvable.');
    if (current.status === 'cancelled') {
      throw conflict('already_cancelled', 'Ce reçu est déjà annulé.', {
        receipt_number: current.receipt_number,
      });
    }
    const { rows } = await client.query(
      `UPDATE public.receipts
          SET status = 'cancelled', cancelled_at = now(), cancelled_by = $2,
              cancellation_reason = $3
        WHERE id = $1
        RETURNING id`,
      [id, actorId, input.reason],
    );
    return { id: rows[0]!.id as string, receiptNumber: current.receipt_number };
  });
  invalidateAccountingCache();

  return {
    receipt: await getReceipt(updated.id),
    audit: {
      action: 'receipt_cancelled',
      entityTable: 'receipts',
      entityId: updated.id,
      details: { receipt_number: updated.receiptNumber, reason: input.reason },
    },
  };
}

export async function collectPdfs(
  ids: string[],
): Promise<Array<{ filename: string; buffer: Buffer; audit?: AuditHint }>> {
  const result: Array<{ filename: string; buffer: Buffer; audit?: AuditHint }> = [];
  for (const id of ids) {
    const row = await loadReceiptRow(id);
    const content = await buildReceiptContent(row);
    const filename = `${row.receipt_number}.pdf`;
    if (row.status === 'cancelled') {
      const buffer = await generatePdfBuffer({
        ...content.context,
        cancelled: true,
        cancellationReason: row.cancellation_reason ?? null,
      });
      result.push({ filename, buffer });
      continue;
    }
    let buffer = await downloadPdf(row.receipt_number);
    let audit: AuditHint | undefined;
    if (!buffer) {
      buffer = await generatePdfBuffer(content.context);
      if (!(await uploadPdf(row.receipt_number, buffer, true))) {
        throw new AppError(500, 'storage_error', `Impossible de régénérer le PDF ${row.receipt_number}.`);
      }
      audit = {
        action: 'receipt_pdf_regenerated',
        entityTable: 'receipts',
        entityId: row.receipt_number,
        details: { receipt_number: row.receipt_number },
      };
    }
    result.push({ filename, buffer, audit });
  }
  return result;
}

/** Utilisé par la page de génération pour afficher le jour Algiers. */
export function receiptDate(): string {
  return algiersDate();
}

/** Codes seedés, réexportés pour éviter une duplication dans le contrôleur. */
export const RECEIPT_TYPE_CODES = PAYMENT_TYPE_CODES as readonly PaymentTypeCode[];
