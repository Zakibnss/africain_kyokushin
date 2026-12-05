import * as XLSX from 'xlsx';
import type { MemberRole } from '../../domain/roles';
import { withTransaction } from '../../services/db';
import { supabaseAdmin } from '../../services/supabaseAdmin';
import { AppError, conflict, notFound } from '../../types/errors';
import type {
  AssignInput,
  ListRoomsQuery,
  OccupancyQuery,
  RoomLookupQuery,
  UpdateBlockInput,
  UpdateRoomInput,
} from './accommodation.schemas';

/**
 * Toutes les écritures de ce module passent par `supabaseAdmin`, SAUF
 * `assignMember` qui utilise `pg` (une seule transaction multi-requêtes).
 * Les lectures sont volontairement décomposées en requêtes simples : aucun
 * client Supabase n'est exposé au frontend.
 */

interface DbError {
  message: string;
  code?: string;
}

interface BlockRow {
  id: number;
  name: string;
  description: string | null;
  created_at: string;
}

interface RoomRow {
  id: number;
  block_id: number;
  room_number: string;
  capacity: number;
  created_at?: string;
}

interface AssignmentRow {
  id: string;
  room_id: number;
  member_id: string;
  status: 'active' | 'cancelled';
  assigned_at: string;
  assigned_by: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  notes: string | null;
}

interface MemberRow {
  id: string;
  member_id: string;
  first_name: string;
  last_name: string;
  country_id: number | null;
  role: MemberRole;
  created_at?: string;
}

interface CountryRow {
  id: number;
  name: string;
  iso2: string;
}

interface ProfileRow {
  user_id: string;
  display_name: string | null;
}

interface ActiveAssignmentLockRow {
  id: string;
  room_id: string;
  notes: string | null;
  room_number: string;
  block_id: string;
  block_name: string;
}

export interface CountryDTO {
  id: number;
  name: string;
  iso2: string;
}

export interface BlockRefDTO {
  id: number;
  name: string;
}

export interface BlockDTO extends BlockRefDTO {
  description: string | null;
  rooms_count: number;
  total_capacity: number;
  occupied_beds: number;
  free_beds: number;
  created_at: string;
}

export interface ResidentDTO {
  assignment_id: string;
  member_uuid: string;
  member_id: string;
  first_name: string;
  last_name: string;
  assigned_at: string;
  country?: CountryDTO | null;
  role?: MemberRole;
}

export interface RoomDTO {
  id: number;
  block: BlockRefDTO;
  room_number: string;
  capacity: number;
  occupied: number;
  free: number;
  is_full: boolean;
  /** Historique d'affectations (actuelles ou passées) : suppression interdite. */
  has_assignments: boolean;
  residents?: ResidentDTO[];
}

export interface AssignmentDTO {
  id: string;
  room_id: number;
  member_id: string;
  status: 'active' | 'cancelled';
  assigned_at: string;
  assigned_by?: { display_name: string } | null;
  cancelled_at: string | null;
  notes: string | null;
}

export interface AssignResult {
  assignment: AssignmentDTO;
  replaced_previous: boolean;
}

export interface MemberAccommodationDTO {
  member: {
    uuid: string;
    member_id: string;
    first_name: string;
    last_name: string;
    country: CountryDTO | null;
    role: MemberRole;
  };
  current: {
    id: string;
    block: BlockRefDTO;
    room: { id: number; room_number: string; capacity: number };
    assigned_at: string;
    assigned_by: { display_name: string } | null;
  } | null;
  history: Array<{
    id: string;
    block: BlockRefDTO | null;
    room: { id: number; room_number: string; capacity: number } | null;
    status: 'active' | 'cancelled';
    assigned_at: string;
    cancelled_at: string | null;
    notes: string | null;
  }>;
}

export interface RoomHistoryDTO {
  id: string;
  member_uuid: string;
  member_id: string;
  first_name: string;
  last_name: string;
  status: 'active' | 'cancelled';
  assigned_at: string;
  cancelled_at: string | null;
  notes: string | null;
}

export interface RoomDetailDTO {
  room: {
    id: number;
    block: BlockRefDTO;
    room_number: string;
    capacity: number;
    occupied: number;
    free: number;
  };
  residents: ResidentDTO[];
  history?: RoomHistoryDTO[];
}

