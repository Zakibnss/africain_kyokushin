import { currentUser } from '../../middleware/auth';
import { logAudit } from '../../services/audit.service';
import { badRequest } from '../../types/errors';
import { asyncHandler } from '../../utils/asyncHandler';
import * as service from './accommodation.service';
import {
  assignSchema,
  assignBatchSchema,
  cancelAssignmentSchema,
  createBlockSchema,
  createRoomSchema,
  exportRoomsQuerySchema,
  listRoomsQuerySchema,
  memberLookupQuerySchema,
  occupancyQuerySchema,
  roomLookupQuerySchema,
  updateBlockSchema,
  updateRoomSchema,
} from './accommodation.schemas';

function paramString(value: unknown): string {
  return String(Array.isArray(value) ? value[0] ?? '' : value ?? '');
}

function numericParam(value: unknown): number {
  const raw = Number(paramString(value));
  if (!Number.isSafeInteger(raw) || raw <= 0) {
    throw badRequest('invalid_id', 'Identifiant invalide.');
  }
  return raw;
}

export const listBlocks = asyncHandler(async (_req, res) => {
  res.json({ data: await service.listBlocks() });
});

export const createBlock = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = createBlockSchema.parse(req.body);
  const block = await service.createBlock(input);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_block_created',
    entityTable: 'accommodation_blocks',
    entityId: String(block.id),
    details: { name: block.name },
  });
  res.status(201).json({ block });
});

export const updateBlock = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  const input = updateBlockSchema.parse(req.body);
  const block = await service.updateBlock(id, input);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_block_updated',
    entityTable: 'accommodation_blocks',
    entityId: String(id),
    details: Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value ?? null])),
  });
  res.json({ block });
});

export const deleteBlock = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  await service.deleteBlock(id);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_block_deleted',
    entityTable: 'accommodation_blocks',
    entityId: String(id),
  });
  res.json({ deleted: true });
});

export const listRooms = asyncHandler(async (req, res) => {
  const query = listRoomsQuerySchema.parse(req.query);
  res.json({ data: await service.listRooms(query) });
});

export const createRoom = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = createRoomSchema.parse(req.body);
  const room = await service.createRoom(input);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_room_created',
    entityTable: 'rooms',
    entityId: String(room.id),
    details: { block_id: input.block_id, room_number: input.room_number, capacity: input.capacity },
  });
  res.status(201).json({ room });
});

export const updateRoom = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  const input = updateRoomSchema.parse(req.body);
  const room = await service.updateRoom(id, input);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_room_updated',
    entityTable: 'rooms',
    entityId: String(id),
    details: Object.fromEntries(Object.entries(input).map(([key, value]) => [key, value ?? null])),
  });
  res.json({ room });
});

export const deleteRoom = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = numericParam(req.params.id);
  await service.deleteRoom(id);
  await logAudit({
    actorId: actor.id,
    action: 'accommodation_room_deleted',
    entityTable: 'rooms',
    entityId: String(id),
  });
  res.json({ deleted: true });
});

export const assignRoom = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = assignSchema.parse(req.body);
  const result = await service.assignMember(input, actor.id);
  await logAudit({
    actorId: actor.id,
    action: 'room_assigned',
    entityTable: 'room_assignments',
    entityId: result.assignment.id,
    details: {
      member_id: input.member_id,
      room_id: input.room_id,
      replaced: result.replaced_previous,
    },
  });
  res.status(201).json(result);
});

export const cancelAssignment = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const id = paramString(req.params.id);
  const input = cancelAssignmentSchema.parse(req.body ?? {});
  const assignment = await service.cancelAssignment(id, actor.id, input.reason);
  await logAudit({
    actorId: actor.id,
    action: 'room_assignment_cancelled',
    entityTable: 'room_assignments',
    entityId: id,
    details: { member_id: assignment.member_id, room_id: assignment.room_id, reason: input.reason ?? null },
  });
  res.json({ assignment });
});

export const getMemberAccommodation = asyncHandler(async (req, res) => {
  const { by } = memberLookupQuerySchema.parse(req.query);
  res.json(await service.getMemberAccommodation(paramString(req.params.memberId), by ?? 'uuid'));
});

export const getRoomByNumber = asyncHandler(async (req, res) => {
  const query = roomLookupQuerySchema.parse(req.query);
  res.json(await service.getRoomByNumber(query));
});

export const getOccupancy = asyncHandler(async (req, res) => {
  const query = occupancyQuerySchema.parse(req.query);
  res.json(await service.getOccupancy(query));
});

export const assignRoomBatch = asyncHandler(async (req, res) => {
  const actor = currentUser(req);
  const input = assignBatchSchema.parse(req.body);
  const result = await service.assignMembersBatch(input.room_id, input.member_ids, input.replace, actor.id);
  await logAudit({
    actorId: actor.id,
    action: 'room_assignment_batch',
    entityTable: 'room_assignments',
    entityId: String(input.room_id),
    details: {
      room_id: input.room_id,
      member_count: input.member_ids.length,
      succeeded: result.succeeded.length,
      failed_count: result.failed.length,
    },
  });
  res.json({ succeeded: result.succeeded, failed: result.failed });
});

export const exportRooms = asyncHandler(async (req, res) => {
  const query = exportRoomsQuerySchema.parse(req.query);
  const buffer = await service.exportRoomsAsXlsx(query.block_id);
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  res.setHeader('Content-Disposition', `attachment; filename="etat-hebergement-${date}.xlsx"`);
  res.send(buffer);
});
