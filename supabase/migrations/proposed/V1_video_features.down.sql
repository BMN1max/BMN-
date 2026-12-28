DROP FUNCTION IF EXISTS public.bmn_publish_due_posts();
-- Rollback for V1_video_features.sql (removes the new tables and columns; existing posts are untouched)
DROP TABLE IF EXISTS public.favourite_sounds, public.sounds, public.playlist_items, public.playlists;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS region;
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_kind_check;
ALTER TABLE public.posts DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS parent_post_id, DROP COLUMN IF EXISTS clip_start, DROP COLUMN IF EXISTS clip_end, DROP COLUMN IF EXISTS sound_id, DROP COLUMN IF EXISTS series_id, DROP COLUMN IF EXISTS episode_no, DROP COLUMN IF EXISTS chapters, DROP COLUMN IF EXISTS captions, DROP COLUMN IF EXISTS publish_at, DROP COLUMN IF EXISTS trial, DROP COLUMN IF EXISTS region;
ALTER TABLE public.posts DROP CONSTRAINT IF EXISTS posts_status_check;
ALTER TABLE public.posts ADD CONSTRAINT posts_status_check CHECK (status = ANY (ARRAY['draft','published','removed']));
