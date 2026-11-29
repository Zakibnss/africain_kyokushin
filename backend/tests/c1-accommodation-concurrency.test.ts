import { beforeEach, describe, expect, it, vi } from 'vitest';

// On espionne le Pool réel : le VRAI withTransaction (BEGIN/COMMIT/ROLLBACK)
// reste exécuté, seul le client pg est remplacé.
vi.mock('../src/services/supabaseAdmin', async () => {
  const { fakeSupabase } = await import('./helpers/mocks');
  return { supabaseAdmin: fakeSupabase() };
});

import { db } from '../src/services/db';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import {
  assignMember,
  deleteRoom,
  updateRoom,
} from '../src/modules/accommodation/accommodation.service';
import { AppError } from '../src/types/errors';
import { fakeClient, type SqlHandler } from './helpers/mocks';

/** Builder Supabase qui distingue lecture unitaire (.eq) et liste (.order). */
function tableBuilder(single: unknown, list: unknown[]) {
  const state = { ordered: false };
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'maybeSingle', 'single', 'delete', 'update', 'insert']) {
    builder[method] = vi.fn(() => builder);
  }
  builder.order = vi.fn(() => { state.ordered = true; return builder; });
  builder.limit = vi.fn(() => builder);
  builder.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: state.ordered ? list : single, error: null }).then(resolve);
  return builder as never;
}

const MEMBER = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';
const ROOM = 7;

function clientFor(handler: SqlHandler, journal: string[]) {
  const client = fakeClient(handler, journal);
  vi.mocked(db.connect).mockResolvedValue(client as never);
  return client;
}

function assignHandler(overrides: {
  capacity?: string;
  active?: Array<Record<string, unknown>>;
  occupied?: number;
} = {}): SqlHandler {
  return (sql) => {
    if (sql.startsWith('SELECT id FROM public.members')) {
      return { rows: [{ id: MEMBER }], rowCount: 1 };
    }
    if (sql.includes('FOR UPDATE OF ra')) {
      return { rows: overrides.active ?? [] };
    }
    if (sql.includes('FROM public.rooms') && sql.includes('FOR UPDATE')) {
      return {
        rows: [{ id: ROOM, block_id: 1, room_number: '101', capacity: overrides.capacity ?? '2' }],
        rowCount: 1,
      };
    }
    if (sql.includes('room_assignments') && sql.includes('FOR UPDATE')) {
      return { rows: [], rowCount: overrides.occupied ?? 0 };
    }
    if (sql.startsWith('INSERT INTO public.room_assignments')) {
      return {
        rows: [{
          id: 'assignment-1', room_id: String(ROOM), member_id: MEMBER, status: 'active',
          assigned_at: new Date().toISOString(), assigned_by: ACTOR, cancelled_at: null, notes: null,
        }],
        rowCount: 1,
      };
    }
    return { rows: [] };
  };
}

describe('C.1 — concurrence hébergement (verrouillage + transaction)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(db, 'query').mockResolvedValue({ rows: [], rowCount: 0 } as never);
    vi.spyOn(db, 'connect').mockResolvedValue({} as never);
  });

  it('sérialise l’affectation par SELECT ... FOR UPDATE et valide la transaction', async () => {
    const journal: string[] = [];
    clientFor(assignHandler({ capacity: '2', occupied: 1 }), journal);

    const result = await assignMember({ room_id: ROOM, member_id: MEMBER, notes: null }, ACTOR);

    expect(result.replaced_previous).toBe(false);
    expect(result.assignment.status).toBe('active');
    expect(result.assignment.room_id).toBe(ROOM);
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('COMMIT');
    expect(journal.some((entry) => entry.includes('FROM public.rooms') && entry.includes('FOR UPDATE'))).toBe(true);
    expect(journal.some((entry) => entry.includes('room_assignments') && entry.includes('FOR UPDATE'))).toBe(true);
    expect(journal.some((entry) => entry.includes('FOR UPDATE OF ra'))).toBe(true);
    const insertIndex = journal.findIndex((entry) => entry.startsWith('INSERT INTO public.room_assignments'));
    const lockIndex = journal.findIndex((entry) => entry.includes('room_assignments') && entry.includes('FOR UPDATE'));
    expect(lockIndex).toBeLessThan(insertIndex);
  });

  it('refuse la surcapacité et rollback sans COMMIT', async () => {
    const journal: string[] = [];
    clientFor(assignHandler({ capacity: '1', occupied: 1 }), journal);

    await expect(
      assignMember({ room_id: ROOM, member_id: MEMBER, notes: null }, ACTOR),
    ).rejects.toMatchObject({ status: 409, code: 'room_capacity_exceeded' });
    expect(journal).toContain('BEGIN');
    expect(journal).toContain('ROLLBACK');
    expect(journal).not.toContain('COMMIT');
  });

  it('refuse une seconde affectation active sans remplacement', async () => {
    const journal: string[] = [];
    clientFor(assignHandler({
      active: [{
        id: 'old', room_id: '5', notes: null, room_number: '105',
        block_id: '1', block_name: 'Bloc A',
      }],
    }), journal);

    await expect(
      assignMember({ room_id: ROOM, member_id: MEMBER, notes: null }, ACTOR),
    ).rejects.toMatchObject({
      status: 409,
      code: 'member_already_assigned',
      details: { current_room: { room_number: '105' } },
    });
    expect(journal).toContain('ROLLBACK');
  });

  it('annule l’affectation précédente dans la même transaction sur replace', async () => {
    const journal: string[] = [];
    clientFor(assignHandler({
      active: [{
        id: 'old', room_id: '5', notes: 'Initial', room_number: '105',
        block_id: '1', block_name: 'Bloc A',
      }],
      occupied: 0,
    }), journal);

    const result = await assignMember(
      { room_id: ROOM, member_id: MEMBER, replace: true, notes: 'Changement' },
      ACTOR,
    );

    expect(result.replaced_previous).toBe(true);
    expect(journal.some((entry) => entry.startsWith('UPDATE public.room_assignments') && entry.includes("'cancelled'"))).toBe(true);
    expect(journal).toContain('COMMIT');
  });

  it('interdit de réduire la capacité sous l’occupation actuelle', async () => {
    const room = { id: ROOM, block_id: 1, room_number: '101', capacity: 4 };
    const assignments = [
      { id: 'a', room_id: String(ROOM), member_id: MEMBER, status: 'active' },
      { id: 'b', room_id: String(ROOM), member_id: MEMBER, status: 'active' },
    ];
    vi.mocked(supabaseAdmin.from).mockImplementation((table: string) =>
      table === 'rooms' ? tableBuilder(room, [room]) : tableBuilder(null, assignments),
    );

    await expect(updateRoom(ROOM, { capacity: 1 })).rejects.toMatchObject({
      status: 409,
      code: 'capacity_below_occupancy',
      details: { occupied: 2 },
    });
  });

  it('conserve l’historique : suppression refusée si la chambre a des affectations', async () => {
    const room = { id: ROOM, block_id: 1, room_number: '101', capacity: 2 };
    const assignment = { id: 'a', room_id: String(ROOM), status: 'cancelled' };
    vi.mocked(supabaseAdmin.from).mockImplementation((table: string) =>
      table === 'rooms' ? tableBuilder(room, [room]) : tableBuilder(null, [assignment]),
    );

    await expect(deleteRoom(ROOM)).rejects.toBeInstanceOf(AppError);
    await expect(deleteRoom(ROOM)).rejects.toMatchObject({ code: 'room_has_assignments' });
  });
});
