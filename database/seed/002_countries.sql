-- ============================================================
-- KYOKUSHIN EVENT MANAGER — SEED : PAYS
-- Idempotent : relançable sans doublon.
-- ============================================================

INSERT INTO public.countries (name, iso2) VALUES
    ('Algérie',        'DZ'),
    ('Maroc',          'MA'),
    ('Tunisie',        'TN'),
    ('Égypte',         'EG'),
    ('Nigeria',        'NG'),
    ('Sénégal',        'SN'),
    ('Côte d''Ivoire', 'CI'),
    ('Cameroun',       'CM'),
    ('Ghana',          'GH'),
    ('Kenya',          'KE'),
    ('Afrique du Sud', 'ZA'),
    ('Mali',           'ML'),
    ('Burkina Faso',   'BF'),
    ('Niger',          'NE'),
    ('Tanzanie',       'TZ')
ON CONFLICT (iso2) DO NOTHING;
