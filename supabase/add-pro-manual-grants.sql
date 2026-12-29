-- Remembers who was given Pro by hand, so the end of a subscription can't take
-- it away: someone can be given Pro while a trial is running, or years after an
-- old plan lapsed.
--
-- Nothing new to do when granting. Setting is_pro in the SQL editor or the table
-- editor (postgres) is recorded here, and setting it to false forgets it:
--   UPDATE profiles SET is_pro = true WHERE id = '<uuid>';
-- Running that for someone who already has Pro records them too.
--
-- listend-server checks this table before turning Pro off, so run this BEFORE
-- deploying the server. Safe to re-run.

BEGIN;

CREATE TABLE IF NOT EXISTS public.pro_manual_grants (
  user_id    uuid PRIMARY KEY REFERENCES public.profiles (id) ON DELETE CASCADE,
  granted_at timestamptz NOT NULL DEFAULT now()
);

-- The server only reads it; the app never sees it.
ALTER TABLE public.pro_manual_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pro_manual_grants FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.pro_manual_grants TO service_role;

-- Not SECURITY DEFINER: current_user has to be the role making the change.
CREATE OR REPLACE FUNCTION public.record_manual_pro()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  -- The app and the server aren't "by hand".
  IF current_user IN ('anon', 'authenticated', 'service_role') THEN RETURN NULL; END IF;
  IF NEW.is_pro THEN
    INSERT INTO public.pro_manual_grants (user_id) VALUES (NEW.id) ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM public.pro_manual_grants WHERE user_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.record_manual_pro() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_record_manual_pro ON public.profiles;
CREATE TRIGGER profiles_record_manual_pro
  AFTER UPDATE OF is_pro ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.record_manual_pro();

COMMIT;
