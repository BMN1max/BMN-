-- Undo for C3_companion_eligibility.sql. WARNING: deletes every eligibility decision and the decision log. After this, nobody is
-- eligible for the Companion until the owner verifies them again. Nothing else is touched.
DROP FUNCTION IF EXISTS public.companion_list_eligibility(uuid, integer);
DROP FUNCTION IF EXISTS public.companion_set_eligibility(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.companion_find_member(uuid, text);
DROP FUNCTION IF EXISTS public.companion_is_eligible(uuid);
DROP FUNCTION IF EXISTS public.companion_is_owner(uuid);
DROP TABLE IF EXISTS public.companion_eligibility_log;
DROP TABLE IF EXISTS public.companion_eligibility;
