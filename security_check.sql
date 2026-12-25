-- Barservice: Supabase Sicherheits-Check & serverseitiger Registrierungscode
-- ============================================================================
-- TEIL 1: Reine Prüf-Abfrage (verändert nichts!)
-- ============================================================================

-- 1) Ist RLS auf allen wichtigen Tabellen aktiviert?
SELECT schemaname, tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
  AND tablename IN (
    'profiles', 'events', 'drinks', 'event_drinks',
    'tables', 'orders', 'order_items', 'event_notifications'
  )
ORDER BY tablename;

-- 2) Bestehende RLS-Policies prüfen
-- Achte darauf: Ein normaler User darf in profiles seine eigene role NICHT
-- selbst auf 'admin' oder 'drinks_editor' ändern können.
SELECT tablename, policyname, cmd, roles, qual, with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 3) Alle eigenen RPC-Funktionen & ob sie SECURITY DEFINER nutzen
-- Prüfe bei clear_orders, delete_category, rotate_event_code, update_event,
-- set_event_drinks und archive_event, dass darin auth.uid() / Rolle geprüft wird.
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;


-- ============================================================================
-- TEIL 2: Serverseitige Prüfung des Registrierungscodes
-- WICHTIG: Das Frontend sendet den Code jetzt als raw_user_meta_data->>'signup_code'
-- mit. Ersetze 'DEIN-NEUER-CODE' durch deinen gewünschten Code, bevor du
-- diesen Teil ausführst!
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.app_settings (
  key text PRIMARY KEY,
  value text NOT NULL
);
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;

INSERT INTO public.app_settings (key, value)
VALUES ('signup_code', 'DEIN-NEUER-CODE')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

CREATE OR REPLACE FUNCTION public.enforce_signup_code()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  expected_code text;
  provided_code text;
BEGIN
  SELECT value INTO expected_code
  FROM public.app_settings
  WHERE key = 'signup_code';

  provided_code := COALESCE(NEW.raw_user_meta_data->>'signup_code', '');

  IF expected_code IS NULL OR provided_code <> expected_code THEN
    RAISE EXCEPTION 'Der Registrierungscode ist falsch.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_signup_code ON auth.users;
CREATE TRIGGER trg_enforce_signup_code
  BEFORE INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_signup_code();
