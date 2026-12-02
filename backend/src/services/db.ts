import { Pool, type PoolClient } from 'pg';
import { env } from '../config/env';

/**
 * Connexion PostgreSQL directe, strictement backend.
 *
 * RLS n'est PAS désactivée : le rôle utilisé dans DATABASE_URL est un rôle
 * de service de confiance (équivalent de service_role), tout comme le client
 * Supabase admin. Cette connexion est STRICTEMENT réservée aux transactions
 * multi-requêtes : import Excel (Phase 2), affectation hébergement (Phase 3)
 * et paiements (Phase 5). Toutes les autres écritures passent par
 * `supabaseAdmin`.
 *
 * Aucun token QR n'est jamais envoyé dans une requête SQL ni journalisé ici.
 */
export const db = new Pool({
  connectionString: env.DATABASE_URL,
  // Une seule connexion par instance de fonction : en serverless, chaque
  // invocation est un processus court et le pool ne doit pas être dimensionné
  // comme un serveur Node classique.
  max: 1,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
});

db.on('error', (err: Error) => {
  console.error('[db] Erreur de pool PostgreSQL :', err.message);
});

/** Exécute `fn` dans une transaction, avec ROLLBACK sur toute erreur. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
