-- ============================================================
-- KYOKUSHIN EVENT MANAGER — SEED 999 : SCÉNARIO DE DÉMONSTRATION
-- Phase 9 — environnements de test / validation UNIQUEMENT
-- ============================================================
--
-- Objectif : fournir un jeu de données minimal mais cohérent pour rejouer les
-- scénarios C.1 à C.10 (hébergement, restauration, paiements, reçus, rapports,
-- statuts, QR) sans saisie manuelle.
--
-- IMPORTANT
--  - Ce seed n'est PAS destiné à la production.
--  - Aucun compte n'est créé dans auth.users : aucun mot de passe, token, hash
--    ou clé API n'est écrit dans ce fichier. Le premier administrateur doit être
--    créé via Supabase Auth puis promu avec database/seed/003_admin_user.sql
--    (script décommenté, UUID réel).
--  - Aucun QR n'est forgé à la main : le hash est généré par l'API et le PNG est
--    uploadé dans le bucket privé `qr-codes` via POST /api/qr/generate.
--  - Aucune écriture directe dans payment_transactions, payment_allocations,
--    receipts, meal_distributions, room_assignments ni audit_logs : ces
--    opérations doivent passer par l'API pour préserver audits et concurrence.
--
-- À exécuter APRÈS, dans cet ordre :
--   1. database/migrations/001_initial_schema.sql
--   2. database/seed/002_countries.sql
--   3. database/seed/003_admin_user.sql (décommenté, UUID du compte Auth)
--   4. database/migrations/003_catering_functions.sql
--   5. database/migrations/004_storage_buckets.sql
--   6. LE PRÉSENT FICHIER (999_test_scenario.sql)
--
-- Idempotent : ON CONFLICT DO NOTHING ou garde-fou NOT EXISTS. Relançable sans
-- doublon. Les identifiants métier sont déterministes (KYO-XXX, codes ISO2,
-- codes de paiement, noms de blocs, numéros de chambre) ; les UUID techniques
-- restent générés par gen_random_uuid() comme dans le schéma initial.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. PAYS (déjà présents après 002_countries.sql — no-op idempotent)
--    Les ids bigint sont résolus par ISO2, jamais codés en dur.
-- ------------------------------------------------------------

INSERT INTO public.countries (name, iso2)
VALUES
    ('Algérie', 'DZ'),
    ('Maroc',   'MA'),
    ('Tunisie', 'TN')
ON CONFLICT (iso2) DO NOTHING;

-- ------------------------------------------------------------
-- 2. TYPES DE PAIEMENT (déjà insérés par 001_initial_schema.sql)
--    Les cinq codes de public.payment_type_code sont garantis ici.
-- ------------------------------------------------------------

INSERT INTO public.payment_types (code, label)
VALUES
    ('kata',            'Kata'),
    ('kumite',          'Kumite'),
    ('accommodation',   'Hébergement'),
    ('technical_stage', 'Stage technique'),
    ('referee_stage',   'Stage arbitres')
ON CONFLICT (code) DO NOTHING;

-- ------------------------------------------------------------
-- 3. DIX MEMBRES DE DÉMONSTRATION
--    member_id (code fonctionnel) est déterministe : KYO-<ISO2>-<NNN>.
--    4 athlètes DZ/MA/TN, 2 coaches, 2 arbitres, 1 VIP : de quoi couvrir
--    les matrices de statuts et les filtres par pays/rôle.
-- ------------------------------------------------------------

