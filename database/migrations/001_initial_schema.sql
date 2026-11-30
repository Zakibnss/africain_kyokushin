-- ============================================================
-- KYOKUSHIN EVENT MANAGER — SCHEMA INITIAL
-- Supabase PostgreSQL
-- Pour un projet neuf ou pour réinitialiser les objets de l'app.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 0. NETTOYAGE DES OBJETS PARTIELLEMENT CRÉÉS
-- À utiliser uniquement si aucune donnée n'est à conserver.
-- ------------------------------------------------------------

DROP VIEW IF EXISTS public.member_payment_totals CASCADE;

DROP TABLE IF EXISTS public.audit_logs CASCADE;
DROP TABLE IF EXISTS public.receipts CASCADE;
DROP TABLE IF EXISTS public.payment_allocations CASCADE;
DROP TABLE IF EXISTS public.payment_transactions CASCADE;
DROP TABLE IF EXISTS public.payment_rates CASCADE;
DROP TABLE IF EXISTS public.payment_types CASCADE;
DROP TABLE IF EXISTS public.meal_distributions CASCADE;
DROP TABLE IF EXISTS public.room_assignments CASCADE;
DROP TABLE IF EXISTS public.rooms CASCADE;
DROP TABLE IF EXISTS public.accommodation_blocks CASCADE;
DROP TABLE IF EXISTS public.members CASCADE;
DROP TABLE IF EXISTS public.countries CASCADE;
DROP TABLE IF EXISTS public.user_roles CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

DROP FUNCTION IF EXISTS public.has_any_app_role(public.app_role[]) CASCADE;
DROP FUNCTION IF EXISTS public.has_app_role(public.app_role) CASCADE;
DROP FUNCTION IF EXISTS public.is_admin() CASCADE;
DROP FUNCTION IF EXISTS public.set_updated_at() CASCADE;

DROP TYPE IF EXISTS public.member_role CASCADE;
DROP TYPE IF EXISTS public.app_role CASCADE;
DROP TYPE IF EXISTS public.payment_type_code CASCADE;
DROP TYPE IF EXISTS public.payment_mode CASCADE;
DROP TYPE IF EXISTS public.payment_status CASCADE;
DROP TYPE IF EXISTS public.meal_type CASCADE;
DROP TYPE IF EXISTS public.receipt_status CASCADE;
DROP TYPE IF EXISTS public.room_assignment_status CASCADE;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- 0B. BUCKET STORAGE PRIVÉ POUR LES QR CODES
-- Le backend (service_role) est le seul à pouvoir y lire/écrire.
-- ------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public)
VALUES ('qr-codes', 'qr-codes', false)
ON CONFLICT (id) DO UPDATE SET public = false;

-- ------------------------------------------------------------
-- 1. TYPES ENUM — À CRÉER AVANT LES TABLES
-- ------------------------------------------------------------

CREATE TYPE public.member_role AS ENUM (
    'athlete',
    'coach',
    'referee',
    'organizer',
    'vip',
    'doctor',
    'companion'
);

CREATE TYPE public.app_role AS ENUM (
    'admin',
    'member_manager',
    'accommodation_manager',
    'catering_manager',
    'cashier',
    'finance_manager'
);

CREATE TYPE public.payment_type_code AS ENUM (
    'kata',
    'kumite',
    'accommodation',
    'technical_stage',
    'referee_stage'
);

CREATE TYPE public.payment_mode AS ENUM (
    'individual',
    'collective'
);

CREATE TYPE public.payment_status AS ENUM (
    'validated',
    'cancelled'
);

CREATE TYPE public.meal_type AS ENUM (
    'breakfast',
    'lunch',
    'dinner'
);

CREATE TYPE public.receipt_status AS ENUM (
    'issued',
    'cancelled'
);

CREATE TYPE public.room_assignment_status AS ENUM (
    'active',
    'cancelled'
);

-- ------------------------------------------------------------
-- 2. TABLES UTILISÉES PAR LES FONCTIONS DE RÔLES
-- ------------------------------------------------------------

