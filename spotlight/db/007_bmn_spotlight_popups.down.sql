-- Rollback for 007_bmn_spotlight_popups.up.sql. Removes ONLY the Pop Up objects; Spotlight (003/004/005) is untouched.
-- Campaign rows and the per-member impression records are deleted with the tables. The owner's audit lines (action starts with 'popup_') stay in bmn_spotlight_audit.
BEGIN;
DROP FUNCTION IF EXISTS public.bmn_popup_owner_delete(uuid);
DROP FUNCTION IF EXISTS public.bmn_popup_owner_set_status(uuid, text);
DROP FUNCTION IF EXISTS public.bmn_popup_owner_save(uuid, jsonb);
DROP FUNCTION IF EXISTS public.bmn_popup_owner_list();
DROP FUNCTION IF EXISTS public.bmn_popup_cta(uuid);
DROP FUNCTION IF EXISTS public.bmn_popup_dismiss(uuid);
DROP FUNCTION IF EXISTS public.bmn_popup_claim(boolean);
DROP FUNCTION IF EXISTS public.bmn_popup_state(public.bmn_popups);
DROP FUNCTION IF EXISTS public.bmn_popup_assert_owner();
DROP TABLE IF EXISTS public.bmn_popup_views;
DROP TABLE IF EXISTS public.bmn_popups;
COMMIT;
