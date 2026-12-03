-- Tests for C2_companion_conversations.sql (run after C1 and c1_tests.sql, on a THROWAWAY local PostgreSQL only). Raises on the first failure.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.expect_error(p_sql text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS %', p_label; RETURN; END;
  RAISE EXCEPTION 'FAIL % (statement succeeded but should have been refused)', p_label;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_eq(p_actual bigint, p_expected bigint, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAIL % (got %, wanted %)', p_label, p_actual, p_expected; END IF; RAISE NOTICE 'PASS %', p_label; END $$;

-- member B was removed by c1_tests; recreate two members
INSERT INTO auth.users (id, email) VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, username) VALUES ('bbbbbbbb-0000-4000-8000-000000000002', 'b') ON CONFLICT DO NOTHING;

SET ROLE service_role;
INSERT INTO public.companion_conversations (id, user_id, title) VALUES
  ('a1a1a1a1-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'A chat one'),
  ('b1b1b1b1-0000-4000-8000-000000000002', 'bbbbbbbb-0000-4000-8000-000000000002', 'B chat');
INSERT INTO public.companion_messages (user_id, conversation_id, role, content) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'user', 'in chat one'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a1a1a1a1-0000-4000-8000-000000000001', 'assistant', 'reply in chat one'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b1b1b1b1-0000-4000-8000-000000000002', 'user', 'B message');
INSERT INTO public.companion_profiles (user_id, persona) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', '{"companion_name":"Mira"}'), ('bbbbbbbb-0000-4000-8000-000000000002', '{"companion_name":"Zed"}');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_conversations (user_id, title) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', '') $q$, 'empty chat title refused');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_conversations (user_id, title) VALUES ('cccccccc-0000-4000-8000-000000000003', 'x') $q$, 'chat for unknown member refused');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_messages (user_id, conversation_id, role, content) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'dddddddd-0000-4000-8000-000000000004', 'user', 'x') $q$, 'message in a chat that does not exist refused');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_profiles (user_id, persona) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', '{}') $q$, 'one preferences row per member');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_profiles SET persona = '[1,2]' WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001' $q$, 'preferences must be a JSON object');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_profiles SET persona = jsonb_build_object('x', repeat('a', 5000)) WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001' $q$, 'oversized preferences refused');
RESET ROLE;

SET ROLE authenticated; SET request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_conversations), 1, 'member A sees only their own chat');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_profiles), 1, 'member A sees only their own preferences');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE conversation_id = 'b1b1b1b1-0000-4000-8000-000000000002'), 0, 'member A cannot read messages of B''s chat');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_conversations (user_id, title) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'forged') $q$, 'browser cannot create chats');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_conversations SET title = 'renamed' $q$, 'browser cannot rename chats');
SELECT pg_temp.expect_error($q$ DELETE FROM public.companion_conversations $q$, 'browser cannot delete chats');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_profiles (user_id, persona) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', '{}') $q$, 'browser cannot write preferences');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_profiles SET persona = '{}' $q$, 'browser cannot change preferences');
RESET ROLE; RESET request.jwt.claim.sub;

SET ROLE anon;
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_conversations $q$, 'anonymous visitors cannot read chats');
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_profiles $q$, 'anonymous visitors cannot read preferences');
RESET ROLE;

-- deleting a chat (service role) removes its messages only
SET ROLE service_role;
DELETE FROM public.companion_conversations WHERE id = 'a1a1a1a1-0000-4000-8000-000000000001';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE conversation_id = 'a1a1a1a1-0000-4000-8000-000000000001'), 0, 'deleting a chat deletes its messages');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE conversation_id = 'b1b1b1b1-0000-4000-8000-000000000002'), 1, 'other chats keep their messages');
RESET ROLE;

-- deleting a profile removes that member's chats and preferences
DELETE FROM public.profiles WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_conversations WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'profile deletion cascades to chats');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_profiles WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'profile deletion cascades to preferences');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_profiles WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 1, 'other members keep their preferences');
