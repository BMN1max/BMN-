-- =====================================================================================================
-- BMN Spotlight 004 — Top Trends (computed from real engagement) + owner-featured content.
-- PROPOSED. NOT APPLIED. Run it yourself in the Supabase SQL editor only after you approve it.
--
-- ADDITIVE ONLY. It creates 3 new tables, 7 new functions and 5 new indexes on existing tables
-- (indexes change no data). It does not alter, rename or drop any existing table, column, row or policy,
-- and it does not need migration 003 (they work side by side). Rollback: 004_bmn_spotlight_trends.down.sql
--
--   bmn_trend_category_tags  hashtag -> category map used by Top Trends (you can add/remove tags with SQL)
--   bmn_featured             items YOU pin to Spotlight (a post, a creator or an event link) — shown as
--                            "Featured by BMN", always separate from automatic trends
--   bmn_featured_audit       who changed what in bmn_featured, and when
--
--   bmn_trending(category, hours, limit)  read-only ranking. Counts likes, comments, saves, reposts and unique
--       views made in the time window on published posts, ignoring a creator's engagement with their own posts.
--       Returns the real counts with every ranked item (nothing is estimated). Anyone may call it.
--   bmn_featured_active()                 the published, in-date featured items. Anyone may call it.
--   bmn_featured_list / _save / _set_status / _delete   owner only (public.is_bmn_owner()), audited.
--
-- Tables have RLS on and no table grants: they are reachable only through these functions.
-- =====================================================================================================
BEGIN;

