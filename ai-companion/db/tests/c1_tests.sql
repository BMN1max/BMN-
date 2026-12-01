-- Tests for C1_companion_engine.sql. Run on a THROWAWAY local PostgreSQL only (see run_c1_tests.sh). Raises an exception on the first failure.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.expect_error(p_sql text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS %', p_label; RETURN; END;
  RAISE EXCEPTION 'FAIL % (statement succeeded but should have been refused)', p_label;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_eq(p_actual bigint, p_expected bigint, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAIL % (got %, wanted %)', p_label, p_actual, p_expected; END IF; RAISE NOTICE 'PASS %', p_label; END $$;

-- two members
INSERT INTO auth.users (id, email) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'a@test'), ('bbbbbbbb-0000-4000-8000-000000000002', 'b@test');
INSERT INTO public.profiles (id, username) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'a'), ('bbbbbbbb-0000-4000-8000-000000000002', 'b');

-- the server (service role) writes
SET ROLE service_role;
INSERT INTO public.companion_messages (user_id, role, content) VALUES
  ('aaaaaaaa-0000-4000-8000-000000000001', 'user', 'hello from A'),
  ('aaaaaaaa-0000-4000-8000-000000000001', 'assistant', 'hi A'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'user', 'hello from B');
SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-01', 100, 40);
SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-01', 10, 5);
SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-02', 1, 1);
SELECT public.companion_usage_add('bbbbbbbb-0000-4000-8000-000000000002', DATE '2026-12-01', 7, 3);
SELECT pg_temp.expect_eq((SELECT input_tokens + output_tokens FROM public.companion_usage WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND day = '2026-12-01'), 155, 'usage_add accumulates tokens atomically');
SELECT pg_temp.expect_eq((SELECT requests FROM public.companion_usage WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001' AND day = '2026-12-01'), 2, 'usage_add counts requests');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_usage WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 2, 'usage is one row per member per day');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_messages (user_id, role, content) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'system', 'x') $q$, 'role must be user or assistant');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_messages (user_id, role, content) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'user', '') $q$, 'empty content refused');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_messages (user_id, role, content) VALUES ('cccccccc-0000-4000-8000-000000000003', 'user', 'x') $q$, 'unknown member refused (foreign key)');
SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-03', -5, -5);
SELECT pg_temp.expect_eq((SELECT input_tokens + output_tokens FROM public.companion_usage WHERE day = '2026-12-03'), 0, 'negative token counts are floored at zero');
RESET ROLE;

-- member A (signed in) can read only A's rows
SET ROLE authenticated; SET request.jwt.claim.sub = 'aaaaaaaa-0000-4000-8000-000000000001';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages), 2, 'member A sees only their own 2 messages');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'member A cannot see member B messages');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_usage WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'member A cannot see member B usage');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_messages (user_id, role, content) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', 'user', 'forged') $q$, 'browser cannot insert messages');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_messages SET content = 'edited' $q$, 'browser cannot update messages');
SELECT pg_temp.expect_error($q$ DELETE FROM public.companion_messages $q$, 'browser cannot delete messages');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_usage (user_id, day) VALUES ('aaaaaaaa-0000-4000-8000-000000000001', DATE '2030-01-01') $q$, 'browser cannot write usage');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_usage SET requests = 0 $q$, 'browser cannot reset its own usage');
SELECT pg_temp.expect_error($q$ SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-01', 0, 0) $q$, 'browser cannot call usage_add');
RESET ROLE; RESET request.jwt.claim.sub;

-- member B
SET ROLE authenticated; SET request.jwt.claim.sub = 'bbbbbbbb-0000-4000-8000-000000000002';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages), 1, 'member B sees only their own message');
RESET ROLE; RESET request.jwt.claim.sub;

-- signed-out visitors and an unsigned-in authenticated session see nothing and write nothing
SET ROLE anon;
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_messages $q$, 'anonymous visitors cannot read messages');
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_usage $q$, 'anonymous visitors cannot read usage');
SELECT pg_temp.expect_error($q$ SELECT public.companion_usage_add('aaaaaaaa-0000-4000-8000-000000000001', DATE '2026-12-01', 0, 0) $q$, 'anonymous visitors cannot call usage_add');
RESET ROLE;
SET ROLE authenticated; RESET request.jwt.claim.sub;
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages), 0, 'authenticated session without an identity sees nothing');
RESET ROLE;

-- deleting a profile removes that member's companion data (and only theirs)
DELETE FROM public.profiles WHERE id = 'bbbbbbbb-0000-4000-8000-000000000002';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'profile deletion cascades to messages');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_usage WHERE user_id = 'bbbbbbbb-0000-4000-8000-000000000002'), 0, 'profile deletion cascades to usage');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_messages WHERE user_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 2, 'other members are unaffected by that deletion');
