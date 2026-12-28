-- =====================================================================
-- V1  Video features: replies, stitch, duet, remix, playlists / series, shared sounds, scheduled + trial posts, chapters, captions, region
-- STATUS: PROPOSED. Not run anywhere. Review first; apply only with approval.
-- WHAT IT DOES
--   * public.posts gets NULLABLE columns only (kind, parent_post_id, clip_start, clip_end, sound_id, series_id, episode_no,
--     chapters, captions, publish_at, trial, region). Existing rows keep working: kind defaults to 'original'.
--   * 'scheduled' is added to the allowed post statuses (a scheduled post is not visible until publish_at).
--   * New tables: playlists, playlist_items, sounds, favourite_sounds.  RLS is ON for all of them.
--   * profiles.region (text, optional, 2-letter country code the person chose) for "videos near me / from my country".
-- SECURITY  Owners write their own rows only. Public playlists and sounds are readable by everyone, private playlists only by the owner.
-- SAFE TO RERUN  Yes (IF NOT EXISTS / guarded).   ROLLBACK  V1_video_features.down.sql
-- =====================================================================
ALTER TABLE public.posts
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'original',
  ADD COLUMN IF NOT EXISTS parent_post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS clip_start numeric,
  ADD COLUMN IF NOT EXISTS clip_end numeric,
  ADD COLUMN IF NOT EXISTS sound_id uuid,
  ADD COLUMN IF NOT EXISTS series_id uuid,
  ADD COLUMN IF NOT EXISTS episode_no integer,
  ADD COLUMN IF NOT EXISTS chapters jsonb,
  ADD COLUMN IF NOT EXISTS captions jsonb,
  ADD COLUMN IF NOT EXISTS publish_at timestamptz,
  ADD COLUMN IF NOT EXISTS trial boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS region text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'posts_kind_check') THEN
    ALTER TABLE public.posts ADD CONSTRAINT posts_kind_check CHECK (kind IN ('original','reply','stitch','duet','remix'));
  END IF;
  ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_status_check;
  ALTER TABLE public.posts ADD CONSTRAINT posts_status_check CHECK (status = ANY (ARRAY['draft','published','removed','scheduled']));
END $$;
CREATE INDEX IF NOT EXISTS posts_parent_idx ON public.posts(parent_post_id) WHERE parent_post_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS posts_series_idx ON public.posts(series_id, episode_no) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS posts_publish_idx ON public.posts(publish_at) WHERE status = 'scheduled';
CREATE INDEX IF NOT EXISTS posts_region_idx ON public.posts(region) WHERE region IS NOT NULL;

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS region text;

CREATE TABLE IF NOT EXISTS public.playlists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description text,
  kind text NOT NULL DEFAULT 'playlist' CHECK (kind IN ('playlist','series')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.playlist_items (
  playlist_id uuid NOT NULL REFERENCES public.playlists(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (playlist_id, post_id)
);
CREATE TABLE IF NOT EXISTS public.sounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL,
  title text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.favourite_sounds (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sound_id uuid NOT NULL REFERENCES public.sounds(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, sound_id)
);
ALTER TABLE public.playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.playlist_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favourite_sounds ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS playlists_read ON public.playlists;
CREATE POLICY playlists_read ON public.playlists FOR SELECT USING (visibility = 'public' OR owner_id = auth.uid());
DROP POLICY IF EXISTS playlists_write ON public.playlists;
CREATE POLICY playlists_write ON public.playlists FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS playlist_items_read ON public.playlist_items;
CREATE POLICY playlist_items_read ON public.playlist_items FOR SELECT USING (EXISTS (SELECT 1 FROM public.playlists p WHERE p.id = playlist_id AND (p.visibility = 'public' OR p.owner_id = auth.uid())));
DROP POLICY IF EXISTS playlist_items_write ON public.playlist_items;
CREATE POLICY playlist_items_write ON public.playlist_items FOR ALL USING (EXISTS (SELECT 1 FROM public.playlists p WHERE p.id = playlist_id AND p.owner_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.playlists p WHERE p.id = playlist_id AND p.owner_id = auth.uid()));
DROP POLICY IF EXISTS sounds_read ON public.sounds;
CREATE POLICY sounds_read ON public.sounds FOR SELECT USING (true);
DROP POLICY IF EXISTS sounds_write ON public.sounds;
CREATE POLICY sounds_write ON public.sounds FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS favourite_sounds_own ON public.favourite_sounds;
CREATE POLICY favourite_sounds_own ON public.favourite_sounds FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Scheduled posts go live when their time has come. Any signed-in visitor's app calls this when it opens; it only ever flips rows whose publish_at has already passed.
CREATE OR REPLACE FUNCTION public.bmn_publish_due_posts() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n integer;
BEGIN
  UPDATE public.posts SET status = 'published', created_at = now(), updated_at = now() WHERE status = 'scheduled' AND publish_at IS NOT NULL AND publish_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.bmn_publish_due_posts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmn_publish_due_posts() TO authenticated;
