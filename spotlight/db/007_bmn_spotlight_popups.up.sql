-- BMN Spotlight - Pop Up campaigns (007)   PROPOSED - not applied to production.
-- Adds: tables bmn_popups + bmn_popup_views, and 10 functions. Changes NO existing table, row, policy or function.
-- Reuses public.is_bmn_owner() (the same owner check as Spotlight) and writes to public.bmn_spotlight_audit for the owner's history.
-- Same safety model as 003_bmn_spotlight:
--   * nobody can read or write the tables directly (RLS on, no policies, every table privilege revoked from anon/authenticated);
--   * every action goes through SECURITY DEFINER functions with a fixed search_path;
--   * every owner function re-checks public.is_bmn_owner() inside the database, so hiding a button is never the protection.
-- Member side (authenticated only, never anon):
--   bmn_popup_claim(p_standalone)  picks the best live campaign for this member AND counts the impression in the same statement.
--                                  The per-member row is locked by INSERT .. ON CONFLICT DO UPDATE, so two phones / two tabs opening at the same
--                                  moment can never push a member past the display limit, and a quick reload cannot repeat the popup (30 min cooldown).
--   bmn_popup_dismiss(id) / bmn_popup_cta(id) record what the member did.
-- Audience rules enforced here: signed-in member, account older than 10 minutes (not a brand-new registration), campaign published and inside its dates,
--   under its display limit, and the app reports it is running as an installed home-screen app. (The "installed" flag is reported by the browser;
--   no server can prove it, so this is a product rule enforced honestly on the client and refused here if the client says "not installed".)
BEGIN;

CREATE TABLE IF NOT EXISTS public.bmn_popups (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 80),
  message     text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 500),
  image_url   text CHECK (image_url IS NULL OR (char_length(image_url) <= 500 AND image_url ~ '^https://[^[:space:]]+$')),
  cta_label   text CHECK (cta_label IS NULL OR char_length(btrim(cta_label)) BETWEEN 1 AND 24),
  cta_url     text CHECK (cta_url IS NULL OR (char_length(cta_url) <= 500 AND (cta_url ~ '^https://[^[:space:]]+$' OR cta_url ~ '^/[^/[:space:]][^[:space:]]*$'))),
  theme       text NOT NULL DEFAULT 'aurora' CHECK (theme IN ('aurora','sunset','midnight','gold','rose','ocean','plain')),
  bg_from     text CHECK (bg_from IS NULL OR bg_from ~ '^#[0-9a-fA-F]{6}$'),
  bg_to       text CHECK (bg_to   IS NULL OR bg_to   ~ '^#[0-9a-fA-F]{6}$'),
  text_color  text CHECK (text_color IS NULL OR text_color ~ '^#[0-9a-fA-F]{6}$'),
  effect      text NOT NULL DEFAULT 'none' CHECK (effect IN ('none','balloons','hearts','confetti','glow','shake','cinematic','celebrate')),
  open_anim   text NOT NULL DEFAULT 'rise' CHECK (open_anim IN ('fade','rise','zoom','cinematic')),
  close_anim  text NOT NULL DEFAULT 'fade' CHECK (close_anim IN ('fade','drop','zoom')),
  max_shows   smallint NOT NULL DEFAULT 1 CHECK (max_shows BETWEEN 1 AND 50),
  starts_at   timestamptz,
  ends_at     timestamptz,
  priority    smallint NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused')),
  created_by  uuid,
  updated_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmn_popups_window_ok CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT bmn_popups_cta_pair CHECK ((cta_label IS NULL) = (cta_url IS NULL))
);
CREATE INDEX IF NOT EXISTS bmn_popups_live_ix ON public.bmn_popups (status, starts_at, ends_at);

