-- Only the server can change is_pro.
--
-- The profiles policies only check auth.uid() = id, so anyone signed in could
-- set is_pro = true on their own row through the API without paying. This makes
-- the database ignore is_pro when it comes from the app: updates keep the value
-- that was there, and new rows start without Pro. It doesn't raise an error,
-- because installed versions still send is_pro after a purchase and at launch.
--
-- Still able to change it: listend-server (service_role) and the SQL editor
-- (postgres), so granting Pro by hand works as before:
--   UPDATE profiles SET is_pro = true WHERE id = '<uuid>';
--
-- Live since 2026-12-29. On a new project: DO NOT RUN until the server's RevenueCat webhook is live and has been seen
-- working, or buyers on installed versions pay and get nothing. Order of steps:
-- docs/pro-server-side.md. Safe to re-run.

BEGIN;

-- Not SECURITY DEFINER: current_user has to be the role making the change.
CREATE OR REPLACE FUNCTION public.protect_is_pro()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.is_pro := CASE WHEN TG_OP = 'UPDATE' THEN OLD.is_pro ELSE false END;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.protect_is_pro() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_protect_is_pro ON public.profiles;
CREATE TRIGGER profiles_protect_is_pro
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_is_pro();

COMMIT;

-- To undo:
--   DROP TRIGGER profiles_protect_is_pro ON public.profiles;
--   DROP FUNCTION public.protect_is_pro();
