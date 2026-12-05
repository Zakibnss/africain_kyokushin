import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Couverture ciblée du module hébergement.
 * Aucun réseau, aucune base réelle : Supabase est piloté par table en mémoire,
 * `pg` reste réel (VRAI withTransaction) mais le client est un fake.
 */
vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});
vi.mock('../src/services/audit.service', () => ({ logAudit: vi.fn(async () => {}) }));
vi.mock('../src/middleware/auth', () => ({
  authenticate: (req: any, res: any, next: any) => {
    const header = req.header('x-test-roles');
    if (!header) {
      res.status(401).json({ error: 'unauthorized' });
      return;
    }
    req.user = {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'test@example.test',
      display_name: 'Agent Test',
      roles: String(header).split(','),
    };
    next();
  },
  currentUser: (req: any) => req.user,
}));

import express from 'express';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { errorHandler } from '../src/middleware/errorHandler';
import { accommodationRouter } from '../src/modules/accommodation/accommodation.routes';
import * as accommodation from '../src/modules/accommodation/accommodation.service';
import { logAudit } from '../src/services/audit.service';
import { db } from '../src/services/db';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { chain, fakeClient, type SqlHandler } from './helpers/mocks';

type Row = Record<string, any>;
type DbError = { message: string; code?: string };

interface Frame {
  op: 'select' | 'insert' | 'update' | 'delete';
  payload?: any;
  filters: Array<{ column: string; value: unknown }>;
  ranges: Array<{ column: string; value: unknown; kind: 'gte' | 'lte' }>;
  order?: { column: string; options?: { ascending?: boolean } };
  terminal?: 'single' | 'maybeSingle';
  count?: boolean;
  head?: boolean;
}

/** Supabase factice : une table mémoire par table Postgres, builder thenable. */
function createHarness(initial: Record<string, Row[]>) {
  const state = {
    tables: JSON.parse(JSON.stringify(initial)) as Record<string, Row[]>,
    errors: {} as Record<string, DbError>,
    hooks: {} as Record<string, (frame: Frame) => void>,
    nextId: 100,
  };

  const matches = (row: Row, frame: Frame): boolean => {
    const same = (a: unknown, b: unknown) => String(a ?? '') === String(b ?? '');
    return (
      frame.filters.every((filter) => same(row[filter.column], filter.value)) &&
      frame.ranges.every((range) => {
        const left = String(row[range.column] ?? '');
        const right = String(range.value ?? '');
        return range.kind === 'gte' ? left >= right : left <= right;
      })
    );
  };

  const execute = (table: string, frame: Frame) => {
    const failure = state.errors[`${table}.${frame.op}`];
    if (failure) return { data: null, error: failure, count: null };
    state.hooks[`${table}.${frame.op}`]?.(frame);
    const rows = state.tables[table] ?? (state.tables[table] = []);

    if (frame.op === 'select') {
      let result = rows.filter((row) => matches(row, frame));
      if (frame.order) {
        const direction = frame.order.options?.ascending === false ? -1 : 1;
        const column = frame.order.column;
        result = result.slice().sort((a, b) =>
          direction * String(a[column] ?? '').localeCompare(String(b[column] ?? ''), 'fr', { numeric: true }),
        );
      }
      if (frame.count) return { data: frame.head ? null : result, error: null, count: result.length };
      if (frame.terminal === 'maybeSingle') return { data: result[0] ?? null, error: null, count: result.length };
      if (frame.terminal === 'single') {
        return {
          data: result[0] ?? null,
          error: result.length ? null : { message: 'Aucune ligne renvoyée' },
          count: result.length,
        };
      }
      return { data: result, error: null, count: result.length };
    }

    if (frame.op === 'insert') {
      const incoming = Array.isArray(frame.payload) ? frame.payload : [frame.payload];
      const created = incoming.map((row) => ({ ...row }));
      for (const row of created) {
        if (row.id === undefined) {
          row.id = table === 'accommodation_blocks' || table === 'rooms' ? state.nextId++ : `generated-${state.nextId++}`;
        }
        if (row.created_at === undefined) row.created_at = CREATED;
      }
      rows.push(...created);
      return { data: frame.terminal === 'single' ? created[0] ?? null : created, error: null, count: created.length };
    }

    if (frame.op === 'update') {
      const updated: Row[] = [];
      for (const row of rows) {
        if (matches(row, frame)) {
          Object.assign(row, frame.payload ?? {});
          updated.push({ ...row });
        }
      }
      return { data: frame.terminal === 'single' ? updated[0] ?? null : updated, error: null, count: updated.length };
    }

    state.tables[table] = rows.filter((row) => !matches(row, frame));
    return { data: null, error: null, count: null };
  };

  const from = (table: string): any => {
    const frame: Frame = { op: 'select', filters: [], ranges: [] };
    const builder: Record<string, any> = {};
    const link = (apply: (...args: any[]) => void) =>
      vi.fn((...args: any[]) => {
        apply(...args);
        return builder;
      });
    // `.insert(..).select(..)` / `.update(..).select(..)` conservent l'opération d'écriture.
    builder.select = link((_spec?: string, options?: any) => {
      frame.terminal = undefined;
      if (options?.count === 'exact') frame.count = true;
      if (options?.head === true) frame.head = true;
    });
    builder.insert = link((payload: any) => { frame.op = 'insert'; frame.payload = payload; });
    builder.update = link((payload: any) => { frame.op = 'update'; frame.payload = payload; });
    builder.delete = link(() => { frame.op = 'delete'; });
    builder.eq = link((column: string, value: unknown) => frame.filters.push({ column, value }));
    builder.gte = link((column: string, value: unknown) => frame.ranges.push({ column, value, kind: 'gte' }));
    builder.lte = link((column: string, value: unknown) => frame.ranges.push({ column, value, kind: 'lte' }));
    builder.order = link((column: string, options?: any) => { frame.order = { column, options }; });
    builder.limit = link(() => {});
    builder.single = link(() => { frame.terminal = 'single'; });
    builder.maybeSingle = link(() => { frame.terminal = 'maybeSingle'; });
    builder.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(execute(table, frame)).then(resolve, reject);
    return builder;
  };

  return { state, from };
}

