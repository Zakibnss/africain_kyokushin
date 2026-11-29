-- ------------------------------------------------------------
-- PHASE 6 — BUCKET STORAGE PRIVÉ POUR LES REÇUS
-- ------------------------------------------------------------
-- Le backend (service_role) est le seul à pouvoir lire/écrire dans ce bucket.
-- Aucune politique Storage publique n'est créée : les fichiers ne sont
-- accessibles que via une URL signée de courte durée (1 h) générée par
-- GET /api/receipts/:id/pdf.
--
-- Chemin des fichiers : receipts/{receipt_number}.pdf
-- Aucune purge automatique : les reçus sont conservés ad vitam.
-- ------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('receipts', 'receipts', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- Aucune politique RLS sur storage.objects pour ce bucket :
-- ni SELECT public, ni INSERT/UPDATE/DELETE public. service_role contourne RLS.
--
-- Vérification attendue après exécution :
--   SELECT id, public FROM storage.buckets WHERE id = 'receipts';
--   -- receipts | false
--   SELECT policyname FROM pg_policies
--    WHERE schemaname = 'storage' AND tablename = 'objects'
--      AND policyname ILIKE '%receipt%';
--   -- 0 ligne
