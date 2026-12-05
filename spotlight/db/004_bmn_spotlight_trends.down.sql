-- Rollback of 004_bmn_spotlight_trends.up.sql. Touches only what 004 created.
-- Refuses to delete featured items or their history unless you confirm:  SET bmn.confirm_rollback = 'yes';
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.bmn_featured') IS NOT NULL
     AND ((SELECT count(*) FROM public.bmn_featured) > 0 OR (SELECT count(*) FROM public.bmn_featured_audit) > 0)
     AND COALESCE(current_setting('bmn.confirm_rollback', true), '') <> 'yes' THEN
    RAISE EXCEPTION 'Featured tables contain data. To delete it permanently run: SET bmn.confirm_rollback = ''yes''; and retry.' USING ERRCODE = '55000';
  END IF;
END $$;
DROP FUNCTION IF EXISTS public.bmn_trending(text, integer, integer);
DROP FUNCTION IF EXISTS public.bmn_featured_active();
DROP FUNCTION IF EXISTS public.bmn_featured_list();
DROP FUNCTION IF EXISTS public.bmn_featured_save(jsonb);
DROP FUNCTION IF EXISTS public.bmn_featured_set_status(uuid, text);
DROP FUNCTION IF EXISTS public.bmn_featured_delete(uuid);
DROP FUNCTION IF EXISTS public.bmn_featured_assert_owner();
DROP INDEX IF EXISTS public.bmn_trend_likes_created_ix;
DROP INDEX IF EXISTS public.bmn_trend_comments_created_ix;
DROP INDEX IF EXISTS public.bmn_trend_post_saves_created_ix;
DROP INDEX IF EXISTS public.bmn_trend_post_reposts_created_ix;
DROP INDEX IF EXISTS public.bmn_trend_post_views_created_ix;
DROP TABLE IF EXISTS public.bmn_featured_audit;
DROP TABLE IF EXISTS public.bmn_featured;
DROP TABLE IF EXISTS public.bmn_trend_category_tags;
COMMIT;
