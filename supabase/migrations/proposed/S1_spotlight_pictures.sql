-- =====================================================================
-- S1  Spotlight event pictures
-- STATUS: PROPOSED. Not run anywhere. Review first; apply only with approval.
-- PURPOSE  Let each Spotlight event card carry one optional picture.
-- WHAT IT DOES
--   1. Adds ONE nullable column public.bmn_spotlights.image_url (https link, max 500 characters; same rule style as link_url).
--   2. Re-creates two existing functions with ONE extra line each, everything else identical to what is live today:
--        bmn_spotlight_owner_save   -> also stores image_url when the key is present (null clears it, absent keeps it)
--        bmn_spotlight_active       -> also returns image_url to the app
--      bmn_spotlight_owner_list already returns the whole row (to_jsonb), so it needs no change.
--   No new table, no policy change, no trigger, no realtime change, no storage change, no data change.
-- SECURITY  Same owner gate as before (bmn_spotlight_assert_owner). Only https links are accepted, so a picture can never be a
--           script or a local file. The app additionally refuses anything that is not https before drawing it.
-- BEFORE IT IS APPLIED  The app shows cards exactly as today (emoji, title, countdown) and the owner's Spotlight manager says that the
--           picture was not stored because this update is pending. Nothing breaks.
-- SAFE TO RERUN  Yes.   ROLLBACK  S1_spotlight_pictures.down.sql
-- =====================================================================

ALTER TABLE public.bmn_spotlights ADD COLUMN IF NOT EXISTS image_url text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bmn_spotlights_image_url_check' AND conrelid = 'public.bmn_spotlights'::regclass) THEN
    ALTER TABLE public.bmn_spotlights ADD CONSTRAINT bmn_spotlights_image_url_check
      CHECK (image_url IS NULL OR (char_length(image_url) <= 500 AND image_url ~ '^https://[^[:space:]]+$'));
  END IF;
END $$;

COMMENT ON COLUMN public.bmn_spotlights.image_url IS 'Optional picture for the Spotlight card: an https:// link. NULL = no picture (card shows its emoji).';

CREATE OR REPLACE FUNCTION public.bmn_spotlight_owner_save(p_id uuid, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := public.bmn_spotlight_assert_owner();
  v_row public.bmn_spotlights;
  d jsonb := COALESCE(p_data, '{}'::jsonb);
  has boolean;
  v_new boolean := p_id IS NULL;
BEGIN
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'data must be an object' USING ERRCODE = '22023'; END IF;
  IF v_new THEN
    INSERT INTO public.bmn_spotlights (kind, title, created_by, updated_by)
    VALUES (COALESCE(d->>'kind', 'announcement'), COALESCE(d->>'title', ''), v_actor, v_actor) RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_row FROM public.bmn_spotlights WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Spotlight item not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  -- a key that is present is applied (null clears optional fields); a key that is absent keeps the stored value
  UPDATE public.bmn_spotlights SET
    kind             = CASE WHEN d ? 'kind'  THEN d->>'kind'  ELSE kind END,
    title            = CASE WHEN d ? 'title' THEN COALESCE(d->>'title','') ELSE title END,
    subtitle         = CASE WHEN d ? 'subtitle' THEN NULLIF(d->>'subtitle','') ELSE subtitle END,
    accent           = CASE WHEN d ? 'accent' THEN COALESCE(d->>'accent','gold') ELSE accent END,
    emoji            = CASE WHEN d ? 'emoji' THEN NULLIF(d->>'emoji','') ELSE emoji END,
    link_url         = CASE WHEN d ? 'link_url' THEN NULLIF(btrim(d->>'link_url'),'') ELSE link_url END,
    image_url        = CASE WHEN d ? 'image_url' THEN NULLIF(btrim(d->>'image_url'),'') ELSE image_url END,   -- NEW (S1)
    cta_label        = CASE WHEN d ? 'cta_label' THEN NULLIF(d->>'cta_label','') ELSE cta_label END,
    starts_at        = CASE WHEN d ? 'starts_at' THEN NULLIF(d->>'starts_at','')::timestamptz ELSE starts_at END,
    ends_at          = CASE WHEN d ? 'ends_at' THEN NULLIF(d->>'ends_at','')::timestamptz ELSE ends_at END,
    countdown_to     = CASE WHEN d ? 'countdown_to' THEN NULLIF(d->>'countdown_to','')::timestamptz ELSE countdown_to END,
    countdown_label  = CASE WHEN d ? 'countdown_label' THEN NULLIF(d->>'countdown_label','') ELSE countdown_label END,
    show_in_search   = CASE WHEN d ? 'show_in_search' THEN COALESCE((d->>'show_in_search')::boolean, true) ELSE show_in_search END,
    show_on_profiles = CASE WHEN d ? 'show_on_profiles' THEN COALESCE((d->>'show_on_profiles')::boolean, false) ELSE show_on_profiles END,
    priority         = CASE WHEN d ? 'priority' THEN COALESCE((d->>'priority')::smallint, 0) ELSE priority END,
    status           = CASE WHEN d ? 'status' THEN COALESCE(d->>'status','draft') ELSE status END,
    updated_by = v_actor, updated_at = now()
  WHERE id = v_row.id RETURNING * INTO v_row;
  INSERT INTO public.bmn_spotlight_audit (spotlight_id, actor, action, detail)
  VALUES (v_row.id, v_actor, CASE WHEN v_new THEN 'created' ELSE 'edited' END, jsonb_build_object('title', v_row.title, 'kind', v_row.kind, 'status', v_row.status));
  RETURN to_jsonb(v_row) || jsonb_build_object('state', public.bmn_spotlight_state(v_row));
EXCEPTION
  WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'A field has an invalid value (check dates, number and yes/no fields).' USING ERRCODE = '22023';
  WHEN check_violation THEN
    RAISE EXCEPTION 'Rejected: %', SQLERRM USING ERRCODE = '22023';
END $function$;

CREATE OR REPLACE FUNCTION public.bmn_spotlight_active(p_surface text DEFAULT 'search'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF p_surface IS NULL OR p_surface NOT IN ('search','profile') THEN RAISE EXCEPTION 'surface must be search or profile' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object(
    'now', now(),
    'items', COALESCE((
      SELECT jsonb_agg(to_jsonb(x) ORDER BY x.priority DESC, x.starts_at DESC NULLS LAST, x.created_at DESC)
      FROM (
        SELECT id, kind, title, subtitle, accent, emoji, link_url, image_url, cta_label, countdown_to, countdown_label, ends_at, starts_at, priority, created_at   -- image_url NEW (S1)
        FROM public.bmn_spotlights s
        WHERE s.status = 'published'
          AND (s.starts_at IS NULL OR s.starts_at <= now())
          AND (s.ends_at   IS NULL OR s.ends_at   >  now())
          AND ((p_surface = 'search' AND s.show_in_search) OR (p_surface = 'profile' AND s.show_on_profiles))
        ORDER BY s.priority DESC, s.starts_at DESC NULLS LAST, s.created_at DESC
        LIMIT 5
      ) x), '[]'::jsonb));
END $function$;
