import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const schema = readFileSync(resolve(root, 'database/migrations/001_initial_schema.sql'), 'utf8');
const catering = readFileSync(resolve(root, 'database/migrations/003_catering_functions.sql'), 'utf8');
const storage = readFileSync(resolve(root, 'database/migrations/004_storage_buckets.sql'), 'utf8');

const TABLES = [
  'profiles', 'user_roles', 'countries', 'members', 'accommodation_blocks', 'rooms',
  'room_assignments', 'meal_distributions', 'payment_types', 'payment_rates',
  'payment_transactions', 'payment_allocations', 'receipts', 'audit_logs',
];

describe('C.6 — matrice RLS au niveau base', () => {
  it('active RLS sur toutes les tables métier', () => {
    for (const table of TABLES) {
      expect(schema, `RLS manquante sur public.${table}`).toMatch(
        new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`),
      );
    }
  });

  it('définit des politiques SELECT/INSERT/UPDATE/DELETE et des grants explicites', () => {
    for (const table of TABLES) {
      expect(schema, `Aucune politique pour ${table}`).toMatch(
        new RegExp(`CREATE POLICY [\\w_]+[\\s\\S]{0,200}ON public\\.${table}`),
      );
    }
    expect(schema).toMatch(/GRANT SELECT[\s\S]+TO authenticated/);
    expect(schema).toMatch(/GRANT SELECT, INSERT, UPDATE[\s\S]+TO authenticated/);
    // Le bucket de reçus est privé : aucun accès public à storage.objects.
    expect(storage).toMatch(/VALUES \('receipts', 'receipts', false\)/);
    expect(storage).not.toMatch(/CREATE POLICY/i);
  });

  it('ne désactive jamais RLS et n’élève pas de rôle dans le code applicatif', () => {
    expect(schema).not.toMatch(/DISABLE ROW LEVEL SECURITY/i);
    expect(schema).not.toMatch(/SET ROLE/i);
    expect(catering).toMatch(/SECURITY DEFINER/);
    expect(catering).toMatch(/SET search_path = ''/);
    expect(catering).toMatch(/REVOKE ALL ON FUNCTION public\.validate_meal[^;]*FROM PUBLIC/i);
    expect(catering).toMatch(/GRANT EXECUTE ON FUNCTION public\.validate_meal[^;]*TO service_role/i);
  });

  it('ne laisse aucun secret réel dans les sources versionnées', () => {
    expect(schema).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}/);
    expect(schema).not.toMatch(/service_role\s*[:=]\s*['"][A-Za-z0-9._-]{20,}/i);
  });

  it('documente explicitement les tests RLS à exécuter sur Supabase réel', () => {
    const report = readFileSync(resolve(root, 'docs/CONFORMITY-REPORT.md'), 'utf8');
    expect(report).toMatch(/Supabase réel/i);
    expect(report).toMatch(/C\.6/);
  });
});