CREATE TABLE public.profiles (
    user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.user_roles (
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role public.app_role NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    PRIMARY KEY (user_id, role)
);

CREATE INDEX user_roles_role_idx ON public.user_roles(role);

-- ------------------------------------------------------------
-- 3. FONCTIONS DE CONTRÔLE DES RÔLES
-- user_roles existe maintenant.
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_app_role(required_role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND ur.role = required_role
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT public.has_app_role('admin'::public.app_role);
$$;

CREATE OR REPLACE FUNCTION public.has_any_app_role(required_roles public.app_role[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND ur.role = ANY(required_roles)
    );
$$;

REVOKE ALL ON FUNCTION public.has_app_role(public.app_role) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_any_app_role(public.app_role[]) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.has_app_role(public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_any_app_role(public.app_role[]) TO authenticated;

-- ------------------------------------------------------------
-- 4. FONCTION updated_at
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 5. PAYS ET MEMBRES
-- ------------------------------------------------------------

CREATE TABLE public.countries (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE,
    iso2 char(2) UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id text NOT NULL UNIQUE,
    first_name text NOT NULL,
    last_name text NOT NULL,
    country_id bigint NOT NULL REFERENCES public.countries(id) ON DELETE RESTRICT,
    role public.member_role NOT NULL,
    qr_token_hash text UNIQUE,
    qr_token_revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),

    CHECK (length(trim(member_id)) > 0),
    CHECK (length(trim(first_name)) > 0),
    CHECK (length(trim(last_name)) > 0)
);

CREATE INDEX members_country_role_idx
    ON public.members(country_id, role);

CREATE INDEX members_name_idx
    ON public.members(last_name, first_name);

CREATE TRIGGER members_set_updated_at
BEFORE UPDATE ON public.members
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------
-- 6. HÉBERGEMENT
-- ------------------------------------------------------------

CREATE TABLE public.accommodation_blocks (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL UNIQUE,
    description text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.rooms (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    block_id bigint NOT NULL
        REFERENCES public.accommodation_blocks(id) ON DELETE RESTRICT,
    room_number text NOT NULL,
    capacity integer NOT NULL CHECK (capacity > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (block_id, room_number)
);

CREATE TABLE public.room_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id bigint NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
    status public.room_assignment_status NOT NULL DEFAULT 'active',
    assigned_at timestamptz NOT NULL DEFAULT now(),
    assigned_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cancelled_at timestamptz,
    cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    notes text
);

CREATE UNIQUE INDEX one_active_room_per_member
    ON public.room_assignments(member_id)
    WHERE status = 'active';

CREATE INDEX room_assignments_room_status_idx
    ON public.room_assignments(room_id, status);

-- ------------------------------------------------------------
-- 7. RESTAURATION
-- ------------------------------------------------------------

CREATE TABLE public.meal_distributions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
    meal_date date NOT NULL,
    meal public.meal_type NOT NULL,
    validated_at timestamptz NOT NULL DEFAULT now(),
    validated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    notes text,
    UNIQUE (member_id, meal_date, meal)
);

CREATE INDEX meal_distributions_date_meal_idx
    ON public.meal_distributions(meal_date, meal);

-- ------------------------------------------------------------
-- 8. TYPES DE PAIEMENT ET TARIFS
-- ------------------------------------------------------------

CREATE TABLE public.payment_types (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    code public.payment_type_code NOT NULL UNIQUE,
    label text NOT NULL,
    description text,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.payment_types (code, label) VALUES
    ('kata', 'Kata'),
    ('kumite', 'Kumite'),
    ('accommodation', 'Hébergement'),
    ('technical_stage', 'Stage technique'),
    ('referee_stage', 'Stage arbitres');

CREATE TABLE public.payment_rates (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_type_id bigint NOT NULL
        REFERENCES public.payment_types(id) ON DELETE RESTRICT,
    country_id bigint REFERENCES public.countries(id) ON DELETE RESTRICT,
    member_role public.member_role,
    amount numeric(12,2) NOT NULL CHECK (amount >= 0),
    currency char(3) NOT NULL DEFAULT 'DZD',
    valid_from date NOT NULL DEFAULT CURRENT_DATE,
    valid_to date,
    active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (valid_to IS NULL OR valid_to >= valid_from)
);

CREATE INDEX payment_rates_lookup_idx
    ON public.payment_rates(payment_type_id, country_id, member_role, active);

-- ------------------------------------------------------------
-- 9. PAIEMENTS
-- ------------------------------------------------------------

CREATE TABLE public.payment_transactions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_ref text NOT NULL UNIQUE
        DEFAULT (
            'PAY-' ||
            upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
        ),
    payment_type_id bigint NOT NULL
        REFERENCES public.payment_types(id) ON DELETE RESTRICT,
    mode public.payment_mode NOT NULL,
    status public.payment_status NOT NULL DEFAULT 'validated',
    country_id bigint REFERENCES public.countries(id) ON DELETE RESTRICT,
    total_amount numeric(12,2) NOT NULL CHECK (total_amount > 0),
    currency char(3) NOT NULL DEFAULT 'DZD',
    participant_count integer NOT NULL CHECK (participant_count > 0),
    payment_method text,
    external_reference text,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cancelled_at timestamptz,
    cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cancellation_reason text,

    CHECK (
        (mode = 'individual' AND participant_count = 1)
        OR mode = 'collective'
    ),
    CHECK (
        (status = 'validated' AND cancelled_at IS NULL)
        OR (status = 'cancelled' AND cancelled_at IS NOT NULL)
    )
);

CREATE TABLE public.payment_allocations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    transaction_id uuid NOT NULL
        REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
    member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE RESTRICT,
    amount numeric(12,2) NOT NULL CHECK (amount > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (transaction_id, member_id)
);

CREATE INDEX payment_transactions_type_status_idx
    ON public.payment_transactions(payment_type_id, status);

CREATE INDEX payment_transactions_created_at_idx
    ON public.payment_transactions(created_at);

CREATE INDEX payment_allocations_member_idx
    ON public.payment_allocations(member_id);

CREATE INDEX payment_allocations_transaction_idx
    ON public.payment_allocations(transaction_id);

-- ------------------------------------------------------------
-- 10. REÇUS
-- ------------------------------------------------------------

CREATE TABLE public.receipts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    receipt_number text NOT NULL UNIQUE
        DEFAULT (
            'REC-' ||
            upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
        ),
    transaction_id uuid NOT NULL
        REFERENCES public.payment_transactions(id) ON DELETE RESTRICT,
    member_id uuid REFERENCES public.members(id) ON DELETE RESTRICT,
    status public.receipt_status NOT NULL DEFAULT 'issued',
    issued_at timestamptz NOT NULL DEFAULT now(),
    issued_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cancelled_at timestamptz,
    cancelled_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    cancellation_reason text
);

CREATE INDEX receipts_transaction_idx ON public.receipts(transaction_id);
CREATE INDEX receipts_member_idx ON public.receipts(member_id);

-- ------------------------------------------------------------
-- 11. JOURNAL D'AUDIT
-- ------------------------------------------------------------

CREATE TABLE public.audit_logs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    action text NOT NULL,
    entity_table text NOT NULL,
    entity_id text,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audit_logs_created_at_idx ON public.audit_logs(created_at);
CREATE INDEX audit_logs_actor_idx ON public.audit_logs(actor_id);
CREATE INDEX audit_logs_entity_idx
    ON public.audit_logs(entity_table, entity_id);

-- ------------------------------------------------------------
-- 12. VUE DE STATUT DES PAIEMENTS
-- ------------------------------------------------------------

CREATE VIEW public.member_payment_totals
WITH (security_invoker = true)
AS
SELECT
    m.id AS member_uuid,
    m.member_id,
    m.first_name,
    m.last_name,
    m.country_id,
    m.role,
    pt.code AS payment_type,
    COALESCE(
        SUM(
            CASE WHEN tx.status = 'validated'
                 THEN pa.amount ELSE 0 END
        ),
        0
    )::numeric(12,2) AS amount_paid
FROM public.members m
CROSS JOIN public.payment_types pt
LEFT JOIN public.payment_allocations pa
    ON pa.member_id = m.id
LEFT JOIN public.payment_transactions tx
    ON tx.id = pa.transaction_id
   AND tx.payment_type_id = pt.id
GROUP BY
    m.id, m.member_id, m.first_name, m.last_name,
    m.country_id, m.role, pt.code;

-- ------------------------------------------------------------
-- 13. ACTIVER RLS
-- ------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accommodation_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_distributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- 14. POLITIQUES RLS
-- ------------------------------------------------------------

CREATE POLICY profiles_select_own
ON public.profiles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY profiles_update_own
ON public.profiles FOR UPDATE TO authenticated
USING (user_id = auth.uid() OR public.is_admin())
WITH CHECK (user_id = auth.uid() OR public.is_admin());

CREATE POLICY user_roles_select_own
ON public.user_roles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

CREATE POLICY user_roles_admin_manage
ON public.user_roles FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());

CREATE POLICY countries_read
ON public.countries FOR SELECT TO authenticated
USING (true);

CREATE POLICY payment_types_read
ON public.payment_types FOR SELECT TO authenticated
USING (true);

CREATE POLICY payment_rates_read
ON public.payment_rates FOR SELECT TO authenticated
USING (true);

CREATE POLICY accommodation_blocks_read
ON public.accommodation_blocks FOR SELECT TO authenticated
USING (true);

CREATE POLICY rooms_read
ON public.rooms FOR SELECT TO authenticated
USING (true);

CREATE POLICY members_read
ON public.members FOR SELECT TO authenticated
USING (true);

CREATE POLICY members_insert
ON public.members FOR INSERT TO authenticated
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'member_manager'::public.app_role
    ])
);