CREATE TABLE IF NOT EXISTS public.bmn_trend_category_tags (
  category text NOT NULL CHECK (category IN ('entertainment','sports','music','technology','culture')),
  tag      text NOT NULL CHECK (tag ~ '^[a-z0-9_]{1,40}$'),
  PRIMARY KEY (category, tag)
);
INSERT INTO public.bmn_trend_category_tags (category, tag)
SELECT c, t FROM (VALUES
  ('sports','sports'),('sports','football'),('sports','soccer'),('sports','basketball'),('sports','nba'),('sports','afcon'),
  ('sports','worldcup'),('sports','boxing'),('sports','athletics'),('sports','premierleague'),('sports','superfalcons'),('sports','supereagles'),
  ('music','music'),('music','afrobeats'),('music','amapiano'),('music','song'),('music','cover'),('music','dance'),('music','concert'),
  ('music','rap'),('music','gospel'),('music','afropop'),('music','newmusic'),
  ('entertainment','entertainment'),('entertainment','comedy'),('entertainment','skit'),('entertainment','movie'),('entertainment','film'),
  ('entertainment','tv'),('entertainment','nollywood'),('entertainment','celebrity'),('entertainment','meme'),('entertainment','bbnaija'),
  ('technology','tech'),('technology','technology'),('technology','ai'),('technology','coding'),('technology','gadgets'),
  ('technology','iphone'),('technology','android'),('technology','startup'),('technology','gaming'),
  ('culture','culture'),('culture','fashion'),('culture','food'),('culture','lagos'),('culture','naija'),('culture','travel'),
  ('culture','art'),('culture','history'),('culture','language'),('culture','abuja'),('culture','africa')
) v(c, t)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.bmn_featured (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_type   text NOT NULL CHECK (item_type IN ('post','creator','link')),
  slot        text NOT NULL DEFAULT 'carousel' CHECK (slot IN ('hero','carousel')),
  post_id     uuid REFERENCES public.posts(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  link_url    text CHECK (link_url IS NULL OR (link_url ~ '^https://[^\s<>"]+$' AND char_length(link_url) <= 500)),
  cover_url   text CHECK (cover_url IS NULL OR (cover_url ~ '^https://[^\s<>"]+$' AND char_length(cover_url) <= 500)),
  headline    text NOT NULL CHECK (char_length(btrim(headline)) BETWEEN 1 AND 90),
  blurb       text CHECK (blurb IS NULL OR char_length(blurb) <= 240),
  category    text CHECK (category IS NULL OR category IN ('entertainment','sports','music','technology','culture')),
  priority    integer NOT NULL DEFAULT 0 CHECK (priority BETWEEN -100 AND 100),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused')),
  starts_at   timestamptz,
  ends_at     timestamptz,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmn_featured_window CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CONSTRAINT bmn_featured_target CHECK (
    (item_type = 'post'    AND post_id IS NOT NULL AND user_id IS NULL AND link_url IS NULL) OR
    (item_type = 'creator' AND user_id IS NOT NULL AND post_id IS NULL AND link_url IS NULL) OR
    (item_type = 'link'    AND link_url IS NOT NULL AND post_id IS NULL AND user_id IS NULL))
);
CREATE INDEX IF NOT EXISTS bmn_featured_live_ix ON public.bmn_featured (status, starts_at, ends_at);

CREATE TABLE IF NOT EXISTS public.bmn_featured_audit (
  id          bigserial PRIMARY KEY,
  featured_id uuid,
  action      text NOT NULL,
  actor       uuid,
  at          timestamptz NOT NULL DEFAULT now(),
  detail      jsonb
);

ALTER TABLE public.bmn_trend_category_tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmn_featured            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmn_featured_audit      ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmn_trend_category_tags, public.bmn_featured, public.bmn_featured_audit FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.bmn_featured_audit_id_seq FROM PUBLIC, anon, authenticated;

-- Time-window lookups for the ranking (new indexes on existing tables; no data changes).
CREATE INDEX IF NOT EXISTS bmn_trend_likes_created_ix        ON public.likes (created_at);
CREATE INDEX IF NOT EXISTS bmn_trend_comments_created_ix     ON public.comments (created_at);
CREATE INDEX IF NOT EXISTS bmn_trend_post_saves_created_ix   ON public.post_saves (created_at);
CREATE INDEX IF NOT EXISTS bmn_trend_post_reposts_created_ix ON public.post_reposts (created_at);
CREATE INDEX IF NOT EXISTS bmn_trend_post_views_created_ix   ON public.post_views (created_at);

-- ---------------------------------------------------------------------------------------------------
-- Top Trends. Weights: like 3, comment 4, save 4, repost 5, unique viewer 1. Engagement by the post's
-- own creator is ignored. Score is divided by (age_in_days + 2)^0.8 so fresh posts can surface.
-- p_category: all | entertainment | sports | music | technology | culture | creators
-- A post belongs to a category when posts.category says so or when it carries a mapped hashtag.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bmn_trending(p_category text DEFAULT 'all', p_hours integer DEFAULT 168, p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_cat   text := lower(btrim(coalesce(p_category, 'all')));
  v_hours integer := least(720, greatest(1, coalesce(p_hours, 168)));
  v_limit integer := least(50, greatest(1, coalesce(p_limit, 20)));
  v_since timestamptz := now() - make_interval(hours => least(720, greatest(1, coalesce(p_hours, 168))));
  v_posts jsonb; v_tags jsonb; v_creators jsonb;
BEGIN
  IF v_cat NOT IN ('all','entertainment','sports','music','technology','culture','creators') THEN
    RAISE EXCEPTION 'Unknown trend category.' USING ERRCODE = '22023';
  END IF;

  WITH p AS (
    SELECT po.id, po.user_id, po.created_at, lower(btrim(coalesce(po.category, ''))) AS cat,
           ARRAY(SELECT DISTINCT lower(x) FROM (
                   SELECT (regexp_matches(coalesce(po.caption,'') || ' ' || coalesce(po.content,'') || ' ' || coalesce(po.title,''), '#([[:alnum:]_]{1,40})', 'g'))[1] AS x
                   UNION ALL SELECT ltrim(t, '#') FROM unnest(coalesce(po.tags, '{}'::text[])) t) s
                 WHERE x ~ '^[[:alnum:]_]{1,40}$') AS tags
    FROM public.posts po
    WHERE po.status = 'published'
  ),
  pc AS (
    SELECT p.*, ARRAY(SELECT DISTINCT c FROM (
             SELECT p.cat AS c WHERE p.cat IN ('entertainment','sports','music','technology','culture')
             UNION SELECT m.category FROM public.bmn_trend_category_tags m WHERE m.tag = ANY (p.tags)) z) AS cats
    FROM p
  ),
  e AS (
    SELECT pc.id, pc.user_id, pc.created_at, pc.tags, pc.cats,
      (SELECT count(*) FROM public.likes l        WHERE l.post_id = pc.id AND l.created_at >= v_since AND l.user_id <> pc.user_id) AS likes,
      (SELECT count(*) FROM public.comments c     WHERE c.post_id = pc.id AND c.created_at >= v_since AND c.user_id <> pc.user_id) AS comments,
      (SELECT count(*) FROM public.post_saves s   WHERE s.post_id = pc.id AND s.created_at >= v_since AND s.user_id <> pc.user_id) AS saves,
      (SELECT count(*) FROM public.post_reposts r WHERE r.post_id = pc.id AND r.created_at >= v_since AND r.user_id <> pc.user_id) AS reposts,
      (SELECT count(DISTINCT v.user_id) FROM public.post_views v WHERE v.post_id = pc.id AND v.created_at >= v_since AND v.user_id <> pc.user_id) AS views
    FROM pc
    WHERE v_cat IN ('all','creators') OR v_cat = ANY (pc.cats)
  ),
  s AS (
    SELECT e.*, round(((e.likes*3 + e.comments*4 + e.saves*4 + e.reposts*5 + e.views)::numeric
                 / power(greatest(extract(epoch FROM now() - e.created_at) / 86400.0, 0) + 2, 0.8))::numeric, 4) AS score
    FROM e WHERE e.likes + e.comments + e.saves + e.reposts + e.views > 0
  ),
  ranked AS (SELECT * FROM s ORDER BY score DESC, created_at DESC, id),
  top_posts AS (SELECT * FROM ranked LIMIT v_limit),
  tg AS (SELECT t AS tag, count(*) AS posts FROM ranked, unnest(ranked.tags) t GROUP BY t ORDER BY count(*) DESC, t LIMIT 12),
  cr AS (
    SELECT u.user_id, sum(u.posts)::bigint AS posts, sum(u.likes)::bigint AS likes, sum(u.comments)::bigint AS comments,
           sum(u.saves)::bigint AS saves, sum(u.reposts)::bigint AS reposts, sum(u.views)::bigint AS views,
           sum(u.new_followers)::bigint AS new_followers, round(sum(u.score), 4) AS score
    FROM (
      SELECT ranked.user_id, 1 AS posts, likes, comments, saves, reposts, views, 0 AS new_followers, score FROM ranked
      UNION ALL
      SELECT f.following_id, 0, 0, 0, 0, 0, 0, 1, 6 FROM public.follows f WHERE f.created_at >= v_since
    ) u
    JOIN public.profiles pr ON pr.id = u.user_id
    GROUP BY u.user_id ORDER BY round(sum(u.score), 4) DESC, u.user_id LIMIT v_limit
  )
  SELECT
    CASE WHEN v_cat = 'creators' THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object(
      'post_id', id, 'user_id', user_id, 'likes', likes, 'comments', comments, 'saves', saves, 'reposts', reposts,
      'views', views, 'score', score, 'categories', to_jsonb(cats)) ORDER BY score DESC, created_at DESC, id) FROM top_posts), '[]'::jsonb) END,
    CASE WHEN v_cat = 'creators' THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('tag', tag, 'posts', posts) ORDER BY posts DESC, tag) FROM tg), '[]'::jsonb) END,
    CASE WHEN v_cat = 'creators' THEN coalesce((SELECT jsonb_agg(to_jsonb(cr) ORDER BY score DESC, user_id) FROM cr), '[]'::jsonb) ELSE '[]'::jsonb END
  INTO v_posts, v_tags, v_creators;

  RETURN jsonb_build_object('window_hours', v_hours, 'category', v_cat, 'generated_at', now(),
                            'posts', v_posts, 'tags', v_tags, 'creators', v_creators);
