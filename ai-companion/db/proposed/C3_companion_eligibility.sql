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

CREATE CREATE OR REPLACE FUNCTION public.companion_find_member