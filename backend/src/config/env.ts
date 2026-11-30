import 'dotenv/config';
import { z } from 'zod';

/**
 * Validation stricte de TOUTES les variables d'environnement au démarrage.
 * Si une variable manque ou est invalide, le processus refuse de démarrer.
 */
const envSchema = z.object({
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_JWT_SECRET: z.string().min(1),
  // Connexion PostgreSQL directe (backend only) : utilisée uniquement pour
  // les transactions d'import. RLS reste activée, aucun SET ROLE ici.
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().min(1).max(65535),
  FRONTEND_URL: z.string().url(),
  PUBLIC_BASE_URL: z.string().url(),
  TIMEZONE: z.string().min(1),
  // Seuil de l'alerte `large_transaction` du dashboard comptable (DZD).
  ACCOUNTING_LARGE_TRANSACTION_THRESHOLD: z.coerce.number().positive().default(500_000),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const invalid = parsed.error.issues
    .map((issue) => `  - ${issue.path.join('.') || '(racine)'} : ${issue.message}`)
    .join('\n');
  console.error(`[config] Variables d'environnement invalides ou manquantes :\n${invalid}`);
  throw new Error("Configuration_backend_invalide");
}

export const env = {
  ...parsed.data,
  isProduction: process.env.NODE_ENV === 'production',
};