type Harness = ReturnType<typeof createHarness>;

const CREATED = '2026-01-01T00:00:00.000Z';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const MEMBER_1 = '11111111-1111-4111-8111-111111111111';
const MEMBER_2 = '11111112-1111-4111-8111-111111111112';
const MEMBER_3 = '11111113-1111-4111-8111-111111111113';
const MEMBER_4 = '11111114-1111-4111-8111-111111111114';
const MEMBER_5 = '11111115-1111-4111-8111-111111111115';

function fixture(): Record<string, Row[]> {
  return {
    accommodation_blocks: [
      { id: 1, name: 'Bloc A', description: 'Bâtiment A', created_at: CREATED },
      { id: 2, name: 'Bloc B', description: null, created_at: CREATED },
      { id: 3, name: 'Bloc C', description: null, created_at: CREATED },
    ],
    rooms: [
      { id: 10, block_id: 1, room_number: '101', capacity: 2, created_at: CREATED },
      { id: 11, block_id: 1, room_number: '102', capacity: 1, created_at: CREATED },
      { id: 12, block_id: 2, room_number: '201', capacity: 3, created_at: CREATED },
    ],
    room_assignments: [
      { id: 'a1', room_id: '10', member_id: MEMBER_1, status: 'active', assigned_at: '2026-01-05T08:00:00Z', assigned_by: ACTOR, cancelled_at: null, cancelled_by: null, notes: null },
      { id: 'a2', room_id: '10', member_id: MEMBER_2, status: 'active', assigned_at: '2026-01-06T08:00:00Z', assigned_by: null, cancelled_at: null, cancelled_by: null, notes: 'Initial' },
      { id: 'a3', room_id: '11', member_id: MEMBER_3, status: 'cancelled', assigned_at: '2026-01-04T08:00:00Z', assigned_by: null, cancelled_at: '2026-01-07T08:00:00Z', cancelled_by: ACTOR, notes: null },
      { id: 'a4', room_id: '12', member_id: MEMBER_4, status: 'active', assigned_at: '2026-01-03T08:00:00Z', assigned_by: null, cancelled_at: null, cancelled_by: null, notes: null },
    ],
    members: [
      { id: MEMBER_1, member_id: 'KYO-001', first_name: 'Amina', last_name: 'Benzaid', country_id: 1, role: 'athlete' },
      { id: MEMBER_2, member_id: 'KYO-002', first_name: 'Karim', last_name: 'Boudiaf', country_id: 2, role: 'coach' },
      { id: MEMBER_3, member_id: 'KYO-003', first_name: 'Nadia', last_name: 'Cherif', country_id: null, role: 'referee' },
      { id: MEMBER_4, member_id: 'KYO-004', first_name: 'Lina', last_name: 'Dahmani', country_id: 1, role: 'vip' },
      { id: MEMBER_5, member_id: 'KYO-005', first_name: 'Sami', last_name: 'Elamine', country_id: null, role: 'athlete' },
    ],
    countries: [
      { id: 1, name: 'Algérie', iso2: 'DZ' },
      { id: 2, name: 'France', iso2: 'FR' },
    ],
    profiles: [{ user_id: ACTOR, display_name: 'Agent Hébergement' }],
  };
}

interface AssignScenario {
  memberExists?: boolean;
  room?: Row | null;
  active?: Row[];
  occupied?: number;
  inserted?: Row | null;
}

