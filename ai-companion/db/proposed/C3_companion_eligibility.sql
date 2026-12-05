-- =====================================================================
-- C3  AI Companion: owner-controlled 18+ eligibility (server-side gate)
-- STATUS: PROPOSED. Not run anywhere. Review first. Run C1 and C2 before this file (it does not depend on them, but belongs with them).
--
-- WHY   public.profiles has no date of birth or verified-age field, and the app must not trust anything the browser sends
--       (including the old "adult_confirmed" checkbox). So eligibility is a separate, minimal, server-only record that ONLY the BMN owner
--       can create or revoke. A member with no record is NOT eligible (deny by default). This table does not affect general BMN access:
--       minors keep using the rest of BMN exactly as before; only the Companion API consults it.
--
-- WHAT IT ADDS (new objects only; no existing table, column, policy or function is changed)
--   Table    public.companion_eligibility       one row per member who was ever decided: status 'verified' | 'revoked', verified_at,
--                                              verifier_ref (a short reference text, e.g. "owner reviewed 2026-12-03 ref #14"), decided_by, updated_at
--   Table    public.companion_eligibility_log   append-only record of every verify / revoke (who, when, reference)
--   Function public.companion_is_owner          true if the user is in public.bmn_admins with role 'owner' (same rule as BMN's is_bmn_owner())
--   Function public.companion_is_eligible       true only for status 'verified'
--   Function public.companion_find_member       owner only: username -> member id
--   Function public.companion_set_eligibility   owner only: verify or revoke one member (re-checks that the actor is the owner itself)
--   Function public.companion_list_eligibility  owner only: who is verified / revoked
--
-- WHAT IT DOES NOT STORE   No identity documents, no date of birth, no age, no image. Only the status, a timestamp and the reference
--                          text the owner types. How the owner confirms someone is 18+ happens outside BMN; BMN keeps only the outcome.
-- WHO CAN DO WHAT   Nobody can read or write these tables from the browser (RLS on, no policies, privileges revoked). Only the Render API
--                   (service-role key) calls the functions, and the set/list/find functions refuse unless the actor is the owner.
-- IDEMPOTENT  Yes: safe to run twice. Undo with C3_companion_eligibility.down.sql (this removes every eligibility decision: after that
--             nobody is eligible until verified again).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.companion_eligibility (
  user_id      uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  status       text NOT NULL CHECK (status IN ('verified', 'revoked')),
  verified_at  timestamptz,
  verifier_ref text NOT NULL CHECK (char_length(btrim(verifier_ref)) BETWEEN 1 AND 120),
  decided_by   uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT companion_eligibility_verified_has_time CHECK (status <> 'verified' OR verified_at IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS public.companion_eligibility_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      uuid NOT NULL,
  action       text NOT NULL CHECK (action IN ('verify', 'revoke')),
  actor        uuid NOT NULL,
  verifier_ref text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companion_eligibility_log_user_idx ON public.companion_eligibility_log (user_id, created_at DESC);

ALTER TABLE public.companion_eligibility     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companion_eligibility_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.companion_eligibility     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.companion_eligibility_log FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.companion_eligibility     TO service_role;
GRANT ALL ON public.companion_eligibility_log TO service_role;

CREATE OR REPLACE FUNCTION public.companion_is_owner(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_user IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmn_admins WHERE user_id = p_user AND lower(role) = 'owner');
$$;

CREATE OR REPLACE FUNCTION public.companion_is_eligible(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_user IS NOT NULL AND EXISTS (SELECT 1 FROM public.companion_eligibility WHERE user_id = p_user AND status = 'verified');
$$;

CREATE OR REPLACE FUNCTION public.companion_find_member(p_actor uuid, p_username text)
RETURNS TABLE (id uuid, username text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.companion_is_owner(p_actor) THEN RAISE EXCEPTION 'Only the BMN owner can do this' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT p.id, p.username FROM public.profiles p WHERE lower(p.username) = lower(btrim(p_username)) LIMIT 2;
END $$;

CREATE OR REPLACE FUNCTION public.companion_set_eligibility(p_actor uuid, p_user uuid, p_action text, p_ref text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_ref text := btrim(coalesce(p_ref, ''));
BEGIN
  IF NOT public.companion_is_owner(p_actor) THEN RAISE EXCEPTION 'Only the BMN owner can do this' USING ERRCODE = '42501'; END IF;
  IF p_action NOT IN ('verify', 'revoke') THEN RAISE EXCEPTION 'action must be verify or revoke' USING ERRCODE = '22023'; END IF;
  IF char_length(v_ref) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'a reference of 1 to 120 characters is required' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user) THEN RAISE EXCEPTION 'no such member' USING ERRCODE = '22023'; END IF;
  IF p_action = 'verify' THEN
    INSERT INTO public.companion_eligibility AS e (user_id, status, verified_at, verifier_ref, decided_by, updated_at)
    VALUES (p_user, 'verified', now(), v_ref, p_actor, now())
    ON CONFLICT (user_id) DO UPDATE SET status = 'verified', verified_at = now(), verifier_ref = EXCLUDED.verifier_ref, decided_by = p_actor, updated_at = now();
  ELSE
    INSERT INTO public.companion_eligibility AS e (user_id, status, verified_at, verifier_ref, decided_by, updated_at)
    VALUES (p_user, 'revoked', NULL, v_ref, p_actor, now())
    ON CONFLICT (user_id) DO UPDATE SET status = 'revoked', verifier_ref = EXCLUDED.verifier_ref, decided_by = p_actor, updated_at = now();
  END IF;
  INSERT INTO public.companion_eligibility_log (user_id, action, actor, verifier_ref) VALUES (p_user, p_action, p_actor, v_ref);
  RETURN CASE WHEN p_action = 'verify' THEN 'verified' ELSE 'revoked' END;
END $$;

CREATE OR REPLACE FUNCTION public.companion_list_eligibility(p_actor uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (user_id uuid, username text, status text, verified_at timestamptz, verifier_ref text, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.companion_is_owner(p_actor) THEN RAISE EXCEPTION 'Only the BMN owner can do this' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT e.user_id, p.username, e.status, e.verified_at, e.verifier_ref, e.updated_at
    FROM public.companion_eligibility e LEFT JOIN public.profiles p ON p.id = e.user_id
    ORDER BY e.updated_at DESC LIMIT least(greatest(coalesce(p_limit, 50), 1), 200);
END $$;

REVOKE ALL ON FUNCTION public.companion_is_owner(uuid), public.companion_is_eligible(uuid), public.companion_find_member(uuid, text),
  public.companion_set_eligibility(uuid, uuid, text, text), public.companion_list_eligibility(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.companion_is_owner(uuid), public.companion_is_eligible(uuid), public.companion_find_member(uuid, text),
  public.companion_set_eligibility(uuid, uuid, text, text), public.companion_list_eligibility(uuid, integer) TO service_role;