CREATE POLICY members_update
ON public.members FOR UPDATE TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'member_manager'::public.app_role
    ])
)
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'member_manager'::public.app_role
    ])
);

CREATE POLICY room_assignments_read
ON public.room_assignments FOR SELECT TO authenticated
USING (true);

CREATE POLICY room_assignments_insert
ON public.room_assignments FOR INSERT TO authenticated
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'accommodation_manager'::public.app_role
    ])
);

CREATE POLICY room_assignments_update
ON public.room_assignments FOR UPDATE TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'accommodation_manager'::public.app_role
    ])
)
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'accommodation_manager'::public.app_role
    ])
);

CREATE POLICY meal_distributions_read
ON public.meal_distributions FOR SELECT TO authenticated
USING (true);

CREATE POLICY meal_distributions_insert
ON public.meal_distributions FOR INSERT TO authenticated
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'catering_manager'::public.app_role
    ])
);

CREATE POLICY payment_rates_manage
ON public.payment_rates FOR ALL TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'finance_manager'::public.app_role
    ])
)
WITH CHECK (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'finance_manager'::public.app_role
    ])
);

CREATE POLICY payment_transactions_read
ON public.payment_transactions FOR SELECT TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'cashier'::public.app_role,
        'finance_manager'::public.app_role
    ])
);

