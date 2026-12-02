import { z } from 'zod';
import { MEMBER_ROLES, PAYMENT_TYPE_CODES } from '../../domain/roles';

/** Accepte `?flag=true|false|1|0|yes|no` sans transformer "false" en true. */
const booleanQuerySchema = z.preprocess(
  (value) => {
    if (value === undefined || value === '') return undefined;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'oui'].includes(normalized)) return true;
      if (['false', '0', 'no', 'non'].includes(normalized)) return false;
    }
    return value;
  },
  z.boolean().optional(),
);

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ requise.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

const positiveIdSchema = z.coerce.number().int().positive('Identifiant invalide.');
const paymentTypeCodeSchema = z.enum(PAYMENT_TYPE_CODES);
const memberRoleSchema = z.enum(MEMBER_ROLES);
const currencySchema = z.enum(['DZD', 'EUR']);
const memberCodeSchema = z.string().trim().min(1, 'Identifiant participant requis.').max(50);
const notesSchema = z.string().trim().max(1000, 'Notes trop longues.').optional();
const paymentMethodSchema = z.string().trim().min(1).max(50).optional();
const externalReferenceSchema = z.string().trim().max(120, 'Référence trop longue.').optional();

export const listRatesQuerySchema = z.object({
  payment_type_code: paymentTypeCodeSchema.optional(),
  country_id: positiveIdSchema.optional(),
  member_role: memberRoleSchema.optional(),
  active: booleanQuerySchema,
});

export const createRateSchema = z
  .object({
    payment_type_code: paymentTypeCodeSchema,
    country_id: positiveIdSchema.nullable().optional(),
    member_role: memberRoleSchema.nullable().optional(),
    amount: z.number().finite().positive('Le montant doit être supérieur à 0.').max(100_000_000),
    currency: currencySchema.default('DZD'),
    valid_from: isoDateSchema.optional(),
    valid_to: isoDateSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => value.valid_to === null || value.valid_to === undefined ||
      value.valid_from === undefined || value.valid_to >= value.valid_from,
  { message: 'valid_to doit être postérieure ou égale à valid_from.', path: ['valid_to'] });

export const updateRateSchema = z
  .object({
    amount: z.number().finite().positive('Le montant doit être supérieur à 0.').max(100_000_000).optional(),
    currency: currencySchema.optional(),
    valid_from: isoDateSchema.optional(),
    valid_to: isoDateSchema.nullable().optional(),
    active: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Au moins un champ à mettre à jour est requis.',
  });

export const individualPaymentSchema = z
  .object({
    member_id: z.uuid('UUID membre invalide.').optional(),
    member_code: memberCodeSchema.optional(),
    payment_type_code: paymentTypeCodeSchema,
    amount: z
      .number()
      .finite()
      .positive('Le montant doit être supérieur à 0.')
      .max(100_000_000, 'Montant maximum dépassé.'),
    payment_method: paymentMethodSchema,
    external_reference: externalReferenceSchema,
    notes: notesSchema,
    override_already_paid: z.boolean().default(false),
  })
  .strict()
  .refine((value) => Boolean(value.member_id) !== Boolean(value.member_code), {
    message: 'Fournir member_id OU member_code.',
    path: ['member_id'],
  });

export const collectivePaymentSchema = z
  .object({
    payment_type_code: paymentTypeCodeSchema,
    country_id: positiveIdSchema,
    member_ids: z
      .array(z.uuid('UUID membre invalide.'))
      .min(1, 'Au moins un membre est requis.')
      .max(500, '500 membres maximum par paiement collectif.'),
    price_per_person: z
      .number()
      .finite()
      .positive('Le prix par personne doit être supérieur à 0.')
      .max(10_000_000, 'Prix par personne maximum dépassé.'),
    payment_method: paymentMethodSchema,
    external_reference: externalReferenceSchema,
    notes: notesSchema,
    exclude_already_paid: z.boolean().default(true),
    override_confirmed: z.boolean().default(false),
  })
  .strict()
  .refine(
    (value) =>
      value.exclude_already_paid === true ||
      (value.override_confirmed === true && (value.notes?.trim().length ?? 0) > 0),
    {
      message: 'Inclure des membres déjà payés exige override_confirmed=true et des notes non vides.',
      path: ['override_confirmed'],
    },
  );

export const memberHistoryQuerySchema = z.object({
  by: z.enum(['member_id', 'uuid']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

const paymentTypeCodesQuerySchema = z.preprocess(
  (value) => {
    if (typeof value === 'string') {
      return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
    return value;
  },
  z.array(paymentTypeCodeSchema).optional(),
);

export const paymentStatusQuerySchema = z.object({
  country_id: positiveIdSchema.optional(),
  role: memberRoleSchema.optional(),
  search: z.string().trim().max(100).optional(),
  status_filter: z.enum(['all', 'none', 'partial', 'paid']).default('all'),
  payment_type_codes: paymentTypeCodesQuerySchema,
  summary: booleanQuerySchema,
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

export const cancelPaymentSchema = z
  .object({
    reason: z.string().trim().min(10, 'Le motif doit contenir au moins 10 caractères.').max(1000),
  })
  .strict();

export type ListRatesQuery = z.infer<typeof listRatesQuerySchema>;
export type CreateRateInput = z.infer<typeof createRateSchema>;
export type UpdateRateInput = z.infer<typeof updateRateSchema>;
export type IndividualPaymentInput = z.infer<typeof individualPaymentSchema>;
export type CollectivePaymentInput = z.infer<typeof collectivePaymentSchema>;
export type MemberHistoryQuery = z.infer<typeof memberHistoryQuerySchema>;
export type PaymentStatusQuery = z.infer<typeof paymentStatusQuerySchema>;
export type CancelPaymentInput = z.infer<typeof cancelPaymentSchema>;
