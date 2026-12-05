-- Tests for C3_companion_eligibility.sql (THROWAWAY local PostgreSQL only). Raises on the first failure.
\set ON_ERROR_STOP on
CREATE OR REPLACE FUNCTION pg_temp.expect_error(p_sql text, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS %', p_label; RETURN; END;
  RAISE EXCEPTION 'FAIL % (statement succeeded but should have been refused)', p_label;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_eq(p_actual bigint, p_expected bigint, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'FAIL % (got %, wanted %)', p_label, p_actual, p_expected; END IF; RAISE NOTICE 'PASS %', p_label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_true(p boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p IS DISTINCT FROM true THEN RAISE EXCEPTION 'FAIL %', p_label; END IF; RAISE NOTICE 'PASS %', p_label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.expect_false(p boolean, p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p IS DISTINCT FROM false THEN RAISE EXCEPTION 'FAIL %', p_label; END IF; RAISE NOTICE 'PASS %', p_label; END $$;

-- owner (O), an admin who is not the owner (M), an adult (A), a member nobody has verified (U)
INSERT INTO auth.users (id, email) VALUES ('0a0a0a0a-0000-4000-8000-0000000000a1', 'o@t'), ('0b0b0b0b-0000-4000-8000-0000000000b2', 'm@t'), ('0c0c0c0c-0000-4000-8000-0000000000c3', 'a@t'), ('0d0d0d0d-0000-4000-8000-0000000000d4', 'u@t') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id, username) VALUES ('0a0a0a0a-0000-4000-8000-0000000000a1', 'ownerx'), ('0b0b0b0b-0000-4000-8000-0000000000b2', 'adminx'), ('0c0c0c0c-0000-4000-8000-0000000000c3', 'adultx'), ('0d0d0d0d-0000-4000-8000-0000000000d4', 'minorx') ON CONFLICT DO NOTHING;
INSERT INTO public.bmn_admins (user_id, role) VALUES ('0a0a0a0a-0000-4000-8000-0000000000a1', 'owner'), ('0b0b0b0b-0000-4000-8000-0000000000b2', 'admin') ON CONFLICT DO NOTHING;

SET ROLE service_role;
SELECT pg_temp.expect_true(public.companion_is_owner('0a0a0a0a-0000-4000-8000-0000000000a1'), 'the owner is recognised');
SELECT pg_temp.expect_false(public.companion_is_owner('0b0b0b0b-0000-4000-8000-0000000000b2'), 'an admin who is not the owner is NOT the owner');
SELECT pg_temp.expect_false(public.companion_is_owner('0c0c0c0c-0000-4000-8000-0000000000c3'), 'an ordinary member is not the owner');
SELECT pg_temp.expect_false(public.companion_is_owner(NULL), 'no user is not the owner');
SELECT pg_temp.expect_false(public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3'), 'DENY BY DEFAULT: a member with no record is not eligible');
SELECT pg_temp.expect_false(public.companion_is_eligible(NULL), 'no user is not eligible');
-- only the owner may decide
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0b0b0b0b-0000-4000-8000-0000000000b2', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', 'x') $q$, 'an admin (not owner) cannot verify');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0c0c0c0c-0000-4000-8000-0000000000c3', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', 'self') $q$, 'a member cannot verify themselves');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility(NULL, '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', 'x') $q$, 'no actor cannot verify');
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_list_eligibility('0c0c0c0c-0000-4000-8000-0000000000c3') $q$, 'a member cannot list decisions');
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_find_member('0c0c0c0c-0000-4000-8000-0000000000c3', 'adultx') $q$, 'a member cannot look up members');
SELECT pg_temp.expect_false(public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3'), 'failed attempts changed nothing');
-- validation
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'approve', 'x') $q$, 'unknown action refused');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', '   ') $q$, 'a reference is required');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', repeat('x', 121)) $q$, 'reference longer than 120 refused');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', 'eeeeeeee-0000-4000-8000-0000000000e5', 'verify', 'x') $q$, 'unknown member refused');
-- the owner verifies, then revokes
SELECT pg_temp.expect_true(public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', 'owner reviewed ref 14') = 'verified', 'owner can verify');
SELECT pg_temp.expect_true(public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3'), 'a verified member is eligible');
SELECT pg_temp.expect_false(public.companion_is_eligible('0d0d0d0d-0000-4000-8000-0000000000d4'), 'another member stays ineligible');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_list_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1')), 1, 'owner can list decisions');
SELECT pg_temp.expect_true((SELECT id FROM public.companion_find_member('0a0a0a0a-0000-4000-8000-0000000000a1', ' AdultX ')) = '0c0c0c0c-0000-4000-8000-0000000000c3', 'owner can look a member up by username (case-insensitive)');
SELECT pg_temp.expect_true(public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'revoke', 'withdrawn') = 'revoked', 'owner can revoke');
SELECT pg_temp.expect_false(public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3'), 'REVOCATION: a revoked member is immediately not eligible');
SELECT pg_temp.expect_true(public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0c0c0c0c-0000-4000-8000-0000000000c3', 'verify', 'owner reviewed again') = 'verified', 'a revoked member can be verified again');
SELECT pg_temp.expect_true(public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3'), 'and is eligible again');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_eligibility_log WHERE user_id = '0c0c0c0c-0000-4000-8000-0000000000c3'), 3, 'every decision is logged (verify, revoke, verify)');
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_eligibility_log WHERE actor <> '0a0a0a0a-0000-4000-8000-0000000000a1'), 0, 'only the owner appears as actor');
RESET ROLE;

-- the browser (signed-in member or visitor) can neither read nor write anything here
SET ROLE authenticated; SET request.jwt.claim.sub = '0c0c0c0c-0000-4000-8000-0000000000c3';
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_eligibility $q$, 'a member cannot read eligibility rows');
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_eligibility_log $q$, 'a member cannot read the decision log');
SELECT pg_temp.expect_error($q$ INSERT INTO public.companion_eligibility (user_id, status, verified_at, verifier_ref) VALUES ('0d0d0d0d-0000-4000-8000-0000000000d4', 'verified', now(), 'forged') $q$, 'a member cannot grant eligibility to anyone');
SELECT pg_temp.expect_error($q$ UPDATE public.companion_eligibility SET status = 'verified' $q$, 'a member cannot change eligibility');
SELECT pg_temp.expect_error($q$ SELECT public.companion_is_eligible('0c0c0c0c-0000-4000-8000-0000000000c3') $q$, 'a member cannot call the eligibility function');
SELECT pg_temp.expect_error($q$ SELECT public.companion_set_eligibility('0a0a0a0a-0000-4000-8000-0000000000a1', '0d0d0d0d-0000-4000-8000-0000000000d4', 'verify', 'x') $q$, 'a member cannot call the decision function, even naming the owner as actor');
RESET ROLE; RESET request.jwt.claim.sub;
SET ROLE anon;
SELECT pg_temp.expect_error($q$ SELECT * FROM public.companion_eligibility $q$, 'a visitor cannot read eligibility rows');
RESET ROLE;
SELECT pg_temp.expect_false((SELECT public.companion_is_eligible('0d0d0d0d-0000-4000-8000-0000000000d4')), 'the member nobody verified is still not eligible after all of the above');

-- deleting a profile removes the eligibility row
DELETE FROM public.profiles WHERE id = '0c0c0c0c-0000-4000-8000-0000000000c3';
SELECT pg_temp.expect_eq((SELECT count(*) FROM public.companion_eligibility), 0, 'deleting a profile deletes its eligibility row');