WITH demo_members(member_code, first_name, last_name, iso2, member_role) AS (
    VALUES
        ('KYO-DZ-001', 'Amine',   'Benali',  'DZ', 'athlete'),
        ('KYO-DZ-002', 'Amina',   'Charmi',  'DZ', 'athlete'),
        ('KYO-DZ-003', 'Karim',   'Djabri',  'DZ', 'coach'),
        ('KYO-DZ-004', 'Sofia',   'Lounis',  'DZ', 'referee'),
        ('KYO-MA-005', 'Youssef', 'Idrissi', 'MA', 'athlete'),
        ('KYO-MA-006', 'Nadia',   'El Fassi','MA', 'athlete'),
        ('KYO-MA-007', 'Omar',    'Bennani', 'MA', 'coach'),
        ('KYO-TN-008', 'Ines',    'Trabelsi','TN', 'athlete'),
        ('KYO-TN-009', 'Mehdi',   'Slimani', 'TN', 'referee'),
        ('KYO-TN-010', 'Leila',   'Khelifi', 'TN', 'vip')
)
INSERT INTO public.members (member_id, first_name, last_name, country_id, role)
SELECT
    d.member_code,
    d.first_name,
    d.last_name,
    c.id,
    d.member_role::public.member_role
FROM demo_members d
JOIN public.countries c ON c.iso2 = d.iso2
ON CONFLICT (member_id) DO NOTHING;

-- ------------------------------------------------------------
-- 4. TARIFS DES CINQ TYPES DE PAIEMENT (devise DZD)
--    Priorité de résolution (payment-status.service.ts) :
--      pays + rôle  >  pays  >  rôle  >  défaut  >  0.
--    Les tarifs ci-dessous illustrent les quatre niveaux :
--      Kata DZ/athlète 5 000 ; Kata tous/athlète 6 000 ; Kata défaut 8 000.
--    valid_from = 2026-01-01, valid_to = NULL : actifs en permanence ensuite.
--    Le garde-fou NOT EXISTS évite tout doublon au relancement, même si un
--    montant a été modifié entre-temps dans l'interface.
-- ------------------------------------------------------------

WITH desired_rates(
    code, iso2, member_role, amount, valid_from
) AS (
    VALUES
        ('kata'::public.payment_type_code,            'DZ'::char(2), 'athlete'::public.member_role,  5000.00::numeric(12,2), DATE '2026-01-01'),
        ('kata'::public.payment_type_code,             NULL::char(2), 'athlete'::public.member_role,  6000.00::numeric(12,2), DATE '2026-01-01'),
        ('kata'::public.payment_type_code,             NULL::char(2),  NULL::public.member_role,      8000.00::numeric(12,2), DATE '2026-01-01'),
        ('kumite'::public.payment_type_code,          'DZ'::char(2), 'athlete'::public.member_role,  6000.00::numeric(12,2), DATE '2026-01-01'),
        ('kumite'::public.payment_type_code,           NULL::char(2), 'athlete'::public.member_role,  7000.00::numeric(12,2), DATE '2026-01-01'),
        ('kumite'::public.payment_type_code,           NULL::char(2),  NULL::public.member_role,      9000.00::numeric(12,2), DATE '2026-01-01'),
        ('accommodation'::public.payment_type_code,   'DZ'::char(2),  NULL::public.member_role,     12000.00::numeric(12,2), DATE '2026-01-01'),
        ('accommodation'::public.payment_type_code,    NULL::char(2),  NULL::public.member_role,     15000.00::numeric(12,2), DATE '2026-01-01'),
        ('technical_stage'::public.payment_type_code,  NULL::char(2), 'athlete'::public.member_role,  4000.00::numeric(12,2), DATE '2026-01-01'),
        ('technical_stage'::public.payment_type_code,  NULL::char(2),  NULL::public.member_role,      5000.00::numeric(12,2), DATE '2026-01-01'),
        ('referee_stage'::public.payment_type_code,    NULL::char(2), 'referee'::public.member_role,  3000.00::numeric(12,2), DATE '2026-01-01'),
        ('referee_stage'::public.payment_type_code,    NULL::char(2),  NULL::public.member_role,      4000.00::numeric(12,2), DATE '2026-01-01')
)
INSERT INTO public.payment_rates (
    payment_type_id, country_id, member_role, amount, currency,
    valid_from, valid_to, active
)
SELECT
    pt.id,
    c.id,
    d.member_role,
    d.amount,
    'DZD',
    d.valid_from,
    NULL::date,
    true
