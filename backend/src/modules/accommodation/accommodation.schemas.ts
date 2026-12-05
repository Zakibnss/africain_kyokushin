import { z } from 'zod';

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

const positiveIdSchema = z.coerce.number().int().positive('Identifiant invalide.');
const nameSchema = z.string().trim().min(1, 'Nom requis.').max(120, 'Nom trop long.');
const descriptionSchema = z.string().trim().max(500, 'Description trop longue.').optional();
const roomNumberSchema = z
  .string()
  .trim()
  .min(1, 'Numéro de chambre requis.')
  .max(50, 'Numéro de chambre trop long.');
const notesSchema = z.string().trim().max(1000, 'Notes trop longues.').optional();

export const createBlockSchema = z
  .object({ name: nameSchema, description: descriptionSchema })
  .strict();

export const updateBlockSchema = z
  .object({ name: nameSchema.optional(), description: descriptionSchema })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Au moins un champ à mettre à jour est requis.',
  });

export const listRoomsQuerySchema = z.object({
  block_id: positiveIdSchema.optional(),
  search: z.string().trim().max(100).optional(),
  has_free_beds: booleanQuerySchema,
  include: z.enum(['residents']).optional(),
});

export const createRoomSchema = z
  .object({
    block_id: positiveIdSchema,
    room_number: roomNumberSchema,
    capacity: z.coerce.number().int().min(1, 'Capacité minimale : 1.').max(20, 'Capacité maximale : 20.'),
  })
  .strict();

export const updateRoomSchema = z
  .object({
    room_number: roomNumberSchema.optional(),
    capacity: z.coerce.number().int().min(1, 'Capacité minimale : 1.').max(20, 'Capacité maximale : 20.').optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Au moins un champ à mettre à jour est requis.',
  });

export const assignSchema = z
  .object({
    member_id: z.uuid('UUID membre invalide.'),
    room_id: positiveIdSchema,
    replace: z.boolean().default(false),
    notes: notesSchema,
  })
  .strict();

export const assignBatchSchema = z
  .object({
    room_id: positiveIdSchema,
    member_ids: z.array(z.uuid('UUID membre invalide.')).nonempty('Au moins un identifiant membre est requis.'),
    replace: z.boolean().default(false),
  })
  .strict();

export const cancelAssignmentSchema = z.object({ reason: notesSchema }).strict();

export const memberLookupQuerySchema = z.object({
  by: z.enum(['member_id', 'uuid']).optional(),
});

export const roomLookupQuerySchema = z.object({
  block_id: positiveIdSchema,
  room_number: roomNumberSchema,
  include_history: booleanQuerySchema,
});

export const occupancyQuerySchema = z.object({
  block_id: positiveIdSchema.optional(),
});

export const exportRoomsQuerySchema = z.object({
  block_id: positiveIdSchema.optional(),
});

export type CreateBlockInput = z.infer<typeof createBlockSchema>;
export type UpdateBlockInput = z.infer<typeof updateBlockSchema>;
export type ListRoomsQuery = z.infer<typeof listRoomsQuerySchema>;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;
export type AssignInput = z.infer<typeof assignSchema>;
export type CancelAssignmentInput = z.infer<typeof cancelAssignmentSchema>;
export type RoomLookupQuery = z.infer<typeof roomLookupQuerySchema>;
export type OccupancyQuery = z.infer<typeof occupancyQuerySchema>;