function assignHandler(options: AssignScenario = {}): SqlHandler {
  const inserted = options.inserted === undefined
    ? {
        id: 'assignment-new', room_id: '10', member_id: MEMBER_1, status: 'active',
        assigned_at: '2026-01-08T08:00:00Z', assigned_by: ACTOR, cancelled_at: null, notes: null,
      }
    : options.inserted;
  return (sql) => {
    if (sql.startsWith('SELECT id FROM public.members')) {
      return options.memberExists === false ? { rows: [], rowCount: 0 } : { rows: [{ id: MEMBER_1 }], rowCount: 1 };
    }
    if (sql.includes('FOR UPDATE OF ra')) return { rows: options.active ?? [] };
    if (sql.includes('FROM public.rooms') && sql.includes('FOR UPDATE')) {
      return options.room === null
        ? { rows: [] }
        : { rows: [options.room ?? { id: '10', block_id: '1', room_number: '101', capacity: '2' }] };
    }
    if (sql.includes('room_assignments') && sql.includes('FOR UPDATE')) {
      return { rows: [], rowCount: options.occupied ?? 0 };
    }
    if (sql.startsWith('INSERT INTO public.room_assignments')) {
      return { rows: inserted ? [inserted] : [], rowCount: inserted ? 1 : 0 };
    }
    return { rows: [] };
  };
}

let harness: Harness;

const api = express();
api.use(express.json());
api.use('/api/accommodation', accommodationRouter);
api.use(errorHandler);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
  vi.spyOn(db, 'connect').mockResolvedValue({} as never);
  harness = createHarness(fixture());
  vi.mocked(supabaseAdmin.from).mockReset();
  vi.mocked(supabaseAdmin.from).mockImplementation((table: string) => harness.from(table) as never);
  vi.mocked(logAudit).mockReset();
  vi.mocked(logAudit).mockResolvedValue(undefined);
});

function installPgClient(options: AssignScenario = {}): string[] {
  const journal: string[] = [];
  vi.mocked(db.connect).mockResolvedValue(fakeClient(assignHandler(options), journal) as never);
  return journal;
}

describe('Hébergement — service : blocs', () => {
  it('listBlocks agrège chambres, capacité et lits occupés par bloc', async () => {
    const blocks = await accommodation.listBlocks();

    expect(blocks.map((block) => block.id)).toEqual([1, 2, 3]);
    expect(blocks[0]).toMatchObject({
      name: 'Bloc A', rooms_count: 2, total_capacity: 3, occupied_beds: 2, free_beds: 1, created_at: CREATED,
    });
    expect(blocks[1]).toMatchObject({
      name: 'Bloc B', rooms_count: 1, total_capacity: 3, occupied_beds: 1, free_beds: 2,
    });
    expect(blocks[2]).toMatchObject({ rooms_count: 0, total_capacity: 0, occupied_beds: 0, free_beds: 0 });
  });

  it('createBlock insère avec description nulle et compteurs à zéro', async () => {
    const block = await accommodation.createBlock({ name: 'Bloc D' });

    expect(block).toMatchObject({
      id: 100, name: 'Bloc D', description: null, rooms_count: 0, total_capacity: 0,
      occupied_beds: 0, free_beds: 0, created_at: CREATED,
    });
    expect(harness.state.tables.accommodation_blocks).toHaveLength(4);
  });

  it('createBlock transforme une violation unique en conflit block_exists', async () => {
    harness.state.errors['accommodation_blocks.insert'] = { message: 'duplicate', code: '23505' };

    await expect(accommodation.createBlock({ name: 'Bloc A' })).rejects.toMatchObject({
      status: 409, code: 'block_exists',
    });
  });

  it('updateBlock normalise une description vide puis recalcule les compteurs', async () => {
    const block = await accommodation.updateBlock(1, { name: 'Bloc A modifié', description: '' });

    expect(block).toMatchObject({ id: 1, name: 'Bloc A modifié', description: null, occupied_beds: 2 });
    expect(harness.state.tables.accommodation_blocks[0]).toMatchObject({ description: null });
  });

  it('updateBlock refuse un doublon et un bloc inexistant', async () => {
    harness.state.errors['accommodation_blocks.update'] = { message: 'duplicate', code: '23505' };
    await expect(accommodation.updateBlock(1, { name: 'Bloc B' })).rejects.toMatchObject({
      status: 409, code: 'block_exists',
    });
    delete harness.state.errors['accommodation_blocks.update'];
    await expect(accommodation.updateBlock(999, { name: 'X' })).rejects.toMatchObject({
      status: 404, code: 'block_not_found',
    });
  });

  it('deleteBlock protège les blocs avec chambres et supprime un bloc vide', async () => {
    await expect(accommodation.deleteBlock(1)).rejects.toMatchObject({
      status: 409, code: 'block_has_rooms',
    });
    await expect(accommodation.deleteBlock(999)).rejects.toMatchObject({
      status: 404, code: 'block_not_found',
    });
    await expect(accommodation.deleteBlock(3)).resolves.toBeUndefined();
    expect(harness.state.tables.accommodation_blocks.map((row) => row.id)).toEqual([1, 2]);
  });

  it('expose les erreurs Supabase en AppError database_error', async () => {
    vi.mocked(supabaseAdmin.from).mockImplementation(() => chain({ error: { message: 'panne DB' } }) as never);

    await expect(accommodation.listBlocks()).rejects.toMatchObject({
      status: 500, code: 'database_error', message: 'panne DB',
    });
  });
});

