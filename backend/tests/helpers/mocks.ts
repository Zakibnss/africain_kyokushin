import { vi } from 'vitest';

/** Résultat simplifié d'une requête pg (compatible avec les services testés). */
export interface QueryReply {
  rows?: Array<Record<string, unknown>>;
  rowCount?: number | null;
}

export type SqlHandler = (sql: string, params: unknown[]) => QueryReply | Promise<QueryReply>;

export const normalizeSql = (sql: string): string => sql.replace(/\s+/g, ' ').trim();

/** Implémentation de `db.query` ou `client.query` pilotée par le SQL reçu. */
export function queryFrom(handler: SqlHandler) {
  return vi.fn(async (sql: string, params: unknown[] = []) => {
    const reply = await handler(normalizeSql(sql), params);
    return {
      rows: reply.rows ?? [],
      rowCount: reply.rowCount ?? reply.rows?.length ?? null,
      fields: [],
      command: '',
      rowAsArray: false,
    };
  });
}

/** Client pg factice pour exercer le VRAI `withTransaction` (BEGIN/COMMIT/ROLLBACK). */
export function fakeClient(handler: SqlHandler, journal: string[] = []) {
  const query = queryFrom(async (sql, params) => {
    journal.push(normalizeSql(sql));
    return handler(sql, params);
  });
  return { query, release: vi.fn(), journal };
}

/**
 * Builder Supabase thenable : chaque méthode chaînée renvoie le builder,
 * et `await builder` résout le résultat fourni. Aucun réseau n'est utilisé.
 */
export function chain(result: { data?: unknown; error?: unknown; count?: number | null } = {}) {
  const builder: Record<string, unknown> = {};
  const methods = [
    'select', 'insert', 'update', 'delete', 'eq', 'is', 'in', 'gte', 'lte',
    'order', 'limit', 'maybeSingle', 'single', 'contains', 'or', 'ilike',
  ];
  for (const method of methods) {
    builder[method] = vi.fn(() => builder);
  }
  builder.then = (
    resolve: (value: unknown) => unknown,
    reject?: (reason: unknown) => unknown,
  ) => Promise.resolve({ data: result.data ?? null, error: result.error ?? null, count: result.count ?? null }).then(resolve, reject);
  return builder;
}

/** Mock complet du client service_role (aucune valeur secrète manipulée). */
export function fakeSupabase(overrides: {
  from?: (table: string) => unknown;
  rpc?: (name: string, args: Record<string, unknown>) => unknown;
  getUser?: (token: string) => unknown;
  storage?: unknown;
} = {}) {
  const builder = chain();
  return {
    auth: {
      getUser: vi.fn(async (token: string) =>
        overrides.getUser ? overrides.getUser(token) : { data: { user: null }, error: null },
      ),
      signInWithPassword: vi.fn(async () => ({ data: {}, error: new Error('mock') })),
      admin: {
        createUser: vi.fn(async () => ({ data: { user: null }, error: null })),
        deleteUser: vi.fn(async () => ({ error: null })),
      },
    },
    from: vi.fn((table: string) =>
      overrides.from ? overrides.from(table) : builder,
    ),
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) =>
      overrides.rpc ? overrides.rpc(name, args) : { data: [], error: null },
    ),
    storage: overrides.storage ?? {
      from: vi.fn(() => ({
        upload: vi.fn(async () => ({ error: null })),
        download: vi.fn(async () => ({ data: new Blob(['pdf']), error: null })),
        createSignedUrl: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/pdf' }, error: null })),
        remove: vi.fn(async () => ({ error: null })),
      })),
    },
  };
}

/** Réponse HTTP factice supertest-compatible pour les contrôleurs mockés. */
export function okHandler(_req: unknown, res: { status: (code: number) => { json: (body: unknown) => void } }): void {
  res.status(200).json({ ok: true });
}
