import { z } from 'zod';
import { PAYMENT_TYPE_CODES } from '../../domain/roles';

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

const uuidSchema = z.uuid('UUID invalide.');
const paymentTypeCodesSchema = z.array(z.enum(PAYMENT_TYPE_CODES)).min(1, 'Au moins un type est requis.').max(5);
const notesSchema = z.string().trim().max(1000, 'Notes trop longues.').optional();

export const generateIndividualSchema = z
  .object({
    member_id: uuidSchema.optional(),
    member_code: z.string().trim().min(1, 'Identifiant participant requis.').max(50).optional(),
    payment_type_codes: paymentTypeCodesSchema,
    transaction_ids: z.array(uuidSchema).min(1).max(50).optional(),
    notes: notesSchema,
  })
  .strict()
  .refine((value) => Boolean(value.member_id) !== Boolean(value.member_code), {
    message: 'Fournir member_id OU member_code.',
    path: ['member_id'],
  })
  .refine((value) => new Set(value.payment_type_codes).size === value.payment_type_codes.length, {
    message: 'payment_type_codes contient des doublons.',
    path: ['payment_type_codes'],
  })
  .refine((value) => !value.transaction_ids || new Set(value.transaction_ids).size === value.transaction_ids.length, {
    message: 'transaction_ids contient des doublons.',
    path: ['transaction_ids'],
  });

export const generateCollectiveSchema = z
  .object({
    transaction_id: uuidSchema,
    scope: z.enum(['global', 'per_member', 'both']),
    notes: notesSchema,
  })
  .strict();

export const reissueQuerySchema = z.object({ reissue: booleanQuerySchema });

export const listReceiptsQuerySchema = z.object({
  member_id: uuidSchema.optional(),
  member_code: z.string().trim().max(50).optional(),
  transaction_id: uuidSchema.optional(),
  status: z.enum(['issued', 'cancelled']).optional(),
  from_date: isoDateSchema.optional(),
  to_date: isoDateSchema.optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

export const cancelReceiptSchema = z
  .object({
    reason: z.string().trim().min(10, 'Le motif doit contenir au moins 10 caractères.').max(1000),
  })
  .strict();

export const downloadArchiveSchema = z
  .object({
    receipt_ids: z.array(uuidSchema).min(1, 'Au moins un reçu est requis.').max(200),
  })
  .strict()
  .refine((value) => new Set(value.receipt_ids).size === value.receipt_ids.length, {
    message: 'receipt_ids contient des doublons.',
    path: ['receipt_ids'],
  });

export type GenerateIndividualInput = z.infer<typeof generateIndividualSchema>;
export type GenerateCollectiveInput = z.infer<typeof generateCollectiveSchema>;
export type ListReceiptsQuery = z.infer<typeof listReceiptsQuerySchema>;
export type CancelReceiptInput = z.infer<typeof cancelReceiptSchema>;
