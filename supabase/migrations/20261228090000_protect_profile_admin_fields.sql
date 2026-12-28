CREATE OR REPLACE FUNCTION public.protect_profile_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_role text := COALESCE(NULLIF(current_setting('request.jwt.claim.role', true), ''), '');
  v_is_trusted boolean := (
    current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR v_role = 'service_role'
  );
  v_is_admin boolean := false;
BEGIN
  -- Never trust callers running with anon/authenticated JWT role even if invoked in SQL test harnesses.
  IF v_is_trusted AND v_role NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(is_admin, false)
      INTO v_is_admin
      FROM public.profiles
     WHERE id = auth.uid();
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_admin, false) IS TRUE THEN
      RAISE EXCEPTION 'Forbidden: cannot set is_admin on profile insert';
    END IF;
    IF COALESCE(NEW.is_disabled, false) IS TRUE THEN
      RAISE EXCEPTION 'Forbidden: cannot set is_disabled on profile insert';
    END IF;
    IF COALESCE(NEW.is_official_bot, false) IS TRUE THEN
      RAISE EXCEPTION 'Forbidden: cannot set is_official_bot on profile insert';
    END IF;
    IF NEW.claimed_at IS NOT NULL THEN
      RAISE EXCEPTION 'Forbidden: cannot set claimed_at on profile insert';
    END IF;
    IF NEW.claim_token IS NOT NULL THEN
      NEW.claim_token := gen_random_uuid();
    END IF;
    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.is_admin IS DISTINCT FROM OLD.is_admin THEN
    RAISE EXCEPTION 'Forbidden: cannot modify is_admin';
  END IF;

  IF NEW.claim_token IS DISTINCT FROM OLD.claim_token THEN
    RAISE EXCEPTION 'Forbidden: cannot modify claim_token';
  END IF;

  IF NOT v_is_admin THEN
    IF NEW.is_disabled IS DISTINCT FROM OLD.is_disabled THEN
      RAISE EXCEPTION 'Forbidden: only admins can modify is_disabled';
    END IF;
    IF NEW.is_official_bot IS DISTINCT FROM OLD.is_official_bot THEN
      RAISE EXCEPTION 'Forbidden: only admins can modify is_official_bot';
    END IF;
    IF NEW.claimed_at IS DISTINCT FROM OLD.claimed_at THEN
      RAISE EXCEPTION 'Forbidden: only admins can modify claimed_at';
    END IF;
    IF NEW.restaurant_store_id IS DISTINCT FROM OLD.restaurant_store_id THEN
      RAISE EXCEPTION 'Forbidden: only admins can modify restaurant_store_id';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_admin_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_admin_fields
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_admin_fields();

-- Remove unnecessary destructive table-level privileges from client roles
REVOKE DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.profiles FROM anon, authenticated;

-- Ensure UPDATE policy has explicit WITH CHECK
DROP POLICY IF EXISTS "Users can update their own profile" ON public.profiles;
CREATE POLICY "Users can update their own profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);