CREATE POLICY payment_allocations_read
ON public.payment_allocations FOR SELECT TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'cashier'::public.app_role,
        'finance_manager'::public.app_role
    ])
);

CREATE POLICY receipts_read
ON public.receipts FOR SELECT TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'cashier'::public.app_role,
        'finance_manager'::public.app_role
    ])
);

CREATE POLICY audit_logs_read
ON public.audit_logs FOR SELECT TO authenticated
USING (
    public.has_any_app_role(ARRAY[
        'admin'::public.app_role,
        'finance_manager'::public.app_role
    ])
);

-- ------------------------------------------------------------
-- 15. PRIVILÈGES
-- ------------------------------------------------------------

GRANT USAGE ON SCHEMA public TO authenticated;

GRANT SELECT ON
    public.countries,
    public.payment_types,
    public.payment_rates,
    public.accommodation_blocks,
    public.rooms
TO authenticated;

GRANT SELECT, INSERT, UPDATE ON
    public.members,
    public.room_assignments,
    public.meal_distributions
TO authenticated;

GRANT SELECT ON
    public.payment_transactions,
    public.payment_allocations,
    public.receipts,
    public.audit_logs,
    public.member_payment_totals
TO authenticated;

GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;

-- Le backend utilise la clé service_role (sans RLS) : elle doit pouvoir
-- lire/écrire toutes les tables, sinon loadIdentity() renvoie null et le
-- login échoue avec « account_disabled ».
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;

COMMIT;