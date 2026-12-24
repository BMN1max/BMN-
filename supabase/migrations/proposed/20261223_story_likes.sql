-- PROPOSED, NOT APPLIED. Story likes. Adds ONE table; touches nothing else.
-- Needs the existing public.bmn_stories (already in production, with its own row-level security).
-- Rules: you can like a story only if you are allowed to see it (the existing bmn_stories SELECT policy is reused through the sub-select),
--        never your own story, one like per person per story; you can see your own likes and the likes on your own stories; you can take your like back.
BEGIN;
CREATE TABLE IF NOT EXISTS public.bmn_story_likes (
  story_id   uuid NOT NULL REFERENCES public.bmn_stories(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, user_id)
);
CREATE INDEX IF NOT EXISTS bmn_story_likes_user_idx ON public.bmn_story_likes (user_id);
ALTER TABLE public.bmn_story_likes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmn_story_likes FROM anon;
GRANT SELECT, INSERT, DELETE ON public.bmn_story_likes TO authenticated;

DROP POLICY IF EXISTS sl_select ON public.bmn_story_likes;
CREATE POLICY sl_select ON public.bmn_story_likes FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.bmn_stories s WHERE s.id = story_id AND s.user_id = auth.uid()));

DROP POLICY IF EXISTS sl_insert ON public.bmn_story_likes;
CREATE POLICY sl_insert ON public.bmn_story_likes FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid()
              AND EXISTS (SELECT 1 FROM public.bmn_stories s WHERE s.id = story_id AND s.user_id <> auth.uid()));   -- the sub-select only returns stories this member may see (bmn_stories RLS)

DROP POLICY IF EXISTS sl_delete ON public.bmn_story_likes;
CREATE POLICY sl_delete ON public.bmn_story_likes FOR DELETE TO authenticated USING (user_id = auth.uid());
COMMIT;
-- ROLLBACK: DROP TABLE IF EXISTS public.bmn_story_likes;
