import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { badRequest } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import * as rates from './payment-rates.service';
import * as service from './payments.service';
import {
  cancelPaymentSchema,
  collectivePaymentSchema,
  createRateSchema,
  individualPaymentSchema,
  listRatesQuerySchema,
  memberHistoryQuerySchema,
  paymentStatusQuerySchema,
  updateRateSchema,
} from './payments.schemas';

function numericParam(value: unknown): number {
  const raw = Number(Array.isArray(value) ? value[0] : value);
  if (!Number.isSafeInteger(raw) || raw <= 0) {
    throw badRequest('invalid_id', 'Identifiant invalide.');
  }
  return raw;
}

function uuidParam(value: unknown, label = 'Transaction'): string {
  const raw = String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw)) {
    throw badRequest('invalid_id', `${label} : UUID invalide.`);
  }
  return raw;
}

export const listTypes = asyncHandler(async (_req, res) => {
  res.json({ data: await service.listPaymentTypes() });
});

export const listRates = asyncHandler(async (req, res) => {
  res.json({ data: await rates.listRates(listRatesQuerySchema.parse(req.query)) });
});

export const createRate = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = createRateSchema.parse(req.body);
  const rate = await rates.createRate(input);
  await logAudit({
    actorId: actor.id,
    action: 'payment_rate_created',
    entityTable: 'payment_rates',
    entityId: String(rate.id),
    details: {
      payment_type_code: input.payment_type_code,
      country_id: input.country_id ?? null,
      member_role: input.member_role ?? null,
      amount: input.amount,
      currency: rate.currency,
      valid_from: rate.valid_from,
      valid_to: rate.valid_to,
    },
  });
  res.status(201).json({ rate });
});

export const updateRate = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  const input = updateRateSchema.parse(req.body);
  const rate = await rates.updateRate(id, input);
  await logAudit({
    actorId: actor.id,
    action: 'payment_rate_updated',
    entityTable: 'payment_rates',
    entityId: String(id),
    details: Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value ?? null])),
  });
  res.json({ rate });
});

export const deactivateRate = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  const rate = await rates.deactivateRate(id);
  await logAudit({
    actorId: actor.id,
    action: 'payment_rate_deactivated',
    entityTable: 'payment_rates',
    entityId: String(id),
    details: {
      payment_type_code: rate.payment_type.code,
      country_id: rate.country?.id ?? null,
      member_role: rate.member_role,
      amount: rate.amount,
    },
  });
  res.json({ rate });
});

export const createIndividual = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = individualPaymentSchema.parse(req.body);
  const result = await service.createIndividual(input, { id: actor.id, roles: actor.roles });
  await logAudit(result.audit);
  res.status(201).json(result.response);
});

export const createCollective = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = collectivePaymentSchema.parse(req.body);
  const result = await service.createCollective(input, { id: actor.id, roles: actor.roles });
  await logAudit(result.audit);
  for (const audit of result.audits ?? []) await logAudit(audit);
  res.status(201).json(result.response);
});

export const getMemberHistory = asyncHandler(async (req, res) => {
  const query = memberHistoryQuerySchema.parse(req.query);
  const value = String(Array.isArray(req.params.memberId) ? req.params.memberId[0] ?? '' : req.params.memberId ?? '');
  if (!value) throw badRequest('invalid_id', 'Identifiant membre requis.');
  res.json(await service.getMemberHistory(value, query));
});

export const getTransaction = asyncHandler(async (req, res) => {
  res.json(await service.getTransaction(uuidParam(req.params.id)));
});

export const cancelTransaction = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = uuidParam(req.params.id);
  const input = cancelPaymentSchema.parse(req.body);
  const result = await service.cancelTransaction(id, input, actor.id);
  await logAudit(result.audit);
  res.json(result.response);
});

export const getStatus = asyncHandler(async (req, res) => {
  res.json(await service.getPaymentStatus(paymentStatusQuerySchema.parse(req.query)));
});