describe('Hébergement — service : chambres', () => {
  it('listRooms trie par bloc/numéro et distingue occupés, libres et historique', async () => {
    const rooms = await accommodation.listRooms({});

    expect(rooms.map((room) => room.room_number)).toEqual(['101', '102', '201']);
    expect(rooms[0]).toMatchObject({ block: { id: 1, name: 'Bloc A' }, occupied: 2, free: 0, is_full: true, has_assignments: true });
    expect(rooms[1]).toMatchObject({ occupied: 0, free: 1, is_full: false, has_assignments: true });
    expect(rooms[2]).toMatchObject({ occupied: 1, free: 2, is_full: false, has_assignments: true });
  });

  it('listRooms filtre par bloc, recherche et disponibilité', async () => {
    expect((await accommodation.listRooms({ block_id: 1 })).map((room) => room.id)).toEqual([10, 11]);
    expect((await accommodation.listRooms({ search: '20' })).map((room) => room.id)).toEqual([12]);
    expect((await accommodation.listRooms({ search: '10', has_free_beds: true })).map((room) => room.id)).toEqual([11]);
    expect((await accommodation.listRooms({ has_free_beds: false })).map((room) => room.id)).toEqual([10]);
    await expect(accommodation.listRooms({ block_id: 999 })).rejects.toMatchObject({
      status: 404, code: 'block_not_found',
    });
  });

  it('listRooms avec include=residents enrichit pays et rôle et trie les résidents', async () => {
    const rooms = await accommodation.listRooms({ block_id: 1, include: 'residents' });
    const residents = rooms[0].residents ?? [];

    expect(residents.map((resident) => resident.member_id)).toEqual(['KYO-001', 'KYO-002']);
    expect(residents[0]).toMatchObject({
      assignment_id: 'a1', member_uuid: MEMBER_1, first_name: 'Amina', last_name: 'Benzaid',
      country: { id: 1, name: 'Algérie', iso2: 'DZ' }, role: 'athlete',
    });
    expect(residents[1]).toMatchObject({ country: { id: 2, iso2: 'FR' }, role: 'coach' });
    expect(rooms[1].residents).toEqual([]);
  });

  it('createRoom contrôle le bloc, le doublon et renvoie une chambre vide', async () => {
    const room = await accommodation.createRoom({ block_id: 2, room_number: '202', capacity: 4 });

    expect(room).toMatchObject({
      id: 100, block: { id: 2, name: 'Bloc B' }, room_number: '202', capacity: 4,
      occupied: 0, free: 4, is_full: false, has_assignments: false, residents: [],
    });
    harness.state.errors['rooms.insert'] = { message: 'duplicate', code: '23505' };
    await expect(accommodation.createRoom({ block_id: 1, room_number: '101', capacity: 2 })).rejects.toMatchObject({
      status: 409, code: 'room_exists',
    });
    delete harness.state.errors['rooms.insert'];
    await expect(accommodation.createRoom({ block_id: 999, room_number: '999', capacity: 2 })).rejects.toMatchObject({
      status: 404, code: 'block_not_found',
    });
  });

  it('updateRoom refuse une capacité inférieure à l’occupation active', async () => {
    await expect(accommodation.updateRoom(10, { capacity: 1 })).rejects.toMatchObject({
      status: 409, code: 'capacity_below_occupancy', details: { occupied: 2 },
    });
  });

  it('updateRoom applique le patch et conserve l’historique has_assignments', async () => {
    const room = await accommodation.updateRoom(11, { room_number: '103', capacity: 3 });

    expect(room).toMatchObject({ id: 11, room_number: '103', capacity: 3, occupied: 0, free: 3, has_assignments: true });
    expect(harness.state.tables.rooms.find((row) => row.id === 11)).toMatchObject({ room_number: '103', capacity: 3 });
  });

  it('updateRoom gère doublon, chambre inexistante et rafraîchissement sans ligne', async () => {
    harness.state.errors['rooms.update'] = { message: 'duplicate', code: '23505' };
    await expect(accommodation.updateRoom(11, { capacity: 2 })).rejects.toMatchObject({ status: 409, code: 'room_exists' });
    delete harness.state.errors['rooms.update'];
    await expect(accommodation.updateRoom(999, { capacity: 2 })).rejects.toMatchObject({ status: 404, code: 'room_not_found' });

    // Le refresh liste ne retrouve plus la chambre : le DTO de repli est utilisé.
    let removed = false;
    harness.state.hooks['rooms.select'] = (frame) => {
      if (!removed && frame.filters.length === 0) {
        harness.state.tables.rooms = harness.state.tables.rooms.filter((row) => Number(row.id) !== 11);
        removed = true;
      }
    };
    const room = await accommodation.updateRoom(11, { capacity: 2 });
    expect(room).toMatchObject({
      id: 11, block: { id: 1, name: 'Bloc A' }, room_number: '102', capacity: 2, occupied: 0, free: 2,
    });
  });

  it('deleteRoom interdit toute suppression avec affectation, même annulée', async () => {
    await expect(accommodation.deleteRoom(11)).rejects.toMatchObject({ status: 409, code: 'room_has_assignments' });
    harness.state.tables.room_assignments = [];
    await expect(accommodation.deleteRoom(11)).resolves.toBeUndefined();
    expect(harness.state.tables.rooms.some((row) => row.id === 11)).toBe(false);
    await expect(accommodation.deleteRoom(999)).rejects.toMatchObject({ status: 404, code: 'room_not_found' });
  });
});