-- one row per member and campaign: the server-side record of what that member has seen and done
CREATE TABLE IF NOT EXISTS public.bmn_popup_views (
  popup_id   uuid NOT NULL REFERENCES public.bmn_popups(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  shows      integer NOT NULL DEFAULT 0 CHECK (shows >= 0),
  dismissals integer NOT NULL DEFAULT 0 CHECK (dismissals >= 0),
  cta_clicks integer NOT NULL DEFAULT 0 CHECK (cta_clicks >= 0),
  first_at   timestamptz NOT NULL DEFAULT now(),
  last_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (popup_id, user_id)
);
CREATE INDEX IF NOT EXISTS bmn_popup_views_user_ix ON public.bmn_popup_views (user_id, last_at DESC);

ALTER TABLE public.bmn_popups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmn_popup_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmn_popups, public.bmn_popup_views FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION public.bmn_popup_assert_owner() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v uuid := auth.uid();
BEGIN
  IF v IS NULL OR NOT public.is_bmn_owner() THEN RAISE EXCEPTION 'Only the BMN owner can manage Pop Ups.' USING ERRCODE = '42501'; END IF;
  RETURN v;
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_state(p public.bmn_popups) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN p.status = 'draft'  THEN 'draft'
    WHEN p.status = 'paused' THEN 'paused'
    WHEN p.ends_at   IS NOT NULL AND p.ends_at   <= now() THEN 'expired'
    WHEN p.starts_at IS NOT NULL AND p.starts_at >  now() THEN 'scheduled'
    ELSE 'active' END
$$;

-- ---------------------------------------------------------------------------------------------------------------- member side
CREATE OR REPLACE FUNCTION public.bmn_popup_claim(p_standalone boolean DEFAULT false) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_created timestamptz;
  r public.bmn_popups;
  v_got integer;
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('popup', NULL, 'now', now()); END IF;            -- logged-out visitors: nothing
  IF p_standalone IS NOT TRUE THEN RETURN jsonb_build_object('popup', NULL, 'now', now()); END IF; -- ordinary browser tab: nothing
  PERFORM pg_advisory_xact_lock(hashtextextended('bmn_popup:' || v_uid::text, 0));   -- one claim at a time per member: two devices opening together cannot both pass the checks below
  SELECT created_at INTO v_created FROM auth.users WHERE id = v_uid;
  IF v_created IS NULL OR v_created > now() - interval '10 minutes' THEN RETURN jsonb_build_object('popup', NULL, 'now', now()); END IF; -- brand-new registration: nothing
  -- only one popup per member per 30 minutes, whatever campaign it was (one at a time, predictable)
  IF EXISTS (SELECT 1 FROM public.bmn_popup_views v WHERE v.user_id = v_uid AND v.last_at > now() - interval '30 minutes' AND v.shows > 0) THEN
    RETURN jsonb_build_object('popup', NULL, 'now', now());
  END IF;
  FOR r IN
    SELECT p.* FROM public.bmn_popups p
    WHERE public.bmn_popup_state(p) = 'active'
      AND COALESCE((SELECT v.shows FROM public.bmn_popup_views v WHERE v.popup_id = p.id AND v.user_id = v_uid), 0) < p.max_shows
    ORDER BY p.priority DESC, p.starts_at DESC NULLS LAST, p.created_at DESC
    LIMIT 5
  LOOP
    -- count the impression atomically; the WHERE keeps the member under the limit even if two devices race
    INSERT INTO public.bmn_popup_views AS v (popup_id, user_id, shows, first_at, last_at) VALUES (r.id, v_uid, 1, now(), now())
    ON CONFLICT (popup_id, user_id) DO UPDATE SET shows = v.shows + 1, last_at = now() WHERE v.shows < r.max_shows AND v.last_at < now() - interval '30 minutes'
    RETURNING 1 INTO v_got;
    IF v_got IS NOT NULL THEN
      RETURN jsonb_build_object('now', now(), 'popup', jsonb_build_object(
        'id', r.id, 'title', r.title, 'message', r.message, 'image_url', r.image_url, 'cta_label', r.cta_label, 'cta_url', r.cta_url,
        'theme', r.theme, 'bg_from', r.bg_from, 'bg_to', r.bg_to, 'text_color', r.text_color, 'effect', r.effect,
        'open_anim', r.open_anim, 'close_anim', r.close_anim));
    END IF;
  END LOOP;
  RETURN jsonb_build_object('popup', NULL, 'now', now());
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_dismiss(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  UPDATE public.bmn_popup_views SET dismissals = dismissals + 1, last_at = now() WHERE popup_id = p_id AND user_id = auth.uid() AND shows > 0;
  RETURN FOUND;
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_cta(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;
  UPDATE public.bmn_popup_views SET cta_clicks = cta_clicks + 1, last_at = now() WHERE popup_id = p_id AND user_id = auth.uid() AND shows > 0;
  RETURN FOUND;
END $$;

-- ---------------------------------------------------------------------------------------------------------------- owner side
CREATE OR REPLACE FUNCTION public.bmn_popup_owner_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.bmn_popup_assert_owner();
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(p) || jsonb_build_object('state', public.bmn_popup_state(p),
      'impressions', COALESCE(a.shows, 0), 'unique_members', COALESCE(a.members, 0), 'dismissals', COALESCE(a.dismissals, 0), 'cta_clicks', COALESCE(a.cta, 0))
      ORDER BY p.created_at DESC)
    FROM public.bmn_popups p
    LEFT JOIN (SELECT popup_id, sum(shows) AS shows, count(*) FILTER (WHERE shows > 0) AS members, sum(dismissals) AS dismissals, sum(cta_clicks) AS cta
               FROM public.bmn_popup_views GROUP BY popup_id) a ON a.popup_id = p.id), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_owner_save(p_id uuid, p_data jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_actor uuid := public.bmn_popup_assert_owner();
  v_row public.bmn_popups;
  d jsonb := COALESCE(p_data, '{}'::jsonb);
  v_new boolean := p_id IS NULL;
BEGIN
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'data must be an object' USING ERRCODE = '22023'; END IF;
  IF v_new THEN
    INSERT INTO public.bmn_popups (title, message, created_by, updated_by) VALUES (COALESCE(d->>'title', ''), COALESCE(d->>'message', ''), v_actor, v_actor) RETURNING * INTO v_row;
  ELSE
    SELECT * INTO v_row FROM public.bmn_popups WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pop Up not found' USING ERRCODE = 'P0002'; END IF;
  END IF;
  UPDATE public.bmn_popups SET
    title      = CASE WHEN d ? 'title'   THEN COALESCE(btrim(d->>'title'), '')   ELSE title END,
    message    = CASE WHEN d ? 'message' THEN COALESCE(btrim(d->>'message'), '') ELSE message END,
    image_url  = CASE WHEN d ? 'image_url'  THEN NULLIF(btrim(d->>'image_url'), '')  ELSE image_url END,
    cta_label  = CASE WHEN d ? 'cta_label'  THEN NULLIF(btrim(d->>'cta_label'), '')  ELSE cta_label END,
    cta_url    = CASE WHEN d ? 'cta_url'    THEN NULLIF(btrim(d->>'cta_url'), '')    ELSE cta_url END,
    theme      = CASE WHEN d ? 'theme'      THEN COALESCE(d->>'theme', 'aurora')     ELSE theme END,
    bg_from    = CASE WHEN d ? 'bg_from'    THEN NULLIF(d->>'bg_from', '')           ELSE bg_from END,
    bg_to      = CASE WHEN d ? 'bg_to'      THEN NULLIF(d->>'bg_to', '')             ELSE bg_to END,
    text_color = CASE WHEN d ? 'text_color' THEN NULLIF(d->>'text_color', '')        ELSE text_color END,
    effect     = CASE WHEN d ? 'effect'     THEN COALESCE(d->>'effect', 'none')      ELSE effect END,
    open_anim  = CASE WHEN d ? 'open_anim'  THEN COALESCE(d->>'open_anim', 'rise')   ELSE open_anim END,
    close_anim = CASE WHEN d ? 'close_anim' THEN COALESCE(d->>'close_anim', 'fade')  ELSE close_anim END,
    max_shows  = CASE WHEN d ? 'max_shows'  THEN COALESCE((d->>'max_shows')::smallint, 1) ELSE max_shows END,
    starts_at  = CASE WHEN d ? 'starts_at'  THEN NULLIF(d->>'starts_at', '')::timestamptz ELSE starts_at END,
    ends_at    = CASE WHEN d ? 'ends_at'    THEN NULLIF(d->>'ends_at', '')::timestamptz   ELSE ends_at END,
    priority   = CASE WHEN d ? 'priority'   THEN COALESCE((d->>'priority')::smallint, 0)  ELSE priority END,
    status     = CASE WHEN d ? 'status'     THEN COALESCE(d->>'status', 'draft')     ELSE status END,
    updated_by = v_actor, updated_at = now()
  WHERE id = v_row.id RETURNING * INTO v_row;
  INSERT INTO public.bmn_spotlight_audit (spotlight_id, actor, action, detail)
  VALUES (v_row.id, v_actor, CASE WHEN v_new THEN 'popup_created' ELSE 'popup_edited' END, jsonb_build_object('title', v_row.title, 'status', v_row.status));
  RETURN to_jsonb(v_row) || jsonb_build_object('state', public.bmn_popup_state(v_row));
EXCEPTION
  WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'A field has an invalid value (check dates, numbers and colours).' USING ERRCODE = '22023';
  WHEN check_violation THEN
    RAISE EXCEPTION 'Rejected: %', SQLERRM USING ERRCODE = '22023';
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_owner_set_status(p_id uuid, p_status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := public.bmn_popup_assert_owner(); v_row public.bmn_popups;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('draft','published','paused') THEN RAISE EXCEPTION 'status must be draft, published or paused' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmn_popups SET status = p_status, updated_by = v_actor, updated_at = now() WHERE id = p_id RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pop Up not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.bmn_spotlight_audit (spotlight_id, actor, action, detail) VALUES (p_id, v_actor, 'popup_status_' || p_status, jsonb_build_object('title', v_row.title));
  RETURN to_jsonb(v_row) || jsonb_build_object('state', public.bmn_popup_state(v_row));
END $$;

CREATE OR REPLACE FUNCTION public.bmn_popup_owner_delete(p_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_actor uuid := public.bmn_popup_assert_owner(); v_row public.bmn_popups;
BEGIN
  DELETE FROM public.bmn_popups WHERE id = p_id RETURNING * INTO v_row;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pop Up not found' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.bmn_spotlight_audit (spotlight_id, actor, action, detail) VALUES (p_id, v_actor, 'popup_deleted', jsonb_build_object('title', v_row.title));
  RETURN true;
END $$;

-- ---------------------------------------------------------------------------------------------------------------- privileges
REVOKE ALL ON FUNCTION public.bmn_popup_assert_owner(), public.bmn_popup_state(public.bmn_popups), public.bmn_popup_claim(boolean),
  public.bmn_popup_dismiss(uuid), public.bmn_popup_cta(uuid), public.bmn_popup_owner_list(), public.bmn_popup_owner_save(uuid, jsonb),
  public.bmn_popup_owner_set_status(uuid, text), public.bmn_popup_owner_delete(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmn_popup_claim(boolean), public.bmn_popup_dismiss(uuid), public.bmn_popup_cta(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmn_popup_state(public.bmn_popups), public.bmn_popup_assert_owner(), public.bmn_popup_owner_list(), public.bmn_popup_owner_save(uuid, jsonb),
  public.bmn_popup_owner_set_status(uuid, text), public.bmn_popup_owner_delete(uuid) TO authenticated, service_role;

COMMIT;
