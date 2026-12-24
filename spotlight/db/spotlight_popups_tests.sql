-- Tests for 007_bmn_spotlight_popups. Run after the migration on a database that has public.is_bmn_owner(), auth.uid(), bmn_spotlight_audit.
-- Every assertion raises on failure; the final line prints ALL POPUP TESTS PASSED. Test data is created inside one transaction and rolled back.
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(u text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('request.jwt.claim.sub', COALESCE(u,''), true); END $$;
CREATE OR REPLACE FUNCTION pg_temp.ok(c boolean, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN IF NOT c THEN RAISE EXCEPTION 'FAIL: %', m; END IF; RAISE NOTICE 'pass: %', m; END $$;
CREATE OR REPLACE FUNCTION pg_temp.fails(sql text, m text) RETURNS void LANGUAGE plpgsql AS $$ BEGIN BEGIN EXECUTE sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'pass: % (%)', m, left(SQLERRM, 60); RETURN; END; RAISE EXCEPTION 'FAIL: % should have been refused', m; END $$;

SET LOCAL ROLE authenticated;
-- direct table access is closed
SELECT pg_temp.fails($$select * from public.bmn_popups$$, 'members cannot read the tables directly');
SELECT pg_temp.fails($$insert into public.bmn_popup_views(popup_id,user_id) values (gen_random_uuid(), gen_random_uuid())$$, 'members cannot write the views table directly');
-- owner functions refuse everyone but the owner
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT pg_temp.fails($$select public.bmn_popup_owner_list()$$, 'a normal member cannot list campaigns');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y"}')$$, 'a normal member cannot create a campaign');
SELECT pg_temp.as_user('');
SELECT pg_temp.fails($$select public.bmn_popup_owner_list()$$, 'a logged-out caller cannot list campaigns');

-- owner creates two campaigns
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000aa');
CREATE TEMP TABLE t_ids(k text, id uuid); GRANT ALL ON t_ids TO authenticated;
INSERT INTO t_ids SELECT 'low',  (public.bmn_popup_owner_save(null, '{"title":"Low","message":"low message","max_shows":1,"priority":1,"status":"published"}')->>'id')::uuid;
INSERT INTO t_ids SELECT 'high', (public.bmn_popup_owner_save(null, '{"title":"High","message":"high message","max_shows":2,"priority":9,"status":"published","effect":"confetti","cta_label":"Open","cta_url":"/shop","bg_from":"#112233","bg_to":"#445566","text_color":"#ffffff"}')->>'id')::uuid;
RESET ROLE; SELECT pg_temp.ok((SELECT count(*) FROM public.bmn_spotlight_audit WHERE action='popup_created') = 2, 'creation is written to the owner audit'); SET LOCAL ROLE authenticated; 
-- validation
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","image_url":"http://insecure.example/a.png"}')$$, 'http image rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","cta_label":"Go","cta_url":"javascript:alert(1)"}')$$, 'javascript: destination rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","cta_label":"Go","cta_url":"//evil.example"}')$$, 'protocol-relative destination rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","cta_label":"Go"}')$$, 'button label without destination rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","bg_from":"red"}')$$, 'colour must be #rrggbb');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","effect":"fireworks"}')$$, 'unknown effect rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","max_shows":0}')$$, 'limit below 1 rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"","message":"y"}')$$, 'empty title rejected');
SELECT pg_temp.fails($$select public.bmn_popup_owner_save(null, '{"title":"x","message":"y","starts_at":"2030-02-01","ends_at":"2030-01-01"}')$$, 'end before start rejected');
RESET ROLE; SELECT pg_temp.ok((SELECT count(*) FROM public.bmn_popups) = 2, 'rejected saves left nothing behind'); SET LOCAL ROLE authenticated; 

-- audience rules
SELECT pg_temp.as_user('');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup') = 'null'::jsonb, 'logged-out visitor gets nothing');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000003');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup') = 'null'::jsonb, 'brand-new registration gets nothing');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok((public.bmn_popup_claim(false)->'popup') = 'null'::jsonb, 'ordinary browser tab (not installed) gets nothing');
RESET ROLE; SELECT pg_temp.ok((SELECT count(*) FROM public.bmn_popup_views) = 0, 'no impression was counted for any refused audience'); SET LOCAL ROLE authenticated; 
-- member A, installed app: highest priority first, counted once
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup'->>'title') = 'High', 'installed member gets the highest-priority campaign');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup') = 'null'::jsonb, 'an immediate reload shows nothing (30 minute cooldown)');
RESET ROLE;
SELECT pg_temp.ok((SELECT shows FROM public.bmn_popup_views WHERE user_id='00000000-0000-0000-0000-000000000001' AND popup_id=(SELECT id FROM t_ids WHERE k='high')) = 1, 'exactly one impression recorded server-side');
-- pretend 31 minutes passed
UPDATE public.bmn_popup_views SET last_at = now() - interval '31 minutes';
SET LOCAL ROLE authenticated; SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup'->>'title') = 'High', 'second allowed showing (limit 2) happens');
RESET ROLE; UPDATE public.bmn_popup_views SET last_at = now() - interval '31 minutes'; SET LOCAL ROLE authenticated; SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup'->>'title') = 'Low', 'High reached its limit of 2, the next campaign (Low) is used');
RESET ROLE; UPDATE public.bmn_popup_views SET last_at = now() - interval '31 minutes'; SET LOCAL ROLE authenticated; SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000001');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup') = 'null'::jsonb, 'every limit reached: nothing more is shown');
-- member B is independent of member A
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000002');
SELECT pg_temp.ok((public.bmn_popup_claim(true)->'popup'->>'title') = 'High', 'another member still gets the campaign');
-- dismissal / cta tracking
SELECT pg_temp.ok(public.bmn_popup_dismiss((SELECT id FROM t_ids WHERE k='high')), 'dismissal recorded');
SELECT pg_temp.ok(public.bmn_popup_cta((SELECT id FROM t_ids WHERE k='high')), 'button click recorded');
SELECT pg_temp.as_user('00000000-0000-0000-0000-000000000003');
SELECT pg_temp.ok(NOT public.bmn_popup_dismiss((SELECT id FROM t_ids WHERE k='high')), 'someone who never saw it cannot inflate dismissals');
-- pause / schedule / expiry
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000aa');
SELECT pg_temp.ok((public.bmn_popup_owner_set_status((SELECT id FROM t_ids WHERE k='high'), 'paused')->>'state') = 'paused', 'pause works');
SELECT pg_temp.ok((public.bmn_popup_owner_save((SELECT id FROM t_ids WHERE k='high'), '{"status":"published","starts_at":"2999-01-01T00:00:00Z"}')->>'state') = 'scheduled', 'future start = scheduled');
SELECT pg_temp.ok((public.bmn_popup_owner_save((SELECT id FROM t_ids WHERE k='high'), '{"starts_at":"2001-01-01T00:00:00Z","ends_at":"2001-01-02T00:00:00Z"}')->>'state') = 'expired', 'past end = expired');
-- analytics (owner sees real counts)
SELECT pg_temp.ok((SELECT (e->>'impressions')::int FROM jsonb_array_elements(public.bmn_popup_owner_list()) e WHERE e->>'title'='High') = 3, 'owner sees 3 real impressions for High (A twice, B once)');
SELECT pg_temp.ok((SELECT (e->>'unique_members')::int FROM jsonb_array_elements(public.bmn_popup_owner_list()) e WHERE e->>'title'='High') = 2, 'owner sees 2 unique members');
SELECT pg_temp.ok((SELECT (e->>'dismissals')::int FROM jsonb_array_elements(public.bmn_popup_owner_list()) e WHERE e->>'title'='High') = 1, 'owner sees 1 dismissal');
SELECT pg_temp.ok((SELECT (e->>'cta_clicks')::int FROM jsonb_array_elements(public.bmn_popup_owner_list()) e WHERE e->>'title'='High') = 1, 'owner sees 1 button click');
-- delete
SELECT pg_temp.ok(public.bmn_popup_owner_delete((SELECT id FROM t_ids WHERE k='high')), 'owner can delete');
RESET ROLE;
SELECT pg_temp.ok((SELECT count(*) FROM public.bmn_popup_views WHERE popup_id NOT IN (SELECT id FROM public.bmn_popups)) = 0, 'member records go with the deleted campaign');
SELECT pg_temp.ok(NOT has_function_privilege('anon', 'public.bmn_popup_claim(boolean)', 'execute'), 'anon cannot call claim');
SELECT pg_temp.ok(has_function_privilege('authenticated', 'public.bmn_popup_claim(boolean)', 'execute'), 'authenticated can call claim');
SELECT 'ALL POPUP TESTS PASSED' AS result;
ROLLBACK;