export interface OccupancyDTO {
  total_blocks: number;
  total_rooms: number;
  total_capacity: number;
  total_occupied: number;
  total_free: number;
  by_block: Array<{
    block: BlockRefDTO;
    rooms_count: number;
    capacity: number;
    occupied: number;
    free: number;
    /** Ratio 0..1 (1 = plein). */
    fill_rate: number;
  }>;
  unassigned_members_count: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function failDatabase(error: DbError): never {
  throw new AppError(500, 'database_error', error.message);
}

function unwrap<T>(result: { data: T | null; error: DbError | null }): T {
  if (result.error) failDatabase(result.error);
  return result.data as T;
}

function unwrapList<T>(result: { data: T[] | null; error: DbError | null }): T[] {
  if (result.error) failDatabase(result.error);
  return result.data ?? [];
}

function isUniqueViolation(error: DbError | null): boolean {
  return error?.code === '23505';
}

function asNumber(value: string | number | null | undefined): number {
  return Number(value ?? 0);
}

function asIso(value: string | Date): string {
  return new Date(value).toISOString();
}

function appendNote(previous: string | null, addition: string): string {
  if (!addition) return previous ?? '';
  if (!previous || previous.trim() === '') return addition;
  return `${previous} | ${addition}`;
}

async function fetchBlocks(): Promise<BlockRow[]> {
  return unwrapList<BlockRow>(
    await supabaseAdmin
      .from('accommodation_blocks')
      .select('id, name, description, created_at')
      .order('name', { ascending: true }),
  );
}

async function fetchRooms(): Promise<RoomRow[]> {
  return unwrapList<RoomRow>(
    await supabaseAdmin
      .from('rooms')
      .select('id, block_id, room_number, capacity, created_at')
      .order('room_number', { ascending: true }),
  );
}

async function fetchAssignments(): Promise<AssignmentRow[]> {
  return unwrapList<AssignmentRow>(
    await supabaseAdmin
      .from('room_assignments')
      .select(
        'id, room_id, member_id, status, assigned_at, assigned_by, cancelled_at, cancelled_by, notes',
      )
      .order('assigned_at', { ascending: false }),
  );
}

async function fetchMembers(): Promise<MemberRow[]> {
  return unwrapList<MemberRow>(
    await supabaseAdmin
      .from('members')
      .select('id, member_id, first_name, last_name, country_id, role, created_at'),
  );
}

async function fetchCountries(): Promise<CountryRow[]> {
  return unwrapList<CountryRow>(await supabaseAdmin.from('countries').select('id, name, iso2'));
}

async function fetchProfiles(): Promise<ProfileRow[]> {
  return unwrapList<ProfileRow>(
    await supabaseAdmin.from('profiles').select('user_id, display_name'),
  );
}

async function getBlockRowOr404(id: number): Promise<BlockRow> {
  const block = unwrap<BlockRow | null>(
    await supabaseAdmin
      .from('accommodation_blocks')
      .select('id, name, description, created_at')
      .eq('id', id)
      .maybeSingle(),
  );
  if (!block) throw notFound('block_not_found', 'Bloc introuvable.');
  return block;
}

async function getRoomRowOr404(id: number): Promise<RoomRow> {
  const room = unwrap<RoomRow | null>(
    await supabaseAdmin
      .from('rooms')
      .select('id, block_id, room_number, capacity')
      .eq('id', id)
      .maybeSingle(),
  );
  if (!room) throw notFound('room_not_found', 'Chambre introuvable.');
  return room;
}

function countryDto(country: CountryRow | undefined): CountryDTO | null {
  if (!country) return null;
  return { id: asNumber(country.id), name: country.name, iso2: String(country.iso2).trim() };
}

function residentDto(
  assignment: AssignmentRow,
  membersById: Map<string, MemberRow>,
  countriesById: Map<number, CountryRow>,
  withDetails: boolean,
): ResidentDTO {
  const member = membersById.get(assignment.member_id);
  const resident: ResidentDTO = {
    assignment_id: assignment.id,
    member_uuid: assignment.member_id,
    member_id: member?.member_id ?? '',
    first_name: member?.first_name ?? '',
    last_name: member?.last_name ?? '',
    assigned_at: asIso(assignment.assigned_at),
  };
  if (withDetails) {
    resident.country = countryDto(
      member?.country_id === null || member?.country_id === undefined
        ? undefined
        : countriesById.get(asNumber(member.country_id)),
    );
    resident.role = member?.role;
  }
  return resident;
}

function buildBlockDtos(
  blocks: BlockRow[],
  rooms: RoomRow[],
  assignments: AssignmentRow[],
): BlockDTO[] {
  const active = assignments.filter((row) => row.status === 'active');
  return blocks.map((block) => {
    const blockRooms = rooms.filter((room) => asNumber(room.block_id) === asNumber(block.id));
    const roomIds = new Set(blockRooms.map((room) => asNumber(room.id)));
    const capacity = blockRooms.reduce((sum, room) => sum + asNumber(room.capacity), 0);
    const occupied = active.filter((row) => roomIds.has(asNumber(row.room_id))).length;
    return {
      id: asNumber(block.id),
      name: block.name,
      description: block.description,
      rooms_count: blockRooms.length,
      total_capacity: capacity,
      occupied_beds: occupied,
      free_beds: capacity - occupied,
      created_at: asIso(block.created_at),
    };
  });
}

function buildRoomDtos(
  rooms: RoomRow[],
  blocksById: Map<number, BlockRow>,
  assignments: AssignmentRow[],
  membersById: Map<string, MemberRow>,
  countriesById: Map<number, CountryRow>,
  includeResidents: boolean,
): RoomDTO[] {
  const activeByRoom = new Map<number, AssignmentRow[]>();
  const allByRoom = new Map<number, AssignmentRow[]>();
  for (const row of assignments) {
    const all = allByRoom.get(asNumber(row.room_id)) ?? [];
    all.push(row);
    allByRoom.set(asNumber(row.room_id), all);
    if (row.status !== 'active') continue;
    const list = activeByRoom.get(asNumber(row.room_id)) ?? [];
    list.push(row);
    activeByRoom.set(asNumber(row.room_id), list);
  }

  return rooms
    .map((room) => {
      const block = blocksById.get(asNumber(room.block_id));
      const active = activeByRoom.get(asNumber(room.id)) ?? [];
      const capacity = asNumber(room.capacity);
      const dto: RoomDTO = {
        id: asNumber(room.id),
        block: { id: asNumber(room.block_id), name: block?.name ?? '' },
        room_number: room.room_number,
        capacity,
        occupied: active.length,
        free: Math.max(0, capacity - active.length),
        is_full: active.length >= capacity,
        has_assignments: (allByRoom.get(asNumber(room.id)) ?? []).length > 0,
      };
      if (includeResidents) {
        dto.residents = active
          .slice()
          .sort((a, b) => asIso(a.assigned_at).localeCompare(asIso(b.assigned_at)))
          .map((row) => residentDto(row, membersById, countriesById, true));
      }
      return dto;
    })
    .sort(
      (a, b) =>
        a.block.name.localeCompare(b.block.name, 'fr') ||
        a.room_number.localeCompare(b.room_number, 'fr', { numeric: true }),
    );
}

/** 1. Blocs avec compteurs. */
export async function listBlocks(): Promise<BlockDTO[]> {
  const [blocks, rooms, assignments] = await Promise.all([
    fetchBlocks(),
    fetchRooms(),
    fetchAssignments(),
  ]);
  return buildBlockDtos(blocks, rooms, assignments);
}

/** 2. Création d'un bloc. */
export async function createBlock(input: { name: string; description?: string }): Promise<BlockDTO> {
  const { data, error } = await supabaseAdmin
    .from('accommodation_blocks')
    .insert({ name: input.name, description: input.description ?? null })
    .select('id, name, description, created_at')
    .single();
  if (error) {
    if (isUniqueViolation(error)) throw conflict('block_exists', 'Ce nom de bloc existe déjà.');
    failDatabase(error);
  }
  const row = data as BlockRow;
  return {
    id: asNumber(row.id),
    name: row.name,
    description: row.description,
    rooms_count: 0,
    total_capacity: 0,
    occupied_beds: 0,
    free_beds: 0,
    created_at: asIso(row.created_at),
  };
}

/** 3. Mise à jour d'un bloc. */
export async function updateBlock(
  id: number,
  input: UpdateBlockInput,
): Promise<BlockDTO> {
  await getBlockRowOr404(id);
  const patch: Record<string, string | null> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description || null;

  const { data, error } = await supabaseAdmin
    .from('accommodation_blocks')
    .update(patch)
    .eq('id', id)
    .select('id, name, description, created_at')
    .single();
  if (error) {
    if (isUniqueViolation(error)) throw conflict('block_exists', 'Ce nom de bloc existe déjà.');
    failDatabase(error);
  }
  const updated = data as BlockRow;
  const [blocks, rooms, assignments] = await Promise.all([
    fetchBlocks(),
    fetchRooms(),
    fetchAssignments(),
  ]);
  const dto = buildBlockDtos(blocks, rooms, assignments).find((item) => item.id === id);
  if (dto) return dto;
  return {
    id: asNumber(updated.id),
    name: updated.name,
    description: updated.description,
    rooms_count: 0,
    total_capacity: 0,
    occupied_beds: 0,
    free_beds: 0,
    created_at: asIso(updated.created_at),
  };
}

/** 4. Suppression physique d'un bloc vide (jamais avec chambre). */
export async function deleteBlock(id: number): Promise<void> {
  await getBlockRowOr404(id);
  const rooms = await fetchRooms();
  if (rooms.some((room) => asNumber(room.block_id) === id)) {
    throw conflict('block_has_rooms', 'Supprimez d’abord les chambres de ce bloc.');
  }
  const { error } = await supabaseAdmin.from('accommodation_blocks').delete().eq('id', id);
  if (error) failDatabase(error);
}

/** 1. Liste des chambres (résidents optionnels). */
export async function listRooms(query: ListRoomsQuery): Promise<RoomDTO[]> {
  const allBlocks = await fetchBlocks();
  if (query.block_id !== undefined && !allBlocks.some((b) => asNumber(b.id) === query.block_id)) {
    throw notFound('block_not_found', 'Bloc introuvable.');
  }
  const blocks = allBlocks.filter(
    (block) => query.block_id === undefined || asNumber(block.id) === query.block_id,
  );
  const blocksById = new Map(blocks.map((block) => [asNumber(block.id), block]));

  let rooms = (await fetchRooms()).filter((room) => blocksById.has(asNumber(room.block_id)));
  if (query.search) {
    const needle = query.search.toLowerCase();
    rooms = rooms.filter((room) => room.room_number.toLowerCase().includes(needle));
  }

  const includeResidents = query.include === 'residents';
  const [assignments, members, countries] = await Promise.all([
    fetchAssignments(),
    includeResidents ? fetchMembers() : Promise.resolve([] as MemberRow[]),
    includeResidents ? fetchCountries() : Promise.resolve([] as CountryRow[]),
  ]);
  const membersById = new Map(members.map((member) => [member.id, member]));
  const countriesById = new Map(countries.map((country) => [asNumber(country.id), country]));

  let dtos = buildRoomDtos(
    rooms,
    blocksById,
    assignments,
    membersById,
    countriesById,
    includeResidents,
  );
  if (query.has_free_beds === true) dtos = dtos.filter((room) => room.free > 0);
  if (query.has_free_beds === false) dtos = dtos.filter((room) => room.free === 0);
  return dtos;
}

/** 2. Création d'une chambre. */
export async function createRoom(input: {
  block_id: number;
  room_number: string;
  capacity: number;
}): Promise<RoomDTO> {
  await getBlockRowOr404(input.block_id);
  const { data, error } = await supabaseAdmin
    .from('rooms')
    .insert({
      block_id: input.block_id,
      room_number: input.room_number,
      capacity: input.capacity,
    })
    .select('id, block_id, room_number, capacity')
    .single();
  if (error) {
    if (isUniqueViolation(error)) {
      throw conflict('room_exists', 'Ce numéro de chambre existe déjà dans ce bloc.');
    }
    failDatabase(error);
  }
  const room = data as RoomRow;
  const block = await getBlockRowOr404(input.block_id);
  return {
    id: asNumber(room.id),
    block: { id: asNumber(block.id), name: block.name },
    room_number: room.room_number,
    capacity: asNumber(room.capacity),
    occupied: 0,
    free: asNumber(room.capacity),
    is_full: false,
    has_assignments: false,
    residents: [],
  };
}

/** 3. Mise à jour d'une chambre (capacité jamais sous l'occupation). */
export async function updateRoom(id: number, input: UpdateRoomInput): Promise<RoomDTO> {
  const room = await getRoomRowOr404(id);
  if (input.capacity !== undefined) {
    const assignments = await fetchAssignments();
    const occupied = assignments.filter(
      (row) => asNumber(row.room_id) === id && row.status === 'active',
    ).length;
    if (input.capacity < occupied) {
      throw new AppError(
        409,
        'capacity_below_occupancy',
        'La capacité ne peut pas être inférieure au nombre de résidents actifs.',
        { occupied },
      );
    }
  }

  const patch: Record<string, string | number> = {};
  if (input.room_number !== undefined) patch.room_number = input.room_number;
  if (input.capacity !== undefined) patch.capacity = input.capacity;

  const { error } = await supabaseAdmin.from('rooms').update(patch).eq('id', id);
  if (error) {
    if (isUniqueViolation(error)) {
      throw conflict('room_exists', 'Ce numéro de chambre existe déjà dans ce bloc.');
    }
    failDatabase(error);
  }

  const [blocks, rooms, assignments] = await Promise.all([
    fetchBlocks(),
    fetchRooms(),
    fetchAssignments(),
  ]);
  const blocksById = new Map(blocks.map((block) => [asNumber(block.id), block]));
  const dto = buildRoomDtos(
    rooms.filter((item) => asNumber(item.id) === id),
    blocksById,
    assignments,
    new Map(),
    new Map(),
    false,
  )[0];
  if (dto) return dto;
  const block = await getBlockRowOr404(asNumber(room.block_id));
  return {
    id,
    block: { id: asNumber(block.id), name: block.name },
    room_number: input.room_number ?? room.room_number,
    capacity: input.capacity ?? asNumber(room.capacity),
    occupied: 0,
    free: input.capacity ?? asNumber(room.capacity),
    is_full: false,
    has_assignments: assignments.some((row) => asNumber(row.room_id) === id),
  };
}

/** Résultat d'une affectation batch. */
interface BatchAssignmentResult {
  succeeded: string[];
  failed: Array<{ member_id: string; reason: string }>;
}

/** 5. Affectation groupée : chaque membre est traité individuellement (transaction FOR UPDATE). */
export async function assignMembersBatch(
  roomId: number,
  memberIds: string[],
  replace?: boolean,
  actorId?: string,
): Promise<BatchAssignmentResult> {
  return withTransaction(async (client) => {
    // Vérifier que la chambre existe et se verrouiller
    const roomResult = await client.query<RoomRow>(
      `SELECT id, block_id, room_number, capacity
         FROM public.rooms
        WHERE id = $1::bigint
        FOR UPDATE`,
      [roomId],
    );
    const room = roomResult.rows[0];
    if (!room) throw notFound('room_not_found', 'Chambre introuvable.');

    // Vérifier la capacité une seule fois au début (on compte les actives actuelles + nouvelles)
    // On calcule l'occupée courante
    const occupiedResult = await client.query<{ id: string }>(
      `SELECT id FROM public.room_assignments
         WHERE room_id = $1::bigint AND status = 'active'
         FOR UPDATE`,
      [roomId],
    );
    let currentOccupied = occupiedResult.rowCount ?? 0;

    const succeeded: string[] = [];
    const failed: Array<{ member_id: string; reason: string }> = [];

    for (const memberId of memberIds) {
      try {
        // Vérifier que le membre existe
        const memberResult = await client.query<{ id: string }>(
          'SELECT id FROM public.members WHERE id = $1::uuid',
          [memberId],
        );
        if (memberResult.rowCount === 0) {
          failed.push({ member_id: memberId, reason: 'member_not_found' });
          continue;
        }

        // Vérifier l'affectation active existante
        const activeResult = await client.query<ActiveAssignmentLockRow>(
          `SELECT ra.id, ra.room_id, ra.notes,
                  r.room_number, b.id AS block_id, b.name AS block_name
             FROM public.room_assignments ra
             JOIN public.rooms r ON r.id = ra.room_id
             JOIN public.accommodation_blocks b ON b.id = r.block_id
            WHERE ra.member_id = $1::uuid AND ra.status = 'active'
            FOR UPDATE OF ra`,
          [memberId],
        );
        const active = activeResult.rows[0];

        if (active && !replace) {
          failed.push({
            member_id: memberId,
            reason: 'member_already_assigned',
          });
          continue;
        }

        if (active) {
          const replacementNote = `remplacé: ${new Date().toISOString().slice(0, 10)}`;
          await client.query(
            `UPDATE public.room_assignments
                SET status = 'cancelled',
                    cancelled_at = now(),
                    cancelled_by = $1::uuid,
                    notes = CASE
                      WHEN notes IS NULL OR btrim(notes) = '' THEN $2::text
                      ELSE notes || ' | ' || $2::text
                    END
           WHERE id = $3::uuid`,
            [actorId, replacementNote, active.id],
          );
        }

        // Vérifier capacité après événement replace
        if (currentOccupied >= asNumber(room.capacity)) {
          failed.push({
            member_id: memberId,
            reason: 'room_capacity_exceeded',
          });
          continue;
        }

        // Insérer la nouvelle affectation
        const insertedResult = await client.query<AssignmentRow>(
          `INSERT INTO public.room_assignments
             (room_id, member_id, status, assigned_at, assigned_by, notes)
           VALUES ($1::bigint, $2::uuid, 'active', now(), $3::uuid, $4::text)
           RETURNING id, room_id, member_id, status, assigned_at, assigned_by, cancelled_at, notes`,
          [roomId, memberId, actorId, null],
        );
        const inserted = insertedResult.rows[0];
        if (!inserted) {
          failed.push({ member_id: memberId, reason: 'database_error' });
          continue;
        }

        succeeded.push(memberId);
        currentOccupied += 1;
      } catch (error) {
        const appError = error as AppError;
        failed.push({ member_id: memberId, reason: appError.code ?? 'server_error' });
      }
    }

    return { succeeded, failed };
  });
}

/** 4. Suppression d'une chambre sans aucune affectation. */
export async function deleteRoom(id: number): Promise<void> {
  await getRoomRowOr404(id);
  const assignments = await fetchAssignments();
  if (assignments.some((row) => asNumber(row.room_id) === id)) {
    throw conflict(
      'room_has_assignments',
      'Cette chambre possède des affectations : l’historique doit être conservé.',
    );
  }
  const { error } = await supabaseAdmin.from('rooms').delete().eq('id', id);
  if (error) failDatabase(error);
}

/**
 * CŒUR MÉTIER — toutes les vérifications et écritures dans UNE transaction.
 * `pg` n'est utilisé nulle part ailleurs dans le module hébergement.
 */
export async function assignMember(input: AssignInput, actorId: string): Promise<AssignResult> {
  return withTransaction(async (client) => {
    const memberResult = await client.query<{ id: string }>(
      'SELECT id FROM public.members WHERE id = $1::uuid',
      [input.member_id],
    );
    if (memberResult.rowCount === 0) {
      throw notFound('member_not_found', 'Membre introuvable.');
    }

    // (c) Verrouillage de la ligne chambre : sérialise les affectations concurrentes.
    const roomResult = await client.query<RoomRow>(
      `SELECT id, block_id, room_number, capacity
         FROM public.rooms
        WHERE id = $1::bigint
        FOR UPDATE`,
      [input.room_id],
    );
    const room = roomResult.rows[0];
    if (!room) throw notFound('room_not_found', 'Chambre introuvable.');

    // (d) Verrouillage de l'affectation active du membre (contrainte partielle DB).
    const activeResult = await client.query<ActiveAssignmentLockRow>(
      `SELECT ra.id, ra.room_id, ra.notes,
              r.room_number, b.id AS block_id, b.name AS block_name
         FROM public.room_assignments ra
         JOIN public.rooms r ON r.id = ra.room_id
         JOIN public.accommodation_blocks b ON b.id = r.block_id
        WHERE ra.member_id = $1::uuid AND ra.status = 'active'
        FOR UPDATE OF ra`,
      [input.member_id],
    );
    const active = activeResult.rows[0];

    if (active && !input.replace) {
      throw new AppError(
        409,
        'member_already_assigned',
        'Ce membre possède déjà une affectation active.',
        {
          current_room: {
            id: asNumber(active.room_id),
            room_number: active.room_number,
            block: { id: asNumber(active.block_id), name: active.block_name },
          },
        },
      );
    }

    let replacedPrevious = false;
    if (active) {
      const replacementNote = input.notes ? `remplacé: ${input.notes}` : 'remplacé';
      await client.query(
        `UPDATE public.room_assignments
            SET status = 'cancelled',
                cancelled_at = now(),
                cancelled_by = $1::uuid,
                notes = CASE
                  WHEN notes IS NULL OR btrim(notes) = '' THEN $2::text
                  ELSE notes || ' | ' || $2::text
                END
          WHERE id = $3::uuid`,
        [actorId, replacementNote, active.id],
      );
      replacedPrevious = true;
    }

    // (f) Lecture bloquante de l'occupation APRÈS annulation éventuelle.
    // SELECT ... FOR UPDATE est appliqué aux lignes (interdit sur COUNT(*)).
    const occupiedResult = await client.query<{ id: string }>(
      `SELECT id FROM public.room_assignments
        WHERE room_id = $1::bigint AND status = 'active'
        FOR UPDATE`,
      [input.room_id],
    );
    const occupied = occupiedResult.rowCount ?? 0;
    if (occupied >= asNumber(room.capacity)) {
      throw new AppError(
        409,
        'room_capacity_exceeded',
        'La capacité de la chambre est déjà atteinte.',
        { capacity: asNumber(room.capacity), occupied },
      );
    }

    const insertedResult = await client.query<AssignmentRow>(
      `INSERT INTO public.room_assignments
         (room_id, member_id, status, assigned_at, assigned_by, notes)
       VALUES ($1::bigint, $2::uuid, 'active', now(), $3::uuid, $4::text)
       RETURNING id, room_id, member_id, status, assigned_at, assigned_by, cancelled_at, notes`,
      [input.room_id, input.member_id, actorId, input.notes ?? null],
    );
    const inserted = insertedResult.rows[0];
    if (!inserted) throw new AppError(500, 'database_error', 'Affectation non insérée.');

    return {
      assignment: {
        id: inserted.id,
        room_id: asNumber(inserted.room_id),
        member_id: inserted.member_id,
        status: inserted.status,
        assigned_at: asIso(inserted.assigned_at),
        assigned_by: null,
        cancelled_at: inserted.cancelled_at,
        notes: inserted.notes,
      },
      replaced_previous: replacedPrevious,
    };
  });
}

/** Annulation logique : jamais de DELETE sur une affectation. */
export async function cancelAssignment(
  id: string,
  actorId: string,
  reason?: string,
): Promise<AssignmentDTO> {
  const assignment = unwrap<AssignmentRow | null>(
    await supabaseAdmin
      .from('room_assignments')
      .select(
        'id, room_id, member_id, status, assigned_at, assigned_by, cancelled_at, cancelled_by, notes',
      )
      .eq('id', id)
      .maybeSingle(),
  );
  if (!assignment) throw notFound('assignment_not_found', 'Affectation introuvable.');
  if (assignment.status !== 'active') {
    throw conflict('assignment_not_active', 'Cette affectation n’est plus active.');
  }

  const { data, error } = await supabaseAdmin
    .from('room_assignments')
    .update({
      status: 'cancelled',
      cancelled_at: new Date().toISOString(),
      cancelled_by: actorId,
      notes: appendNote(assignment.notes, reason ? `retiré: ${reason}` : 'retiré'),
    })
    .eq('id', id)
    .select(
      'id, room_id, member_id, status, assigned_at, assigned_by, cancelled_at, cancelled_by, notes',
    )
    .single();
  if (error) failDatabase(error);
  const updated = data as AssignmentRow;
  return {
    id: updated.id,
    room_id: asNumber(updated.room_id),
    member_id: updated.member_id,
    status: updated.status,
    assigned_at: asIso(updated.assigned_at),
    cancelled_at: updated.cancelled_at,
    notes: updated.notes,
  };
}

/** Recherche par ID interne (UUID) ou code fonctionnel KYO-XXX. */
export async function getMemberAccommodation(
  identifier: string,
  by: 'member_id' | 'uuid' = 'uuid',
): Promise<MemberAccommodationDTO> {
  if (by === 'uuid' && !UUID_RE.test(identifier)) {
    throw notFound('member_not_found', 'Membre introuvable.');
  }
  const member = unwrap<MemberRow | null>(
    await supabaseAdmin
      .from('members')
      .select('id, member_id, first_name, last_name, country_id, role')
      .eq(by === 'member_id' ? 'member_id' : 'id', identifier)
      .maybeSingle(),
  );
  if (!member) throw notFound('member_not_found', 'Membre introuvable.');

  const [countries, rooms, blocks, allAssignments] = await Promise.all([
    fetchCountries(),
    fetchRooms(),
    fetchBlocks(),
    fetchAssignments(),
  ]);
  const memberAssignments = allAssignments.filter((row) => row.member_id === member.id);
  const roomsById = new Map(rooms.map((room) => [asNumber(room.id), room]));
  const blocksById = new Map(blocks.map((block) => [asNumber(block.id), block]));
  const countriesById = new Map(countries.map((country) => [asNumber(country.id), country]));
  const profilesById = new Map(
    (await fetchProfiles()).map((profile) => [profile.user_id, profile]),
  );

  const toAssignmentDetail = (row: AssignmentRow) => {
    const room = roomsById.get(asNumber(row.room_id));
    const block = room ? blocksById.get(asNumber(room.block_id)) : undefined;
    return {
      id: row.id,
      block: block ? { id: asNumber(block.id), name: block.name } : null,
      room: room
        ? {
            id: asNumber(room.id),
            room_number: room.room_number,
            capacity: asNumber(room.capacity),
          }
        : null,
      status: row.status,
      assigned_at: asIso(row.assigned_at),
      cancelled_at: row.cancelled_at ? asIso(row.cancelled_at) : null,
      notes: row.notes,
    };
  };

  const active = memberAssignments.find((row) => row.status === 'active') ?? null;
  const activeDetail = active ? toAssignmentDetail(active) : null;
  const current =
    active && activeDetail && activeDetail.block && activeDetail.room
      ? {
          id: activeDetail.id,
          block: activeDetail.block,
          room: activeDetail.room,
          assigned_at: activeDetail.assigned_at,
          assigned_by: active.assigned_by
            ? {
                display_name:
                  profilesById.get(active.assigned_by)?.display_name ?? 'Utilisateur inconnu',
              }
            : null,
        }
      : null;

  return {
    member: {
      uuid: member.id,
      member_id: member.member_id,
      first_name: member.first_name,
      last_name: member.last_name,
      country: countryDto(
        member.country_id === null ? undefined : countriesById.get(asNumber(member.country_id)),
      ),
      role: member.role,
    },
    current,
    history: memberAssignments
      .slice()
      .sort((a, b) => asIso(b.assigned_at).localeCompare(asIso(a.assigned_at)))
      .map(toAssignmentDetail),
  };
}

/** Recherche par bloc + numéro de chambre. */
export async function getRoomByNumber(query: RoomLookupQuery): Promise<RoomDetailDTO> {
  const [blocks, rooms] = await Promise.all([fetchBlocks(), fetchRooms()]);
  const block = blocks.find((item) => asNumber(item.id) === query.block_id);
  const room = rooms.find(
    (item) =>
      asNumber(item.block_id) === query.block_id &&
      item.room_number.toLowerCase() === query.room_number.toLowerCase(),
  );
  if (!room) {
    if (!block) throw notFound('block_not_found', 'Bloc introuvable.');
    throw notFound('room_not_found', 'Chambre introuvable.');
  }

  const [assignments, members, countries] = await Promise.all([
    fetchAssignments(),
    fetchMembers(),
    fetchCountries(),
  ]);
  const membersById = new Map(members.map((member) => [member.id, member]));
  const countriesById = new Map(countries.map((country) => [asNumber(country.id), country]));
  const roomAssignments = assignments.filter((row) => asNumber(row.room_id) === asNumber(room.id));
  const active = roomAssignments.filter((row) => row.status === 'active');
  const capacity = asNumber(room.capacity);

  const dto: RoomDetailDTO = {
    room: {
      id: asNumber(room.id),
      block: { id: asNumber(block?.id ?? room.block_id), name: block?.name ?? '' },
      room_number: room.room_number,
      capacity,
      occupied: active.length,
      free: Math.max(0, capacity - active.length),
    },
    residents: active
      .slice()
      .sort((a, b) => asIso(a.assigned_at).localeCompare(asIso(b.assigned_at)))
      .map((row) => residentDto(row, membersById, countriesById, true)),
  };

  if (query.include_history === true) {
    dto.history = roomAssignments
      .slice()
      .sort((a, b) => asIso(b.assigned_at).localeCompare(asIso(a.assigned_at)))
      .map((row) => {
        const member = membersById.get(row.member_id);
        return {
          id: row.id,
          member_uuid: row.member_id,
          member_id: member?.member_id ?? '',
          first_name: member?.first_name ?? '',
          last_name: member?.last_name ?? '',
          status: row.status,
          assigned_at: asIso(row.assigned_at),
          cancelled_at: row.cancelled_at ? asIso(row.cancelled_at) : null,
          notes: row.notes,
        };
      });
  }
  return dto;
}

/** Vue agrégée du tableau de bord hébergement. */
export async function getOccupancy(query: OccupancyQuery): Promise<OccupancyDTO> {
  const [allBlocks, allRooms, allAssignments, allMembers] = await Promise.all([
    fetchBlocks(),
    fetchRooms(),
    fetchAssignments(),
    fetchMembers(),
  ]);
  const blocks =
    query.block_id === undefined
      ? allBlocks
      : allBlocks.filter((block) => asNumber(block.id) === query.block_id);
  const blockIds = new Set(blocks.map((block) => asNumber(block.id)));
  const rooms = allRooms.filter((room) => blockIds.has(asNumber(room.block_id)));
  const roomIds = new Set(rooms.map((room) => asNumber(room.id)));
  const active = allAssignments.filter((row) => row.status === 'active');

  const by_block = blocks.map((block) => {
    const blockRooms = rooms.filter((room) => asNumber(room.block_id) === asNumber(block.id));
    const ids = new Set(blockRooms.map((room) => asNumber(room.id)));
    const capacity = blockRooms.reduce((sum, room) => sum + asNumber(room.capacity), 0);
    const occupied = active.filter((row) => ids.has(asNumber(row.room_id))).length;
    return {
      block: { id: asNumber(block.id), name: block.name },
      rooms_count: blockRooms.length,
      capacity,
      occupied,
      free: capacity - occupied,
      fill_rate: capacity > 0 ? Math.round((occupied / capacity) * 100) / 100 : 0,
    };
  });

  const total_capacity = rooms.reduce((sum, room) => sum + asNumber(room.capacity), 0);
  const total_occupied = active.filter((row) => roomIds.has(asNumber(row.room_id))).length;
  const assignedMemberIds = new Set(active.map((row) => row.member_id));

  return {
    total_blocks: blocks.length,
    total_rooms: rooms.length,
    total_capacity,
    total_occupied,
    total_free: total_capacity - total_occupied,
    by_block,
    unassigned_members_count: allMembers.filter((member) => !assignedMemberIds.has(member.id)).length,
  };
}

/** Export XLSX : même contenu que `GET /rooms?include=residents`. */
export async function exportRoomsAsXlsx(blockId?: number): Promise<Buffer> {
  const rooms = await listRooms({ block_id: blockId, include: 'residents' });
  const header = ['Bloc', 'N° Chambre', 'Capacité', 'Occupés', 'Libres', 'Résidents'];
  const rows: Array<Array<string | number>> = rooms.map((room) => [
    room.block.name,
    room.room_number,
    room.capacity,
    room.occupied,
    room.free,
    (room.residents ?? [])
      .map(
        (resident) =>
          `${resident.last_name} ${resident.first_name} (${resident.member_id})`.trim(),
      )
      .join('; '),
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([header, ...rows]);
  sheet['!cols'] = [{ wch: 24 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 10 }, { wch: 60 }];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Chambres');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

/** Utilisé par l'ajustement Membres (`?unassigned=true`). */
export async function memberIdsWithActiveAssignment(): Promise<Set<string>> {
  const assignments = await fetchAssignments();
  return new Set(
    assignments.filter((row) => row.status === 'active').map((row) => row.member_id),
  );
}

/** Utilisé par l'ajustement Membres pour le badge « Hébergé ». */
export async function hasActiveAssignment(memberId: string): Promise<boolean> {
  const { count, error } = await supabaseAdmin
    .from('room_assignments')
    .select('id', { count: 'exact', head: true })
    .eq('member_id', memberId)
    .eq('status', 'active');
  if (error) failDatabase(error);
  return (count ?? 0) > 0;
}
