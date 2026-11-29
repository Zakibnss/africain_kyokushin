import { z } from 'zod';
import { MEAL_TYPES, MEMBER_ROLES } from '../../domain/roles';

/** Date strictement AAAA-MM-JJ, avec une vraie date calendaire (pas 2026-02-30). */
export const cateringDateSchema = z.string().trim().refine(
  (value) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  },
  'Date invalide : utilisez le format AAAA-MM-JJ.',
);

const memberCodeSchema = z.string().trim().min(1, 'Code participant requis.').max(100, 'Code trop long.');
const mealSchema = z.enum(MEAL_TYPES);
const notesSchema = z.string().trim().max(1000, 'Notes trop longues.').optional();

/** Un et un seul identifiant : UUID interne OU code fonctionnel KYO-XXX. */
export const validateMealSchema = z
  .object({
    member_id: z.uuid('UUID membre invalide.').optional(),
    member_code: memberCodeSchema.optional(),
    meal_date: cateringDateSchema,
    meal: mealSchema,
    notes: notesSchema,
  })
  .strict()
  .refine((value) => (value.member_id === undefined) !== (value.member_code === undefined), {
    message: 'Fournissez exactement member_id OU member_code.',
    path: ['member_id'],
  });

export const statusQuerySchema = z
  .object({
    member_id: z.uuid('UUID membre invalide.').optional(),
    member_code: memberCodeSchema.optional(),
    meal_date: cateringDateSchema,
    meal: mealSchema,
  })
  .refine((value) => (value.member_id === undefined) !== (value.member_code === undefined), {
    message: 'Fournissez exactement member_id OU member_code.',
    path: ['member_id'],
  });

export const reportsQuerySchema = z.object({
  date: cateringDateSchema,
  meal: mealSchema.optional(),
  role: z.enum(MEMBER_ROLES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
});

export const historyQuerySchema = z
  .object({
    member_id: z.uuid('UUID membre invalide.').optional(),
    member_code: memberCodeSchema.optional(),
    from_date: cateringDateSchema.optional(),
    to_date: cateringDateSchema.optional(),
  })
  .refine((value) => (value.member_id === undefined) !== (value.member_code === undefined), {
    message: 'Fournissez exactement member_id OU member_code.',
    path: ['member_id'],
  });

export const exportQuerySchema = z.object({
  date: cateringDateSchema,
  meal: mealSchema,
});

export type ValidateMealInput = z.infer<typeof validateMealSchema>;
export type StatusQuery = z.infer<typeof statusQuerySchema>;
export type ReportsQuery = z.infer<typeof reportsQuerySchema>;
export type HistoryQuery = z.infer<typeof historyQuerySchema>;
export type ExportQuery = z.infer<typeof exportQuerySchema>;
