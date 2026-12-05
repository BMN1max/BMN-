-- Spotlight 004 (Top Trends + featured) DB tests. Run by run_trends_tests.sh AFTER shim + baseline + harness + seed + 004 UP.
-- Disposable local DB only. Seed: post a0001 (by u2) has 1 like + 1 comment from u3; a0002 (by u3) has 1 comment from u2; a0003 none.
-- Direct fixture writes below (extra likes/views/category edits) run as service_role, like the seed does.
SET request.jwt.claim.role = 'service_role';
\set p1 '00000000-0000-0000-0000-0000000a0001'
\set p2 '00000000-0000-0000-0000-0000000a0002'
\set p3 '00000000-0000-0000-0000-0000000a0003'

-- ---- lockdown
SELECT pgtest.t('L1 anon cannot read bmn_featured directly', $$SELECT * FROM public.bmn_featured$$, 'anon', NULL, '42501');
SELECT pgtest.t('L2 signed-in user cannot read bmn_featured directly', $$SELECT * FROM public.bmn_featured$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('L3 owner cannot write bmn_featured directly (functions only)', $$INSERT INTO public.bmn_featured (item_type,headline,link_url) VALUES ('link','x','https://a.b')$$, 'authenticated', pgtest.u(1), '42501');
SELECT pgtest.t('L4 nobody reads the audit directly', $$SELECT * FROM public.bmn_featured_audit$$, 'authenticated', pgtest.u(1), '42501');
SELECT pgtest.t('L5 signed-in user cannot edit the category map', $$INSERT INTO public.bmn_trend_category_tags VALUES ('sports','hack')$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.q('L6 RLS on for all three new tables', $$(SELECT bool_and(relrowsecurity) FROM pg_class WHERE oid IN ('public.bmn_featured'::regclass,'public.bmn_featured_audit'::regclass,'public.bmn_trend_category_tags'::regclass))$$);
SELECT pgtest.q('L7 anon may run only the two read functions',
  $$has_function_privilege('anon','public.bmn_trending(text,integer,integer)','EXECUTE') AND has_function_privilege('anon','public.bmn_featured_active()','EXECUTE')
    AND NOT has_function_privilege('anon','public.bmn_featured_list()','EXECUTE') AND NOT has_function_privilege('anon','public.bmn_featured_save(jsonb)','EXECUTE')
    AND NOT has_function_privilege('anon','public.bmn_featured_set_status(uuid,text)','EXECUTE') AND NOT has_function_privilege('anon','public.bmn_featured_delete(uuid)','EXECUTE')$$);
SELECT pgtest.q('L8 every SECURITY DEFINER function of 004 pins search_path',
  $$(SELECT bool_and(p.proconfig @> ARRAY['search_path=""']) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND (p.proname LIKE 'bmn_featured%' OR p.proname='bmn_trending') AND p.prosecdef)$$);

-- ---- trends: real counts only
SELECT pgtest.t('T1 anon can read trends', $$SELECT public.bmn_trending('all',168,20)$$, 'anon', NULL);
SELECT pgtest.q('T2 ranks the seeded posts by real engagement (a0001: 1 like + 1 comment first, a0002: 1 comment second)',
  $$(SELECT jsonb_path_query_array(public.bmn_trending('all',168,20)->'posts','$[*].post_id') = '["00000000-0000-0000-0000-0000000a0001","00000000-0000-0000-0000-0000000a0002"]'::jsonb)$$);
SELECT pgtest.q('T3 returned counts equal the rows in the tables',
  $$(SELECT (x->>'likes')::int = 1 AND (x->>'comments')::int = 1 AND (x->>'saves')::int = 0 FROM jsonb_array_elements(public.bmn_trending('all',168,20)->'posts') x WHERE x->>'post_id' = '00000000-0000-0000-0000-0000000a0001')$$);
SELECT pgtest.q('T4 a post with no engagement is not ranked (no invented entries)',
  $$NOT (public.bmn_trending('all',168,20)->'posts') @> '[{"post_id":"00000000-0000-0000-0000-0000000a0003"}]'$$);
INSERT INTO public.likes (user_id, post_id) VALUES ('00000000-0000-0000-0000-000000000004', :'p3');   -- author likes own post
SELECT pgtest.q('T5 a creator liking their own post does not make it trend',
  $$NOT (public.bmn_trending('all',168,20)->'posts') @> '[{"post_id":"00000000-0000-0000-0000-0000000a0003"}]'$$);
INSERT INTO public.likes (user_id, post_id, created_at) VALUES ('00000000-0000-0000-0000-000000000004', :'p2', now() - interval '10 days');
SELECT pgtest.q('T6 engagement older than the window is not counted (7 days)',
  $$(SELECT (x->>'likes')::int = 0 FROM jsonb_array_elements(public.bmn_trending('all',168,20)->'posts') x WHERE x->>'post_id' = '00000000-0000-0000-0000-0000000a0002')$$);
SELECT pgtest.q('T7 ...but is counted in a 30-day window',
  $$(SELECT (x->>'likes')::int = 1 FROM jsonb_array_elements(public.bmn_trending('all',720,20)->'posts') x WHERE x->>'post_id' = '00000000-0000-0000-0000-0000000a0002')$$);
INSERT INTO public.post_views (post_id, user_id) VALUES (:'p2', pgtest.u(2)), (:'p2', pgtest.u(1));
SELECT pgtest.q('T8 views count unique viewers in the window',
  $$(SELECT (x->>'views')::int = 2 FROM jsonb_array_elements(public.bmn_trending('all',168,20)->'posts') x WHERE x->>'post_id' = '00000000-0000-0000-0000-0000000a0002')$$);
UPDATE public.posts SET caption = 'match day #Football #AFCON' WHERE id = :'p1';
UPDATE public.posts SET category = 'Music' WHERE id = :'p2';
SELECT pgtest.q('T9 sports = posts with a mapped sports hashtag (case-insensitive)',
  $$(SELECT jsonb_path_query_array(public.bmn_trending('sports',168,20)->'posts','$[*].post_id') = '["00000000-0000-0000-0000-0000000a0001"]'::jsonb)$$);
SELECT pgtest.q('T10 music = posts whose category column says music',
  $$(SELECT jsonb_path_query_array(public.bmn_trending('music',168,20)->'posts','$[*].post_id') = '["00000000-0000-0000-0000-0000000a0002"]'::jsonb)$$);
SELECT pgtest.q('T11 a category with no matching posts is empty, not padded', $$jsonb_array_length(public.bmn_trending('technology',168,20)->'posts') = 0$$);
SELECT pgtest.q('T12 trending hashtags come from ranked posts with real post counts',
  $$public.bmn_trending('all',168,20)->'tags' @> '[{"tag":"football","posts":1},{"tag":"afcon","posts":1}]'$$);
SELECT pgtest.q('T13 creators category ranks real creators and returns their real totals',
  $$(SELECT (c->>'likes')::int = 1 AND (c->>'comments')::int = 1 FROM jsonb_array_elements(public.bmn_trending('creators',168,20)->'creators') c WHERE c->>'user_id' = '00000000-0000-0000-0000-000000000002')$$);
UPDATE public.posts SET status = 'draft' WHERE id = :'p1';
SELECT pgtest.q('T14 an unpublished post never trends', $$NOT (public.bmn_trending('all',168,20)->'posts') @> '[{"post_id":"00000000-0000-0000-0000-0000000a0001"}]'$$);
UPDATE public.posts SET status = 'published' WHERE id = :'p1';
SELECT pgtest.t('T15 unknown category is rejected cleanly', $$SELECT public.bmn_trending('weird',168,20)$$, 'anon', NULL, '22023');
SELECT pgtest.q('T16 window and limit are clamped (hours 1..720, limit 1..50)',
  $$(public.bmn_trending('all',99999,9999)->>'window_hours')::int = 720 AND jsonb_array_length(public.bmn_trending('all',168,1)->'posts') = 1$$);

-- ---- featured: owner gate
SELECT pgtest.t('O1 anon cannot list featured', $$SELECT public.bmn_featured_list()$$, 'anon', NULL, '42501');
SELECT pgtest.t('O2 normal user cannot list featured', $$SELECT public.bmn_featured_list()$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('O3 normal user cannot feature a post', $$SELECT public.bmn_featured_save('{"item_type":"post","post_id":"00000000-0000-0000-0000-0000000a0001","headline":"x"}')$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('O4 normal user cannot publish', $$SELECT public.bmn_featured_set_status(gen_random_uuid(),'published')$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('O5 normal user cannot delete', $$SELECT public.bmn_featured_delete(gen_random_uuid())$$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.q('O6 nothing is featured until the owner does it', $$(SELECT count(*)=0 FROM public.bmn_featured) AND public.bmn_featured_active()->'items' = '[]'::jsonb$$);

-- ---- featured: create, validate, publish, schedule
CREATE TEMP TABLE ft (k text PRIMARY KEY, id uuid);
GRANT ALL ON ft TO authenticated;
SELECT pgtest.t('C1 owner features a post (as a hero draft)', $$INSERT INTO ft SELECT 'post', public.bmn_featured_save('{"item_type":"post","slot":"hero","post_id":"00000000-0000-0000-0000-0000000a0001","headline":"Match day","blurb":"The best of the weekend"}')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('C2 a new item is a draft and not public', $$(SELECT status='draft' FROM public.bmn_featured WHERE id=(SELECT id FROM ft WHERE k='post')) AND public.bmn_featured_active()->'items' = '[]'::jsonb$$);
SELECT pgtest.t('C3 owner publishes it', $$SELECT public.bmn_featured_set_status((SELECT id FROM ft WHERE k='post'),'published')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('C4 published item is public with its own type and slot', $$public.bmn_featured_active()->'items' @> '[{"item_type":"post","slot":"hero","headline":"Match day"}]'$$, 'anon', NULL);
SELECT pgtest.t('C5 owner features a creator', $$INSERT INTO ft SELECT 'creator', public.bmn_featured_save('{"item_type":"creator","user_id":"00000000-0000-0000-0000-000000000003","headline":"Creator to watch"}')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.t('C6 owner adds an event link with cover art', $$INSERT INTO ft SELECT 'link', public.bmn_featured_save('{"item_type":"link","link_url":"https://bmnng.vercel.app/","cover_url":"https://example.com/a.jpg","headline":"BMN Live","starts_at":"2099-01-01T00:00:00Z"}')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.t('C7 publish the scheduled link', $$SELECT public.bmn_featured_set_status((SELECT id FROM ft WHERE k='link'),'published')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('C8 a scheduled item is hidden before its start date', $$NOT (public.bmn_featured_active()->'items') @> '[{"headline":"BMN Live"}]'$$);
SELECT pgtest.t('V1 empty headline rejected', $$SELECT public.bmn_featured_save('{"item_type":"link","link_url":"https://a.b","headline":"  "}')$$, 'authenticated', pgtest.u(1), '23514');
SELECT pgtest.t('V2 javascript: link rejected', $$SELECT public.bmn_featured_save('{"item_type":"link","link_url":"javascript:alert(1)","headline":"x"}')$$, 'authenticated', pgtest.u(1), '23514');
SELECT pgtest.t('V3 http (non-https) cover rejected', $$SELECT public.bmn_featured_save('{"item_type":"link","link_url":"https://a.b","cover_url":"http://a.b/c.jpg","headline":"x"}')$$, 'authenticated', pgtest.u(1), '23514');
SELECT pgtest.t('V4 unknown item type rejected', $$SELECT public.bmn_featured_save('{"item_type":"hack","headline":"x"}')$$, 'authenticated', pgtest.u(1), '23514');
SELECT pgtest.t('V5 post that does not exist rejected', $$SELECT public.bmn_featured_save('{"item_type":"post","post_id":"00000000-0000-0000-0000-0000000affff","headline":"x"}')$$, 'authenticated', pgtest.u(1), '22023');
SELECT pgtest.t('V6 end before start rejected', $$SELECT public.bmn_featured_save('{"item_type":"link","link_url":"https://a.b","headline":"x","starts_at":"2030-01-02T00:00:00Z","ends_at":"2030-01-01T00:00:00Z"}')$$, 'authenticated', pgtest.u(1), '23514');
SELECT pgtest.t('V7 unknown status rejected', $$SELECT public.bmn_featured_set_status((SELECT id FROM ft WHERE k='post'),'live')$$, 'authenticated', pgtest.u(1), '22023');
UPDATE public.posts SET status = 'draft' WHERE id = :'p1';
SELECT pgtest.q('C9 a featured post that is unpublished later disappears from Spotlight', $$NOT (public.bmn_featured_active()->'items') @> '[{"item_type":"post"}]'$$);
UPDATE public.posts SET status = 'published' WHERE id = :'p1';
SELECT pgtest.t('C10 owner pauses an item', $$SELECT public.bmn_featured_set_status((SELECT id FROM ft WHERE k='post'),'paused')$$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('C11 paused item is not public', $$NOT (public.bmn_featured_active()->'items') @> '[{"item_type":"post"}]'$$);
SELECT pgtest.t('C12 owner deletes the creator item', $$SELECT public.bmn_featured_delete((SELECT id FROM ft WHERE k='creator'))$$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('C13 every owner change is audited (create x3, status x3, delete x1)',
  $$(SELECT count(*) FILTER (WHERE action='create')=3 AND count(*) FILTER (WHERE action='status')=3 AND count(*) FILTER (WHERE action='delete')=1 AND bool_and(actor=pgtest.u(1)) FROM public.bmn_featured_audit)$$);
