import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Couverture ciblée du module restauration.
 * RPC `validate_meal`, tables Supabase et contrôleurs sont simulés en mémoire :
 * aucun réseau, aucune base réelle, aucune variable secrète.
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
      id: '44444444-4444-4444-8444-444444444444',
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
import * as catering from '../src/modules/catering/catering.service';
import { cateringRouter } from '../src/modules/catering/catering.routes';
import { logAudit } from '../src/services/audit.service';
import { supabaseAdmin } from '../src/services/supabaseAdmin';
import { algiersDate } from '../src/utils/time';
import { chain } from './helpers/mocks';

type Row = Record<string, any>;
type DbError = { message: string; code?: string };
type RpcReply = { data?: unknown; error?: DbError | null };

interface Frame {
  op: 'select' | 'insert' | 'update' | 'delete';
  payload?: any;
  filters: Array<{ column: string; value: unknown }>;
  ranges: Array<{ column: string; value: unknown; kind: 'gte' | 'lte' }>;
  order?: { column: string; options?: { ascending?: boolean } };
  terminal?: 'single' | 'maybeSingle';
}

function createHarness(initial: Record<string, Row[]>) {
  const state = {
    tables: JSON.parse(JSON.stringify(initial)) as Record<string, Row[]>,
    errors: {} as Record<string, DbError>,
    rpcCalls: [] as Array<{ name: string; args: Record<string, unknown> }>,
    rpc: undefined as undefined | ((name: string, args: Record<string, unknown>) => RpcReply),
  };

  const matches = (row: Row, frame: Frame): boolean =>
    frame.filters.every((filter) => String(row[filter.column] ?? '') === String(filter.value ?? '')) &&
    frame.ranges.every((range) => {
      const left = String(row[range.column] ?? '');
      const right = String(range.value ?? '');
      return range.kind === 'gte' ? left >= right : left <= right;
    });

  const execute = (table: string, frame: Frame) => {
    const failure = state.errors[`${table}.${frame.op}`];
    if (failure) return { data: null, error: failure, count: null };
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
      if (frame.terminal === 'maybeSingle' || frame.terminal === 'single') {
        return { data: result[0] ?? null, error: null, count: result.length };
      }
      return { data: result, error: null, count: result.length };
    }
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
    builder.select = link(() => { frame.terminal = undefined; });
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

  const rpc = (name: string, args: Record<string, unknown>): RpcReply => {
    state.rpcCalls.push({ name, args });
    return state.rpc?.(name, args) ?? { data: [], error: null };
  };

  return { state, from, rpc };
}

type Harness = ReturnType<typeof createHarness>;

const TODAY = algiersDate();
const ACTOR_A = '44444444-4444-4444-8444-444444444444';
const ACTOR_B = '77777777-7777-4777-8777-777777777777';
const MEMBER_1 = '33333333-3333-4333-8333-333333333333';
const MEMBER_2 = '55555555-5555-4555-8555-555555555555';
const MEMBER_3 = '66666666-6666-4666-8666-666666666666';