describe('Hébergement — service : affectations pg (vraie transaction)', () => {
  it('assignMember annule l’affectation précédente, verrouille puis commit', async () => {
    const journal = installPgClient({
      active: [{ id: 'old', room_id: '11', notes: 'Initial', room_number: '102', block_id: '1', block_name: 'Bloc A' }],
    });

    const result = await accommodation.assignMember(
      { member_id: MEMBER_1, room_id: 10, replace: true, notes: 'Changement' }, ACTOR,
    );

    expect(result.replaced_previous).toBe(true);
    expect(result.assignment).toMatchObject({ status: 'active', room_id: 10, member_id: MEMBER_1 });
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('COMMIT');
    expect(journal.some((entry) => entry.startsWith('UPDATE public.room_assignments') && entry.includes("'cancelled'"))).toBe(true);
  });

  it('assignMember refuse surcapacité, membre inconnu, chambre inconnue et doublon', async () => {
    installPgClient({ capacity: undefined, occupied: 2 });
    await expect(accommodation.assignMember({ member_id: MEMBER_1, room_id: 10, replace: false }, ACTOR))
      .rejects.toMatchObject({ status: 409, code: 'room_capacity_exceeded' });

    installPgClient({ memberExists: false });
    await expect(accommodation.assignMember({ member_id: MEMBER_1, room_id: 10, replace: false }, ACTOR))
      .rejects.toMatchObject({ status: 404, code: 'member_not_found' });

    installPgClient({ room: null });
    await expect(accommodation.assignMember({ member_id: MEMBER_1, room_id: 10, replace: false }, ACTOR))
      .rejects.toMatchObject({ status: 404, code: 'room_not_found' });

    const journal = installPgClient({
      active: [{ id: 'old', room_id: '11', notes: null, room_number: '102', block_id: '1', block_name: 'Bloc A' }],
    });
    await expect(accommodation.assignMember({ member_id: MEMBER_1, room_id: 10, replace: false }, ACTOR))
      .rejects.toMatchObject({ status: 409, code: 'member_already_assigned' });
    expect(journal).toContain('ROLLBACK');
    expect(journal).not.toContain('COMMIT');
  });

  it('assignMember signale une insertion RPC/SQL sans ligne renvoyée', async () => {
    installPgClient({ inserted: null });

    await expect(accommodation.assignMember({ member_id: MEMBER_1, room_id: 10, replace: false }, ACTOR))
      .rejects.toMatchObject({ status: 500, code: 'database_error' });
  });

  it('cancelAssignment annule logiquement et ajoute le motif aux notes', async () => {
    const cancelled = await accommodation.cancelAssignment('a2', ACTOR, 'Départ');

    expect(cancelled).toMatchObject({ id: 'a2', status: 'cancelled', room_id: 10 });
    expect(harness.state.tables.room_assignments.find((row) => row.id === 'a2').notes).toBe('Initial | retiré: Départ');
    expect(harness.state.tables.room_assignments.find((row) => row.id === 'a2').cancelled_by).toBe(ACTOR);
  });

  it('cancelAssignment sans motif, inconnu ou déjà annulé', async () => {
    const cancelled = await accommodation.cancelAssignment('a4', ACTOR);
    expect(cancelled.notes).toBe('retiré');
    await expect(accommodation.cancelAssignment('inconnu', ACTOR)).rejects.toMatchObject({
      status: 404, code: 'assignment_not_found',
    });
    await expect(accommodation.cancelAssignment('a3', ACTOR)).rejects.toMatchObject({
      status: 409, code: 'assignment_not_active',
    });
  });
});

