/** Cache mémoire du dashboard comptable (TTL 5 min, jamais de montant en audit). */
const DASHBOARD_TTL_MS = 5 * 60 * 1000;

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const dashboards = new Map<string, CacheEntry<unknown>>();

export async function withAccountingCache<T>(key: string, load: () => Promise<T>): Promise<T> {
  const cached = dashboards.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data as T;
  }
  const data = await load();
  dashboards.set(key, { data, expiresAt: Date.now() + DASHBOARD_TTL_MS });
  return data;
}

/** Appelé après chaque mutation paiement/reçu ayant fait l'objet d'un COMMIT. */
export function invalidateAccountingCache(): void {
  dashboards.clear();
}

/** Utilitaire de test : nombre d'entrées encore valides. */
export function accountingCacheSize(): number {
  const now = Date.now();
  for (const [key, entry] of dashboards) {
    if (entry.expiresAt <= now) dashboards.delete(key);
  }
  return dashboards.size;
}