/** Même arithmétique calendaire UTC que le service (J±n, hors fuseau machine). */
function day(offset: number): string {
  const date = new Date(`${TODAY}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function distribution(id: string, memberId: string, mealDate: string, meal: string, at: string, validator: string | null, notes: string | null): Row {
  return { id, member_id: memberId, meal_date: mealDate, meal, validated_at: at, validated_by: validator, notes };
}

function fixture(): Record<string, Row[]> {
  return {
    members: [
      {
        id: MEMBER_1, member_id: 'KYO-001', first_name: 'Amina', last_name: 'Benzaid',
        country_id: '1', role: 'athlete', countries: { id: '1', name: 'Algérie', iso2: ' DZ ' },
      },
      {
        id: MEMBER_2, member_id: 'KYO-002', first_name: 'Karim', last_name: 'Boudiaf',
        country_id: null, role: 'athlete', countries: null,
      },
      {
        id: MEMBER_3, member_id: 'KYO-003', first_name: 'Nadia', last_name: 'Cherif',
        country_id: 2, role: 'coach', countries: { id: 2, name: 'France', iso2: 'FR' },
      },
    ],
    profiles: [
      { user_id: ACTOR_A, display_name: 'Agent Restauration' },
      { user_id: ACTOR_B, display_name: '   ' },
    ],
    meal_distributions: [
      distribution('d1', MEMBER_1, TODAY, 'lunch', `${TODAY}T12:30:00Z`, ACTOR_A, 'n1'),
      distribution('d2', MEMBER_2, TODAY, 'lunch', `${TODAY}T12:00:00Z`, null, null),
      distribution('d3', MEMBER_1, TODAY, 'breakfast', `${TODAY}T08:00:00Z`, ACTOR_B, 'n3'),
      distribution('d4', MEMBER_3, TODAY, 'dinner', `${TODAY}T19:00:00Z`, ACTOR_A, null),
      distribution('d5', MEMBER_1, day(-1), 'breakfast', `${day(-1)}T08:00:00Z`, ACTOR_A, 'rattrapage'),
      distribution('d6', MEMBER_2, day(-10), 'lunch', `${day(-10)}T12:00:00Z`, ACTOR_A, null),
    ],
  };
}

let harness: Harness;

const api = express();
api.use(express.json());
api.use('/api/catering', cateringRouter);
api.use(errorHandler);

beforeEach(() => {
  vi.restoreAllMocks();
  harness = createHarness(fixture());
  harness.state.rpc = () => ({
    data: [{ inserted: true, distribution_id: 'new-dist', validated_at: `${TODAY}T12:00:00Z` }],
    error: null,
  });
  vi.mocked(supabaseAdmin.from).mockReset();
  vi.mocked(supabaseAdmin.from).mockImplementation((table: string) => harness.from(table) as never);
  vi.mocked(supabaseAdmin.rpc).mockReset();
  vi.mocked(supabaseAdmin.rpc).mockImplementation(async (name: string, args: Record<string, unknown>) =>
    harness.rpc(name, args) as never,
  );
  vi.mocked(logAudit).mockReset();
  vi.mocked(logAudit).mockResolvedValue(undefined);
});

const insertedReply = (id = 'new-dist') => ({
  data: [{ inserted: true, distribution_id: id, validated_at: `${TODAY}T12:00:00Z` }],
  error: null,
});
const conflictReply = (id = 'd1') => ({
  data: [{ inserted: false, distribution_id: id, validated_at: `${TODAY}T12:00:00Z` }],
  error: null,
});

describe('Restauration — validateMeal (RPC atomique)', () => {
  it('insère par UUID, transmet tous les paramètres RPC et renvoie le DTO membre', async () => {
    const result = await catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch', notes: 'Plateau 2' }, ACTOR_A,
    );

    expect(result.inserted).toBe(true);
    expect(result.distribution).toMatchObject({
      id: 'new-dist', member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch',
      validated_at: `${TODAY}T12:00:00.000Z`,
    });
    expect(result.member).toMatchObject({
      member_id: MEMBER_1, member_code: 'KYO-001', role: 'athlete',
      country: { id: 1, name: 'Algérie', iso2: 'DZ' },
    });
    expect(result.validated_by_name).toBeUndefined();
    expect(harness.state.rpcCalls).toHaveLength(1);
    expect(harness.state.rpcCalls[0]).toEqual({
      name: 'validate_meal',
      args: {
        p_member_id: MEMBER_1, p_meal_date: TODAY, p_meal: 'lunch',
        p_validated_by: ACTOR_A, p_notes: 'Plateau 2',
      },
    });
  });

  it('résout le membre par code fonctionnel (trim/majuscules) et normalise notes', async () => {
    const result = await catering.validateMeal(
      { member_code: '  kyo-002  ', meal_date: TODAY, meal: 'dinner' }, ACTOR_A,
    );

    expect(result.member.member_code).toBe('KYO-002');
    expect(result.member.country).toBeNull();
    expect(harness.state.rpcCalls[0].args.p_notes).toBeNull();
    expect(harness.state.rpcCalls[0].args.p_member_id).toBe(MEMBER_2);
  });

  it('sur conflit lit le validateur d’origine après la RPC', async () => {
    harness.state.rpc = () => conflictReply();

    const result = await catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' }, ACTOR_B,
    );

    expect(result.inserted).toBe(false);
    expect(result.validated_by_name).toBe('Agent Restauration');
    const rpcOrder = vi.mocked(supabaseAdmin.rpc).mock.invocationCallOrder[0]!;
    const readOrder = vi.mocked(supabaseAdmin.from).mock.invocationCallOrder[1]!;
    expect(rpcOrder).toBeLessThan(readOrder);
  });

  it('sur conflit gère validateur absent ou profil manquant', async () => {
    harness.state.rpc = () => conflictReply('d2');
    const withoutValidator = await catering.validateMeal(
      { member_id: MEMBER_2, meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    );
    expect(withoutValidator.validated_by_name).toBeUndefined();

    harness.state.rpc = () => conflictReply('d4');
    harness.state.tables.meal_distributions.find((row) => row.id === 'd4').validated_by = 'ghost';
    const unknownProfile = await catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    );
    expect(unknownProfile.validated_by_name).toBe('Utilisateur inconnu');

    harness.state.tables.meal_distributions.find((row) => row.id === 'd4').validated_by = ACTOR_B;
    const blankProfile = await catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    );
    expect(blankProfile.validated_by_name).toBe('Utilisateur inconnu');
  });

  it('accepte les bornes J-7 / J+7 et rejette une date hors fenêtre', async () => {
    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: day(-7), meal: 'lunch' }, ACTOR_A,
    )).resolves.toMatchObject({ inserted: true });
    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: day(7), meal: 'lunch' }, ACTOR_A,
    )).resolves.toMatchObject({ inserted: true });

    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: day(-8), meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({
      status: 400, code: 'date_out_of_range',
      details: { meal_date: day(-8), today: TODAY, min_date: day(-7), max_date: day(7) },
    });
    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: day(8), meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({ status: 400, code: 'date_out_of_range' });
    expect(harness.state.rpcCalls).toHaveLength(2);
  });

  it('refuse un UUID invalide, un code inconnu ou l’absence d’identifiant', async () => {
    await expect(catering.validateMeal(
      { member_id: 'pas-un-uuid', meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({ status: 404, code: 'member_not_found' });
    await expect(catering.validateMeal(
      { member_code: 'KYO-999', meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({ status: 404, code: 'member_not_found' });
    await expect(catering.validateMeal(
      { meal_date: TODAY, meal: 'lunch' } as any, ACTOR_A,
    )).rejects.toMatchObject({ status: 400, code: 'invalid_member' });
    expect(harness.state.rpcCalls).toHaveLength(0);
  });

  it('signale une RPC en erreur ou sans ligne', async () => {
    harness.state.rpc = () => ({ data: null, error: { message: 'rpc down' } });
    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({ status: 500, code: 'database_error', message: 'rpc down' });

    harness.state.rpc = () => ({ data: [], error: null });
    await expect(catering.validateMeal(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' }, ACTOR_A,
    )).rejects.toMatchObject({ status: 500, code: 'database_error' });
  });
});

describe('Restauration — getMealStatus', () => {
  it('indique un repas distribué et le nom du validateur', async () => {
    const status = await catering.getMealStatus({ member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' });

    expect(status).toMatchObject({
      status: 'distributed', meal_date: TODAY, meal: 'lunch',
      validated_at: `${TODAY}T12:30:00.000Z`, validated_by_name: 'Agent Restauration',
      member: { member_code: 'KYO-001' },
    });
  });

  it('remplace un profil vide par Utilisateur inconnu et gère l’absence de validateur', async () => {
    const blank = await catering.getMealStatus({ member_code: 'KYO-001', meal_date: TODAY, meal: 'breakfast' });
    expect(blank.validated_by_name).toBe('Utilisateur inconnu');

    const noValidator = await catering.getMealStatus({ member_id: MEMBER_2, meal_date: TODAY, meal: 'lunch' });
    expect(noValidator.status).toBe('distributed');
    expect(noValidator.validated_by_name).toBeUndefined();
  });

  it('indique un repas non distribué et propage les erreurs', async () => {
    const missing = await catering.getMealStatus({ member_id: MEMBER_1, meal_date: TODAY, meal: 'dinner' });
    expect(missing).toMatchObject({ status: 'not_distributed', meal: 'dinner' });
    expect(missing.validated_at).toBeUndefined();
    await expect(catering.getMealStatus(
      { member_code: 'KYO-999', meal_date: TODAY, meal: 'lunch' },
    )).rejects.toMatchObject({ status: 404, code: 'member_not_found' });

    vi.mocked(supabaseAdmin.from).mockImplementation(() => chain({ error: { message: 'panne' } }) as never);
    await expect(catering.getMealStatus(
      { member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch' },
    )).rejects.toMatchObject({ status: 500, code: 'database_error' });
  });
});

describe('Restauration — getReport', () => {
  it('sans meal, renvoie uniquement les totaux des trois repas', async () => {
    const report = await catering.getReport({ date: TODAY, page: 1, page_size: 50 });

    expect(report.date).toBe(TODAY);
    expect(report.totals).toEqual({
      breakfast: { distributed: 1, remaining: 2, total_expected: 3 },
      lunch: { distributed: 2, remaining: 1, total_expected: 3 },
      dinner: { distributed: 1, remaining: 2, total_expected: 3 },
    });
    expect(report.distributions).toBeUndefined();
    expect(report.not_distributed).toBeUndefined();
    expect(report.pagination).toBeUndefined();
  });

  it('filtre selon le rôle et ignore les distributions horsexpected', async () => {
    harness.state.tables.meal_distributions.push(
      distribution('d7', 'ghost-member', TODAY, 'lunch', `${TODAY}T13:00:00Z`, ACTOR_A, null),
    );
    const report = await catering.getReport({ date: TODAY, role: 'athlete', page: 1, page_size: 50 });

    expect(report.totals.lunch).toEqual({ distributed: 2, remaining: 0, total_expected: 2 });
    expect(report.totals.dinner).toEqual({ distributed: 0, remaining: 2, total_expected: 2 });
  });

  it('avec meal, pagine distributions et non-distribués et calcule total_pages', async () => {
    const first = await catering.getReport({ date: TODAY, meal: 'lunch', page: 1, page_size: 2 });

    expect(first.distributions?.map((row) => row.id)).toEqual(['d1', 'd2']);
    expect(first.distributions?.[0]).toMatchObject({
      member_code: 'KYO-001', first_name: 'Amina', last_name: 'Benzaid',
      country: { id: 1, iso2: 'DZ' }, role: 'athlete', validated_by_name: 'Agent Restauration',
    });
    expect(first.distributions?.[1].validated_by_name).toBe('Utilisateur inconnu');
    expect(first.not_distributed?.map((member) => member.member_code)).toEqual(['KYO-003']);
    expect(first.pagination).toEqual({
      page: 1, page_size: 2, total_distributed: 2, total_not_distributed: 1, total_pages: 1,
    });

    const second = await catering.getReport({ date: TODAY, meal: 'lunch', page: 2, page_size: 1 });
    expect(second.distributions?.map((row) => row.id)).toEqual(['d2']);
    expect(second.not_distributed).toEqual([]);
    expect(second.pagination).toMatchObject({ page: 2, total_pages: 2 });
  });

  it('trie les non distribués par nom et tolère un validateur inconnu', async () => {
    harness.state.tables.meal_distributions.find((row) => row.id === 'd4').validated_by = 'ghost';
    harness.state.tables.members[1].first_name = 'Zorro';
    const report = await catering.getReport({ date: TODAY, meal: 'dinner', page: 1, page_size: 50 });

    expect(report.distributions?.[0].validated_by_name).toBe('Utilisateur inconnu');
    expect(report.not_distributed?.map((member) => member.member_code)).toEqual(['KYO-001', 'KYO-002']);
    expect(report.pagination?.total_pages).toBe(1);
  });
});

describe('Restauration — getHistory', () => {
  it('utilise la fenêtre J-7..J par défaut et trie du plus récent au plus ancien', async () => {
    const history = await catering.getHistory({ member_id: MEMBER_1 });

    expect(history).toMatchObject({ from_date: day(-7), to_date: TODAY });
    expect(history.distributions.map((row) => row.id)).toEqual(['d1', 'd3', 'd5']);
    expect(history.distributions[2]).toMatchObject({
      meal_date: day(-1), meal: 'breakfast', validated_by_name: 'Agent Restauration', notes: 'rattrapage',
    });
  });

  it('accepte une période explicite de 60 jours et résout le membre par code', async () => {
    const history = await catering.getHistory({
      member_code: 'KYO-002', from_date: day(-60), to_date: TODAY,
    });
    expect(history.member.member_code).toBe('KYO-002');
    expect(history.distributions.map((row) => row.id)).toEqual(['d2', 'd6']);
    expect(history.distributions[1].validated_by_name).toBe('Agent Restauration');

    harness.state.tables.meal_distributions.find((row) => row.id === 'd6').validated_by = null;
    const noValidator = await catering.getHistory({
      member_id: MEMBER_2, from_date: day(-10), to_date: TODAY,
    });
    expect(noValidator.distributions[1].validated_by_name).toBe('Utilisateur inconnu');
  });

  it('refuse une période > 60 jours, inversée ou un membre inconnu', async () => {
    await expect(catering.getHistory({
      member_id: MEMBER_1, from_date: day(-61), to_date: TODAY,
    })).rejects.toMatchObject({
      status: 400, code: 'range_too_large', details: { from_date: day(-61), to_date: TODAY },
    });
    await expect(catering.getHistory({
      member_id: MEMBER_1, from_date: TODAY, to_date: day(-1),
    })).rejects.toMatchObject({ status: 400, code: 'invalid_range' });
    await expect(catering.getHistory({ member_code: 'KYO-999' })).rejects.toMatchObject({
      status: 404, code: 'member_not_found',
    });
  });
});

describe('Restauration — exportMealsAsXlsx', () => {
  it('produit deux feuilles, les distribués triés et les absents triés par nom', async () => {
    const workbook = XLSX.read(await catering.exportMealsAsXlsx({ date: TODAY, meal: 'lunch' }), { type: 'buffer' });

    expect(workbook.SheetNames).toEqual(['Distribués', 'Non distribués']);
    const served = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Distribués'], { header: 1 });
    const missing = XLSX.utils.sheet_to_json<string[]>(workbook.Sheets['Non distribués'], { header: 1 });
    expect(served[0]).toEqual(['ID', 'Prénom', 'Nom', 'Pays', 'Rôle', 'Heure', 'Validé par']);
    expect(served[1].slice(0, 5)).toEqual(['KYO-001', 'Amina', 'Benzaid', 'Algérie', 'athlete']);
    expect(served[1][5]).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
    expect(served[1][6]).toBe('Agent Restauration');
    expect(served[2][6]).toBe('Utilisateur inconnu');
    expect(missing[1]).toEqual(['KYO-003', 'Nadia', 'Cherif', 'France', 'coach']);
  });
});

describe('Restauration — contrôleurs via le vrai routeur Express', () => {
  const as = (roles: string) => (req: any) => req.set('x-test-roles', roles);

  it('GET /status et GET /reports renvoient les DTO de service', async () => {
    const status = await as('cashier')(
      request(api).get(`/api/catering/status?member_code=KYO-001&meal_date=${TODAY}&meal=lunch`),
    );
    expect(status.status).toBe(200);
    expect(status.body.status).toBe('distributed');
    expect(status.body.validated_by_name).toBe('Agent Restauration');

    const report = await as('member_manager')(
      request(api).get(`/api/catering/reports?date=${TODAY}&meal=lunch&page=1&page_size=1`),
    );
    expect(report.status).toBe(200);
    expect(report.body.pagination).toMatchObject({ page: 1, total_distributed: 2 });
    expect(report.body.distributions).toHaveLength(1);
  });

  it('GET /history et GET /export répondent avec les bornes et en-têtes attendus', async () => {
    const history = await as('catering_manager')(
      request(api).get(`/api/catering/history?member_code=KYO-001&from_date=${day(-7)}&to_date=${TODAY}`),
    );
    expect(history.status).toBe(200);
    expect(history.body.distributions).toHaveLength(3);

    const exportRequest = request(api)
      .get(`/api/catering/export?date=${TODAY}&meal=lunch`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    const exported = await as('catering_manager')(exportRequest);
    expect(exported.status).toBe(200);
    expect(exported.headers['content-type']).toContain('spreadsheetml');
    expect(exported.headers['content-disposition']).toContain(`repas-lunch-${TODAY}.xlsx`);
    expect(Buffer.isBuffer(exported.body)).toBe(true);
    expect(exported.body.length).toBeGreaterThan(0);
  });

  it('POST /validate insère, journalise et trace les validations hors date', async () => {
    const created = await as('catering_manager')(
      request(api).post('/api/catering/validate').send({
        member_id: MEMBER_1, meal_date: TODAY, meal: 'dinner',
      }),
    );
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ status: 'validated', distribution: { id: 'new-dist' } });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      actorId: ACTOR_A, action: 'meal_validated', entityTable: 'meal_distributions', entityId: 'new-dist',
      details: expect.objectContaining({ member_code: 'KYO-001', inserted: true }),
    }));

    const offDate = await as('admin')(
      request(api).post('/api/catering/validate').send({
        member_code: 'KYO-001', meal_date: day(-1), meal: 'breakfast',
      }),
    );
    expect(offDate.status).toBe(201);
    expect(logAudit).toHaveBeenCalledTimes(3);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'catering_validate_off_date', details: expect.objectContaining({ today: TODAY }),
    }));
  });

  it('POST /validate renvoie 409 sur doublon, 403 et 401 sans autorisation', async () => {
    harness.state.rpc = () => conflictReply();
    const duplicate = await as('catering_manager')(
      request(api).post('/api/catering/validate').send({
        member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch',
      }),
    );
    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({
      error: 'already_served', validated_by_name: 'Agent Restauration', status: 'already_served',
    });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'meal_validated' }));

    const forbidden = await as('cashier')(
      request(api).post('/api/catering/validate').send({
        member_id: MEMBER_1, meal_date: TODAY, meal: 'lunch',
      }),
    );
    expect(forbidden.status).toBe(403);
    expect((await request(api).post('/api/catering/validate').send({})).status).toBe(401);
  });

  it('valide les paramètres de requête et renvoie 404 sur route inconnue', async () => {
    const invalidDate = await as('admin')(
      request(api).get('/api/catering/reports?date=2026-99-99'),
    );
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.error).toBe('validation_error');

    const invalidMember = await as('admin')(
      request(api).get(`/api/catering/status?member_code=KYO-001&meal_date=${TODAY}&meal=brunch`),
    );
    expect(invalidMember.status).toBe(400);

    const unknown = await as('admin')(request(api).get('/api/catering/inconnue'));
    expect(unknown.status).toBe(404);
    expect(unknown.body.message).toBe('Route restauration inconnue.');
  });
});
