import { z } from 'zod';
import { MEMBER_ROLES, PAYMENT_TYPE_CODES } from '../../domain/roles';

/**
 * Query params des rapports. Les tableaux arrivent en CSV (`?types=kata,kumite`)
 * mais Express peut aussi fournir des tableaux (`?types=kata&types=kumite`) :
 * les deux formes sont acceptées et normalisées ici.
 */
function csvPreprocess(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (Array.isArray(value)) {
    const items = value
      .flatMap((item) => (typeof item === 'string' ? item.split(',') : [item]))
      .map((item) => String(item).trim())
      .filter(Boolean);
    return items.length > 0 ? items : undefined;
  }
  if (typeof value === 'string') {
    const items = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
    return items.length > 0 ? items : undefined;
  }
  return value;
}

const booleanQuerySchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null || value === '') return false;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['true', '1', 'yes', 'oui'].includes(normalized)) return true;
      if (['false', '0', 'no', 'non'].includes(normalized)) return false;
    }
    return value;
  },
  z.boolean(),
);

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ requise.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

const paymentTypeCodesSchema = z.preprocess(
  csvPreprocess,
  z.array(z.enum(PAYMENT_TYPE_CODES)).min(1, 'Au moins un type est requis.').max(5).optional(),
);

const countryIdsSchema = z.preprocess(
  csvPreprocess,
  z.array(z.coerce.number().int().positive()).min(1, 'Au moins un pays est requis.').max(200).optional(),
);

const baseFinancialReportQuerySchema = z
  .object({
    payment_type_codes: paymentTypeCodesSchema,
    country_ids: countryIdsSchema,
    member_role: z.enum(MEMBER_ROLES).optional(),
    from_date: isoDateSchema.optional(),
    to_date: isoDateSchema.optional(),
    include_zero: booleanQuerySchema,
    include_details: booleanQuerySchema,
  })
  .strict();

const validPeriod = <T extends { from_date?: string; to_date?: string }>(value: T): boolean =>
  !value.from_date || !value.to_date || value.from_date <= value.to_date;

export const financialReportQuerySchema = baseFinancialReportQuerySchema.refine(validPeriod, {
  message: 'from_date doit être antérieure ou égale à to_date.',
  path: ['from_date'],
});

export const reportExportQuerySchema = baseFinancialReportQuerySchema
  .extend({ format: z.enum(['xlsx', 'pdf']) })
  .refine(validPeriod, {
    message: 'from_date doit être antérieure ou égale à to_date.',
    path: ['from_date'],
  });

export type FinancialReportQuery = z.infer<typeof financialReportQuerySchema>;
export type ReportExportQuery = z.infer<typeof reportExportQuerySchema>;