describe('Hébergement — service : recherches, occupancy, export', () => {
  it('getMemberAccommodation par UUID renvoie affectation courante et historique', async () => {
    const dto = await accommodation.getMemberAccommodation(MEMBER_1);

    expect(dto.member).toMatchObject({
      uuid: MEMBER_1, member_id: 'KYO-001', role: 'athlete', country: { id: 1, name: 'Algérie', iso2: 'DZ' },
    });
    expect(dto.current).toMatchObject({
      id: 'a1', block: { id: 1, name: 'Bloc A' }, room: { id: 10, room_number: '101', capacity: 2 },
      assigned_by: { display_name: 'Agent Hébergement' },
    });
    expect(dto.history.map((row) => row.id)).toEqual(['a1']);
  });

  it('getMemberAccommodation par code renvoie l’historique même sans affectation active', async () => {
    const dto = await accommodation.getMemberAccommodation('KYO-003', 'member_id');

    expect(dto.member.uuid).toBe(MEMBER_3);
    expect(dto.member.country).toBeNull();
    expect(dto.current).toBeNull();
    expect(dto.history[0]).toMatchObject({
      id: 'a3', status: 'cancelled', block: { id: 1 }, room: { id: 11 },
    });
  });

  it('getMemberAccommodation gère UUID invalide, membre inconnu et validateur inconnu', async () => {
    await expect(accommodation.getMemberAccommodation('pas-un-uuid')).rejects.toMatchObject({
      status: 404, code: 'member_not_found',
    });
    await expect(accommodation.getMemberAccommodation('KYO-999', 'member_id')).rejects.toMatchObject({
      status: 404, code: 'member_not_found',
    });
    harness.state.tables.room_assignments.find((row) => row.id === 'a1').assigned_by = 'ghost-user';
    const dto = await accommodation.getMemberAccommodation(MEMBER_1);
    expect(dto.current?.assigned_by).toEqual({ display_name: 'Utilisateur inconnu' });

    harness.state.tables.rooms = [];
    const withoutRoom = await accommodation.getMemberAccommodation(MEMBER_1);
    expect(withoutRoom.current).toBeNull();
    expect(withoutRoom.history[0]).toMatchObject({ block: null, room: null });
  });

  it('getRoomByNumber renvoie résidents et historique chronologique', async () => {
    const detail = await accommodation.getRoomByNumber({ block_id: 1, room_number: '101', include_history: true });

    expect(detail.room).toMatchObject({ id: 10, capacity: 2, occupied: 2, free: 0 });
    expect(detail.residents.map((resident) => resident.member_id)).toEqual(['KYO-001', 'KYO-002']);
    expect(detail.history?.map((row) => row.id)).toEqual(['a2', 'a1']);
    expect(detail.history?.[0]).toMatchObject({ member_id: 'KYO-002', status: 'active', notes: 'Initial' });
  });

  it('getRoomByNumber sans historique et avec recherche insensible à la casse', async () => {
    const detail = await accommodation.getRoomByNumber({ block_id: 2, room_number: '201' });
    expect(detail.room).toMatchObject({ id: 12, occupied: 1, free: 2 });
    expect(detail.history).toBeUndefined();
    await expect(accommodation.getRoomByNumber({ block_id: 3, room_number: '301' })).rejects.toMatchObject({
      status: 404, code: 'room_not_found',
    });
    await expect(accommodation.getRoomByNumber({ block_id: 999, room_number: '101' })).rejects.toMatchObject({
      status: 404, code: 'block_not_found',
    });
  });

  it('getOccupancy calcule totaux, taux de remplissage et membres non hébergés', async () => {
    const all = await accommodation.getOccupancy({});

    expect(all).toMatchObject({
      total_blocks: 3, total_rooms: 3, total_capacity: 6, total_occupied: 3, total_free: 3,
      unassigned_members_count: 2,
    });
    expect(all.by_block[0]).toMatchObject({
      block: { id: 1, name: 'Bloc A' }, rooms_count: 2, capacity: 3, occupied: 2, free: 1, fill_rate: 0.67,
    });
    expect(all.by_block[2].fill_rate).toBe(0);

    const one = await accommodation.getOccupancy({ block_id: 2 });
    expect(one).toMatchObject({ total_blocks: 1, total_rooms: 1, total_capacity: 3, total_occupied: 1 });
    expect(one.unassigned_members_count).toBe(2);
  });

  it('exportRoomsAsXlsx produit une feuille Chambres avec les résidents', async () => {
    const buffer = await accommodation.exportRoomsAsXlsx();
    const workbook = XLSX.read(buffer, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets.Chambres, { header: 1 });

    expect(workbook.SheetNames).toEqual(['Chambres']);
    expect(rows[0]).toEqual(['Bloc', 'N° Chambre', 'Capacité', 'Occupés', 'Libres', 'Résidents']);
    expect(rows[1].slice(0, 5)).toEqual(['Bloc A', '101', 2, 2, 0]);
    expect(String(rows[1][5])).toContain('Benzaid Amina (KYO-001)');
    expect(String(rows[1][5])).toContain('Boudiaf Karim (KYO-002)');

    const oneBlock = XLSX.read(await accommodation.exportRoomsAsXlsx(2), { type: 'buffer' });
    expect(XLSX.utils.sheet_to_json<string[]>(oneBlock.Sheets.Chambres, { header: 1 })).toHaveLength(2);
  });

  it('memberIdsWithActiveAssignment et hasActiveAssignment lisent les affectations actives', async () => {
    expect([...(await accommodation.memberIdsWithActiveAssignment())].sort()).toEqual([MEMBER_1, MEMBER_2, MEMBER_4].sort());
    expect(await accommodation.hasActiveAssignment(MEMBER_1)).toBe(true);
    expect(await accommodation.hasActiveAssignment(MEMBER_5)).toBe(false);

    harness.state.errors['room_assignments.select'] = { message: 'panne' };
    await expect(accommodation.hasActiveAssignment(MEMBER_1)).rejects.toMatchObject({
      status: 500, code: 'database_error',
    });
  });
});

