import { z } from 'zod';

const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date au format AAAA-MM-JJ requise.')
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Date invalide.');

export const accountingDashboardQuerySchema = z
  .object({
    period: z.enum(['today', 'week', 'month', 'all']).optional(),
    from_date: isoDateSchema.optional(),
    to_date: isoDateSchema.optional(),
  })
  .strict()
  .refine(
    (value) => !value.from_date || !value.to_date || value.from_date <= value.to_date,
    {
      message: 'from_date doit être antérieure ou égale à to_date.',
      path: ['from_date'],
    },
  );

export type AccountingDashboardQuery = z.infer<typeof accountingDashboardQuerySchema>;
