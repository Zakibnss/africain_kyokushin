-- ============================================================
-- KYOKUSHIN EVENT MANAGER — PRIVILÈGES service_role
-- ============================================================
-- Le backend appelle PostgREST avec la clé service_role (RLS contourné).
-- Sans ces GRANT, toute lecture échoue avec 42501 « permission denied for
-- table ... » ; loadIdentity() renvoie alors null et /api/auth/login
-- répond 401 account_disabled même avec un profil actif.
--
-- À exécuter dans le SQL Editor Supabase (rôle postgres) sur une base déjà
-- initialisée. Les mêmes privilèges sont intégrés à 001_initial_schema.sql
-- pour les installations neuves.
-- ============================================================

GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;