/** Scénarios d'affectation batch. */
function batchHandler(overrides: {
  capacity?: string;
  members?: Array<{ id: string; exists?: boolean; alreadyAssigned?: boolean }>;
} = {}): SqlHandler {
  const base = {
    capacity: overrides.capacity ?? '2',
  };
  return (sql) => {
    if (sql.startsWith('SELECT id FROM public.members')) {
      if (!overrides.members) return { rows: [], rowCount: 0 };
      return { rows: overrides.members.map((m) => ({ id: m.id })), rowCount: overrides.members.length };
    }
    if (sql.includes('FOR UPDATE OF ra')) {
      if (!overrides.members) return { rows: [] };
      return { rows: overrides.members.map((m) => ({ id: 'old', room_id: '5', room_number: '105', block_id: '1', block_name: 'Bloc A' })), rowCount: overrides.members.length };
    }
    if (sql.includes('FROM public.rooms') && sql.includes('FOR UPDATE')) {
      return { rows: [{ id: 7, block_id: 1, room_number: '101', capacity: base.capacity }], rowCount: 1 };
    }
    if (sql.includes('room_assignments') && sql.includes('FOR UPDATE')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.startsWith('INSERT INTO public.room_assignments')) {
      return { rows: [{ id: 'assignment-1', room_id: '7', member_id: '11111111-1111-4111-8111-111111111111', status: 'active', assigned_at: new Date().toISOString(), assigned_by: '22222222-2222-4222-8222-222222222222', cancelled_at: null, notes: null }], rowCount: 1 };
    }
    return { rows: [] };
  };
};

