-- Local Postgres test for 20261223_story_likes.sql (stub copies of the production bmn_stories table + policies). Rolls back.
BEGIN;
CREATE TABLE auth.users2 (id uuid PRIMARY KEY);  -- not used; auth.users stub comes from /tmp/pg_stub.sql
CREATE TABLE public.follows (follower_id uuid, following_id uuid);
CREATE TABLE public.bmn_stories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE, kind text NOT NULL, audience text NOT NULL DEFAULT 'followers', expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours');
ALTER TABLE public.bmn_stories ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.bmn_stories, public.follows TO authenticated;
CREATE POLICY stories_select ON public.bmn_stories FOR SELECT TO authenticated USING (expires_at > now() AND (user_id = auth.uid() OR audience='public' OR (audience='followers' AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id=auth.uid() AND f.following_id=bmn_stories.user_id))));
INSERT INTO auth.users(id) VALUES ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222'),('33333333-3333-4333-8333-333333333333');
INSERT INTO public.bmn_stories(id,user_id,kind,audience) VALUES ('a0000000-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','text','followers'),('a0000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','text','public');
INSERT INTO public.follows VALUES ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
\i 20261223_story_likes.sql
CREATE FUNCTION pg_temp.as_user(u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', u, true) $$;
DO $t$
DECLARE n int; ok boolean;
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM pg_temp.as_user('11111111-1111-4111-8111-111111111111');
  INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111');   -- follower likes a followers story
  BEGIN INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000001','11111111-1111-4111-8111-111111111111'); RAISE EXCEPTION 'duplicate allowed'; EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222'); RAISE EXCEPTION 'liked as someone else'; EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  PERFORM pg_temp.as_user('33333333-3333-4333-8333-333333333333');
  BEGIN INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000001','33333333-3333-4333-8333-333333333333'); RAISE EXCEPTION 'stranger liked a followers-only story'; EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000002','33333333-3333-4333-8333-333333333333');   -- public story: anyone
  SELECT count(*) INTO n FROM public.bmn_story_likes; IF n <> 1 THEN RAISE EXCEPTION 'stranger sees others likes (%)', n; END IF;
  PERFORM pg_temp.as_user('22222222-2222-4222-8222-222222222222');
  SELECT count(*) INTO n FROM public.bmn_story_likes; IF n <> 2 THEN RAISE EXCEPTION 'owner should see 2 likes, saw %', n; END IF;
  BEGIN INSERT INTO public.bmn_story_likes(story_id,user_id) VALUES ('a0000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222'); RAISE EXCEPTION 'liked own story'; EXCEPTION WHEN insufficient_privilege OR check_violation THEN NULL; END;
  PERFORM pg_temp.as_user('11111111-1111-4111-8111-111111111111');
  DELETE FROM public.bmn_story_likes WHERE story_id='a0000000-0000-4000-8000-000000000001'; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 1 THEN RAISE EXCEPTION 'could not take own like back'; END IF;
  DELETE FROM public.bmn_story_likes WHERE story_id='a0000000-0000-4000-8000-000000000002'; GET DIAGNOSTICS n = ROW_COUNT; IF n <> 0 THEN RAISE EXCEPTION 'deleted someone elses like'; END IF;
  RESET ROLE; RAISE NOTICE 'STORY LIKES TESTS PASSED';
END $t$;
ROLLBACK;