END $$;

CREATE OR REPLACE FUNCTION public.bmn_featured_active()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('now', now(), 'items', coalesce(jsonb_agg(x ORDER BY (x->>'priority')::int DESC, x->>'id'), '[]'::jsonb))
  FROM (
    SELECT jsonb_build_object('id', f.id, 'item_type', f.item_type, 'slot', f.slot, 'post_id', f.post_id, 'user_id', f.user_id,
             'headline', f.headline, 'blurb', f.blurb, 'link_url', f.link_url, 'cover_url', f.cover_url, 'category', f.category,
             'priority', f.priority, 'starts_at', f.starts_at, 'ends_at', f.ends_at) AS x
    FROM public.bmn_featured f
    LEFT JOIN public.posts po ON po.id = f.post_id
    WHERE f.status = 'published'
      AND (f.starts_at IS NULL OR f.starts_at <= now())
      AND (f.ends_at IS NULL OR f.ends_at > now())
      AND (f.item_type <> 'post' OR po.status = 'published')
    ORDER BY f.priority DESC, f.updated_at DESC
    LIMIT 20
  ) q;
$$;

CREATE OR REPLACE FUNCTION public.bmn_featured_assert_owner() RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_bmn_owner() THEN
    RAISE EXCEPTION 'Only the BMN owner can manage featured content.' USING ERRCODE = '42501';
  END IF;
  RETURN auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.bmn_featured_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.bmn_featured_assert_owner();
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.priority DESC, f.updated_at DESC) FROM public.bmn_featured f), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.bmn_featured_save(p_item jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_me uuid := public.bmn_featured_assert_owner();
  v_id uuid := nullif(p_item->>'id', '')::uuid;
  v_type text := p_item->>'item_type';
  v_post uuid := nullif(p_item->>'post_id', '')::uuid;
  v_user uuid := nullif(p_item->>'user_id', '')::uuid;
BEGIN
  IF v_type = 'post' AND NOT EXISTS (SELECT 1 FROM public.posts WHERE id = v_post AND status = 'published') THEN
    RAISE EXCEPTION 'That post does not exist or is not published.' USING ERRCODE = '22023';
  END IF;
  IF v_type = 'creator' AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    RAISE EXCEPTION 'That creator does not exist.' USING ERRCODE = '22023';
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.bmn_featured (item_type, slot, post_id, user_id, link_url, cover_url, headline, blurb, category, priority, starts_at, ends_at, created_by, updated_by)
    VALUES (v_type, coalesce(nullif(p_item->>'slot', ''), 'carousel'), CASE WHEN v_type = 'post' THEN v_post END, CASE WHEN v_type = 'creator' THEN v_user END,
            CASE WHEN v_type = 'link' THEN nullif(p_item->>'link_url', '') END, nullif(p_item->>'cover_url', ''), btrim(coalesce(p_item->>'headline', '')),
            nullif(btrim(coalesce(p_item->>'blurb', '')), ''), nullif(p_item->>'category', ''), coalesce(nullif(p_item->>'priority', '')::int, 0),
            nullif(p_item->>'starts_at', '')::timestamptz, nullif(p_item->>'ends_at', '')::timestamptz, v_me, v_me)
    RETURNING id INTO v_id;
    INSERT INTO public.bmn_featured_audit (featured_id, action, actor, detail) VALUES (v_id, 'create', v_me, p_item);
  ELSE
    UPDATE public.bmn_featured SET item_type = v_type, slot = coalesce(nullif(p_item->>'slot', ''), 'carousel'),
      post_id = CASE WHEN v_type = 'post' THEN v_post END, user_id = CASE WHEN v_type = 'creator' THEN v_user END,
      link_url = CASE WHEN v_type = 'link' THEN nullif(p_item->>'link_url', '') END, cover_url = nullif(p_item->>'cover_url', ''),
      headline = btrim(coalesce(p_item->>'headline', '')), blurb = nullif(btrim(coalesce(p_item->>'blurb', '')), ''),
      category = nullif(p_item->>'category', ''), priority = coalesce(nullif(p_item->>'priority', '')::int, 0),
      starts_at = nullif(p_item->>'starts_at', '')::timestamptz, ends_at = nullif(p_item->>'ends_at', '')::timestamptz,
      updated_by = v_me, updated_at = now()
    WHERE id = v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Featured item not found.' USING ERRCODE = 'P0002'; END IF;
    INSERT INTO public.bmn_featured_audit (featured_id, action, actor, detail) VALUES (v_id, 'update', v_me, p_item);
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.bmn_featured_set_status(p_id uuid, p_status text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_me uuid := public.bmn_featured_assert_owner();
BEGIN
  IF p_status NOT IN ('draft','published','paused') THEN RAISE EXCEPTION 'Unknown status.' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmn_featured SET status = p_status, updated_by = v_me, updated_at = now() WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Featured item not found.' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.bmn_featured_audit (featured_id, action, actor, detail) VALUES (p_id, 'status', v_me, jsonb_build_object('status', p_status));
END $$;

CREATE OR REPLACE FUNCTION public.bmn_featured_delete(p_id uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_me uuid := public.bmn_featured_assert_owner(); v_row jsonb;
BEGIN
  SELECT to_jsonb(f) INTO v_row FROM public.bmn_featured f WHERE f.id = p_id;
  IF v_row IS NULL THEN RAISE EXCEPTION 'Featured item not found.' USING ERRCODE = 'P0002'; END IF;
  DELETE FROM public.bmn_featured WHERE id = p_id;
  INSERT INTO public.bmn_featured_audit (featured_id, action, actor, detail) VALUES (p_id, 'delete', v_me, v_row);
END $$;

REVOKE ALL ON FUNCTION public.bmn_trending(text, integer, integer), public.bmn_featured_active(), public.bmn_featured_assert_owner(),
  public.bmn_featured_list(), public.bmn_featured_save(jsonb), public.bmn_featured_set_status(uuid, text), public.bmn_featured_delete(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmn_trending(text, integer, integer), public.bmn_featured_active() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmn_featured_list(), public.bmn_featured_save(jsonb), public.bmn_featured_set_status(uuid, text),
  public.bmn_featured_delete(uuid) TO authenticated, service_role;

COMMIT;