describe('Hébergement — contrôleurs via le vrai routeur Express', () => {
  const as = (roles: string) => (req: any) => req.set('x-test-roles', roles);

  it('GET /blocks exige un JWT et renvoie les DTO', async () => {
    expect((await request(api).get('/api/accommodation/blocks')).status).toBe(401);
    const response = await as('member_manager')(request(api).get('/api/accommodation/blocks'));
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(3);
  });

  it('POST /blocks valide le DTO, journalise et applique les rôles', async () => {
    const invalid = await as('admin')(request(api).post('/api/accommodation/blocks').send({ name: ' ' }));
    expect(invalid.status).toBe(400);
    expect(invalid.body.error).toBe('validation_error');
    expect((await as('cashier')(request(api).post('/api/accommodation/blocks').send({ name: 'X' }))).status).toBe(403);

    const response = await as('accommodation_manager')(
      request(api).post('/api/accommodation/blocks').send({ name: 'Bloc D', description: 'Neuf' }),
    );
    expect(response.status).toBe(201);
    expect(response.body.block).toMatchObject({ id: 100, name: 'Bloc D', description: 'Neuf' });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: ACTOR, action: 'accommodation_block_created', entityTable: 'accommodation_blocks', entityId: '100',
    }));
  });

  it('PUT/DELETE /blocks exposent les conflits métier et auditent les succès', async () => {
    const updated = await as('admin')(
      request(api).put('/api/accommodation/blocks/1').send({ name: 'Bloc A bis' }),
    );
    expect(updated.status).toBe(200);
    expect(updated.body.block.name).toBe('Bloc A bis');
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'accommodation_block_updated' }));

    expect((await as('accommodation_manager')(request(api).delete('/api/accommodation/blocks/3'))).status).toBe(403);
    const conflict = await as('admin')(request(api).delete('/api/accommodation/blocks/1'));
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe('block_has_rooms');
    const deleted = await as('admin')(request(api).delete('/api/accommodation/blocks/3'));
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'accommodation_block_deleted', entityId: '3' }));
  });

  it('GET /rooms applique les filtres de requête', async () => {
    const response = await as('cashier')(
      request(api).get('/api/accommodation/rooms?block_id=1&include=residents&has_free_beds=false'),
    );
    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toMatchObject({ room_number: '101', is_full: true });
    expect(response.body.data[0].residents).toHaveLength(2);
    const missing = await as('admin')(request(api).get('/api/accommodation/rooms?block_id=999'));
    expect(missing.status).toBe(404);
    expect(missing.body.error).toBe('block_not_found');
  });

  it('POST/PUT/DELETE /rooms auditent et refusent une chambre avec historique', async () => {
    const created = await as('accommodation_manager')(
      request(api).post('/api/accommodation/rooms').send({ block_id: 2, room_number: '202', capacity: 4 }),
    );
    expect(created.status).toBe(201);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'accommodation_room_created', entityTable: 'rooms', entityId: '100',
    }));

    const updated = await as('admin')(request(api).put('/api/accommodation/rooms/11').send({ capacity: 2 }));
    expect(updated.status).toBe(200);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'accommodation_room_updated' }));

    const forbidden = await as('accommodation_manager')(request(api).delete('/api/accommodation/rooms/11'));
    expect(forbidden.status).toBe(403);
    const conflict = await as('admin')(request(api).delete('/api/accommodation/rooms/11'));
    expect(conflict.status).toBe(409);
    expect(conflict.body.error).toBe('room_has_assignments');
  });

  it('DELETE /rooms réservé aux admins supprime une chambre libre', async () => {
    harness.state.tables.room_assignments = [];
    const deleted = await as('admin')(request(api).delete('/api/accommodation/rooms/11'));
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ deleted: true });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'accommodation_room_deleted', entityId: '11' }));
  });

  it('GET /occupancy et GET /export/rooms répondent avec les bons en-têtes', async () => {
    const occupancy = await as('cashier')(request(api).get('/api/accommodation/occupancy?block_id=1'));
    expect(occupancy.status).toBe(200);
    expect(occupancy.body).toMatchObject({ total_blocks: 1, total_rooms: 2, total_occupied: 2 });

    const exportRequest = request(api)
      .get('/api/accommodation/export/rooms')
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    const exportResponse = await as('accommodation_manager')(exportRequest);
    expect(exportResponse.status).toBe(200);
    expect(exportResponse.headers['content-type']).toContain('spreadsheetml');
    expect(exportResponse.headers['content-disposition']).toContain('etat-hebergement-');
    expect(Buffer.isBuffer(exportResponse.body)).toBe(true);
    expect(exportResponse.body.length).toBeGreaterThan(0);
  });

  it('POST /assign et POST /assignments/:id/cancel passent par la transaction et l’audit', async () => {
    installPgClient();
    const assigned = await as('accommodation_manager')(
      request(api).post('/api/accommodation/assign').send({ member_id: MEMBER_1, room_id: 10 }),
    );
    expect(assigned.status).toBe(201);
    expect(assigned.body).toMatchObject({ replaced_previous: false, assignment: { status: 'active' } });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'room_assigned', entityTable: 'room_assignments', entityId: 'assignment-new',
    }));

    const cancelled = await as('accommodation_manager')(
      request(api).post('/api/accommodation/assignments/a2/cancel').send({ reason: 'Incident' }),
    );
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.assignment.status).toBe('cancelled');
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'room_assignment_cancelled', entityId: 'a2',
    }));
  });

  it('POST /assign-batch traite chaque membre individuellement (succès partiels, erreurs isolées)', async () => {
    installPgClient({
      members: [{ id: '11111111-1111-4111-8111-111111111111', exists: true }, { id: '11111112-1111-4111-8111-111111111112', exists: true }, { id: '11111113-1111-4111-8111-111111111113', exists: false }],
    });
    const batchResponse = await as('accommodation_manager')(
      request(api).post('/api/accommodation/assign-batch').send({ room_id: 10, member_ids: ['11111111-1111-4111-8111-111111111111', '11111112-1111-4111-8111-111111111112', '11111113-1111-4111-8111-111111111113'] }),
    );
    expect(batchResponse.status).toBe(200);
    expect(batchResponse.body.succeeded).toContain('11111111-1111-4111-8111-111111111111');
    expect(batchResponse.body.failed).toHaveLength(1);
    expect(batchResponse.body.failed[0].reason).toBe('member_not_found');
  });

  it('POST /assign-batch respecte le paramètre replace (annulation affectations précédentes)', async () => {
    installPgClient({
      members: [{ id: '11111111-1111-4111-8111-111111111111', alreadyAssigned: true }],
    });
    const batchResponse = await as('accommodation_manager')(
      request(api).post('/api/accommodation/assign-batch').send({ room_id: 10, member_ids: ['11111111-1111-4111-8111-111111111111'], replace: true }),
    );
    expect(batchResponse.status).toBe(200);
    expect(batchResponse.body.succeeded).toContain('11111111-1111-4111-8111-111111111111');
    expect(batchResponse.body.failed).toHaveLength(0);
  });

  it('GET /member/:memberId et GET /room exposent les recherches', async () => {
    const member = await as('cashier')(
      request(api).get('/api/accommodation/member/KYO-001?by=member_id'),
    );
    expect(member.status).toBe(200);
    expect(member.body.member.uuid).toBe(MEMBER_1);

    const room = await as('cashier')(
      request(api).get('/api/accommodation/room?block_id=1&room_number=101&include_history=true'),
    );
    expect(room.status).toBe(200);
    expect(room.body.history).toHaveLength(2);
  });

  it('renvoie 404 pour une route hébergement inconnue', async () => {
    const response = await as('admin')(request(api).get('/api/accommodation/inconnue'));
    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Route hébergement inconnue.');
  });
});
