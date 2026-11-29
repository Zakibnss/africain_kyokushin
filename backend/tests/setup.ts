/**
 * Environnement fictif — AUCUN secret réel, AUCUNE connexion réseau.
 * `src/config/env.ts` valide ces variables au moment de l'import : elles doivent
 * donc être positionnées avant le chargement de l'application par Vitest.
 */
process.env.SUPABASE_URL = 'https://test-project.supabase.co';
process.env.SUPABASE_ANON_KEY = 'test-anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.SUPABASE_JWT_SECRET = 'test-jwt-secret';
process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test';
process.env.PORT = '4000';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.PUBLIC_BASE_URL = 'http://localhost:5173';
process.env.TIMEZONE = 'Africa/Algiers';
process.env.NODE_ENV = process.env.NODE_ENV ?? 'test';