FROM desired_rates d
JOIN public.payment_types pt ON pt.code = d.code
LEFT JOIN public.countries c ON c.iso2 = d.iso2
WHERE NOT EXISTS (
    SELECT 1
    FROM public.payment_rates pr
    WHERE pr.payment_type_id = pt.id
      AND pr.country_id IS NOT DISTINCT FROM c.id
      AND pr.member_role IS NOT DISTINCT FROM d.member_role
      AND pr.active = true
);

-- ------------------------------------------------------------
-- 5. DEUX BLOCS D'HÉBERGEMENT ET QUATRE CHAMBRES
--    Capacités : A-101 = 2, A-102 = 4, B-201 = 2, B-202 = 3 (total 11 lits)
--    pour 10 membres : de quoi tester la surcapacité et le remplacement.
-- ------------------------------------------------------------

INSERT INTO public.accommodation_blocks (name, description)
VALUES
    ('Bloc A — Athlètes', 'Hébergement des athlètes et coaches'),
    ('Bloc B — Staff',    'Hébergement des arbitres, du staff et des VIP')
ON CONFLICT (name) DO NOTHING;

WITH demo_rooms(block_name, room_number, capacity) AS (
    VALUES
        ('Bloc A — Athlètes', 'A-101', 2),
        ('Bloc A — Athlètes', 'A-102', 4),
        ('Bloc B — Staff',    'B-201', 2),
        ('Bloc B — Staff',    'B-202', 3)
)
INSERT INTO public.rooms (block_id, room_number, capacity)
SELECT b.id, d.room_number, d.capacity
FROM demo_rooms d
JOIN public.accommodation_blocks b ON b.name = d.block_name
ON CONFLICT (block_id, room_number) DO NOTHING;

-- ------------------------------------------------------------
-- 6. VÉRIFICATION RAPIDE (requêtes de lecture, sans effet de bord)
--    Attendu : 3 pays ciblés, 10 membres, 12 tarifs, 2 blocs, 4 chambres.
-- ------------------------------------------------------------

-- SELECT count(*) FROM public.countries  WHERE iso2 IN ('DZ','MA','TN'); -- 3
-- SELECT count(*) FROM public.members    WHERE member_id LIKE 'KYO-%';   -- 10
-- SELECT count(*) FROM public.payment_rates WHERE active;                -- 12 (ou plus si l'admin en a créé)
-- SELECT count(*) FROM public.accommodation_blocks;                      -- 2 (ou plus)
-- SELECT count(*) FROM public.rooms;                                     -- 4 (ou plus)

COMMIT;

-- ------------------------------------------------------------
-- 7. ÉTAPES SUIVANTES (à faire via l'API, jamais en SQL direct)
-- ------------------------------------------------------------
--  a. Récupérer les UUID des membres : GET /api/members?search=KYO-DZ-001 ...
--  b. Générer les QR : POST /api/qr/generate { "member_ids": [...] }.
--     Le PNG est uploadé dans `qr-codes/{uuid}.png` ; le token en clair n'est
--     jamais persisté. Réutiliser un QR actif au lieu de le régénérer.
--  c. Affecter les chambres : POST /api/accommodation/assign
--     (une seule affectation active par membre, `replace=true` explicite).
--  d. Valider des repas : POST /api/catering/validate
--     (date `Africa/Algiers`, RPC atomique `validate_meal`).
--  e. Créer des paiements : POST /api/payments/individual et /collective.
--  f. Émettre des reçus : POST /api/receipts/generate et /generate-collective
--     (uniquement pour des prestations réellement payées).
--  g. Consulter /api/payments/status et /api/reports/financial, puis vérifier
--     que les transactions `cancelled` sont exclues des rapports.
