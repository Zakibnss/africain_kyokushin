-- Phase 4 — Restauration
-- Migration additive : UNIQUEMENT la fonction RPC de validation atomique.
-- Le schéma initial (001_initial_schema.sql) n'est pas modifié : la contrainte
-- UNIQUE (member_id, meal_date, meal) de public.meal_distributions reste intacte.
--
-- À exécuter dans le SQL Editor Supabase (ou via `supabase db push`) après 001.

CREATE OR REPLACE FUNCTION public.validate_meal(
  p_member_id uuid,
  p_meal_date date,
  p_meal public.meal_type,
  p_validated_by uuid,
  p_notes text
)
RETURNS TABLE(inserted boolean, distribution_id uuid, validated_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
  v_at timestamptz;
BEGIN
  -- Une seule requête : ON CONFLICT DO NOTHING RETURNING garantit l'unicité
  -- même si deux postes valident simultanément le même repas.
  INSERT INTO public.meal_distributions
    (member_id, meal_date, meal, validated_by, notes)
  VALUES (p_member_id, p_meal_date, p_meal, p_validated_by, p_notes)
  ON CONFLICT (member_id, meal_date, meal) DO NOTHING
  RETURNING meal_distributions.id, meal_distributions.validated_at
  INTO v_id, v_at;

  IF v_id IS NOT NULL THEN
    RETURN QUERY SELECT true, v_id, v_at;
  ELSE
    -- Conflit : on relit UNIQUEMENT la ligne existante pour son horodatage.
    SELECT md.id, md.validated_at INTO v_id, v_at
    FROM public.meal_distributions md
    WHERE md.member_id = p_member_id
      AND md.meal_date = p_meal_date
      AND md.meal = p_meal;
    RETURN QUERY SELECT false, v_id, v_at;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.validate_meal(uuid, date, public.meal_type, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.validate_meal(uuid, date, public.meal_type, uuid, text) TO service_role;

-- Le frontend n'appelle jamais cette fonction : seul le backend service_role
-- l'invoque via supabaseAdmin.rpc('validate_meal', { ... }).
