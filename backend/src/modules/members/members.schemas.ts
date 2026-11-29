import { z } from 'zod';
import { MEMBER_ROLES } from '../../domain/roles';

const memberIdSchema = z.string().trim().min(1, 'ID requis.').max(100, 'ID trop long.');
const nameSchema = z.string().trim().min(1, 'Nom requis.').max(120, 'Nom trop long.');
const countryIdSchema = z.coerce.number().int().positive('Pays invalide.');

export const createMemberSchema = z
  .object({
    member_id: memberIdSchema,
    first_name: nameSchema,
    last_name: nameSchema,
    country_id: countryIdSchema,
    role: z.enum(MEMBER_ROLES),
  })
  .strict();

export const updateMemberSchema = z
  .object({
    first_name: nameSchema.optional(),
    last_name: nameSchema.optional(),
    country_id: countryIdSchema.optional(),
    role: z.enum(MEMBER_ROLES).optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Au moins un champ à mettre à jour est requis.',
  });

/** Accepte `?ids=a,b` et `?ids=a&ids=b`. */
const idsSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === '') return undefined;
    const raw = Array.isArray(value) ? value : [value];
    const ids = raw
      .flatMap((item) => (typeof item === 'string' ? item.split(',') : []))
      .map((item) => item.trim())
      .filter(Boolean);
    return ids.length > 0 ? ids : undefined;
  },
  z.array(z.uuid()).max(2000).optional(),
);

/** `?unassigned=true` (ou 1/oui) filtre les membres sans affectation active. */
const unassignedSchema = z.preprocess(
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

export const memberListQuerySchema = z.object({
  country_id: countryIdSchema.optional(),
  role: z.enum(MEMBER_ROLES).optional(),
  search: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  page_size: z.coerce.number().int().min(1).max(200).default(50),
  ids: idsSchema,
  unassigned: unassignedSchema,
});

export const memberByIdQuerySchema = z.object({
  by: z.enum(['member_id', 'uuid']).optional(),
});

export const importConfirmBodySchema = z.object({
  preview_token: z.string().trim().min(1, 'Jeton de prévisualisation requis.'),
});

export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type MemberListQuery = z.infer<typeof memberListQuerySchema>;
