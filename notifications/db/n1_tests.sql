-- N1 tests (session runs with the service role so the baseline's account-status triggers let seed data through; checks switch role explicitly). Each pgtest.q / pgtest.t records one PASS/FAIL row. Synthetic data in a disposable database.
SET request.jwt.claim.role = 'service_role';
INSERT INTO auth.users (id,email) VALUES (pgtest.u(5),'u5@test.invalid'),(pgtest.u(6),'u6@test.invalid');
INSERT INTO public.profiles (id,username,display_name) VALUES (pgtest.u(5),'user5_t','User Five'),(pgtest.u(6),'user6_t','User Six');

GRANT USAGE ON SCHEMA pgtest TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pgtest TO anon, authenticated, service_role;
-- u1 = owner/admin, u2 = post owner (post a0001), u3, u4 actors
CREATE OR REPLACE FUNCTION pgtest.n(p_user uuid, p_type text DEFAULT NULL) RETURNS integer LANGUAGE sql AS $$
  SELECT count(*)::int FROM public.notifications WHERE user_id = p_user AND (p_type IS NULL OR type = p_type) AND message IS DISTINCT FROM 'pre-existing' $$;
GRANT EXECUTE ON FUNCTION pgtest.n(uuid,text) TO anon, authenticated, service_role;
SELECT pgtest.q('A0 pre-existing notifications survived N1', $$ (SELECT count(*) FROM public.notifications WHERE message = 'pre-existing') = 2 $$);

-- ---- likes
INSERT INTO public.likes (user_id, post_id) VALUES (pgtest.u(4), '00000000-0000-0000-0000-0000000a0001');
SELECT pgtest.q('B1 a like creates one notification for the post owner', $$ pgtest.n(pgtest.u(2),'like') = 1 $$);
SELECT pgtest.q('B2 it names the actor and the post', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='like' AND actor_id=pgtest.u(4) AND post_id='00000000-0000-0000-0000-0000000a0001' AND push_status='none') $$);
DELETE FROM public.likes WHERE user_id = pgtest.u(4) AND post_id = '00000000-0000-0000-0000-0000000a0001';
INSERT INTO public.likes (user_id, post_id) VALUES (pgtest.u(4), '00000000-0000-0000-0000-0000000a0001');
SELECT pgtest.q('B3 unlike then like again does not duplicate', $$ pgtest.n(pgtest.u(2),'like') = 1 $$);
INSERT INTO public.likes (user_id, post_id) VALUES (pgtest.u(2), '00000000-0000-0000-0000-0000000a0001');
SELECT pgtest.q('B4 liking your own post notifies nobody', $$ pgtest.n(pgtest.u(2),'like') = 1 $$);

-- ---- comments, mentions
INSERT INTO public.comments (id,user_id,post_id,body,content) VALUES ('00000000-0000-0000-0000-00000000c001', pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', 'great edit', 'great edit');
SELECT pgtest.q('C1 a comment notifies the post owner with the comment id', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='comment' AND comment_id='00000000-0000-0000-0000-00000000c001') $$);
INSERT INTO public.comments (user_id,post_id,body,content) VALUES (pgtest.u(2), '00000000-0000-0000-0000-0000000a0001', 'thanks', 'thanks');
SELECT pgtest.q('C2 the owner commenting on their own post notifies nobody', $$ pgtest.n(pgtest.u(2),'comment') = 1 $$);
INSERT INTO public.comments (id,user_id,post_id,body,content) VALUES ('00000000-0000-0000-0000-00000000c002', pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', 'hey @user3_t look', 'hey @user3_t look');
SELECT pgtest.q('C3 an @mention notifies the mentioned person', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(4) AND type='mention' AND comment_id='00000000-0000-0000-0000-00000000c002') $$);
SELECT pgtest.q('C4 the post owner still gets the comment notification', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='comment' AND comment_id='00000000-0000-0000-0000-00000000c002') $$);
INSERT INTO public.comments (id,user_id,post_id,body,content) VALUES ('00000000-0000-0000-0000-00000000c003', pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', '@OWNER_T and @user1_t both', '@OWNER_T and @user1_t both');
SELECT pgtest.q('C5 mention matching is case-insensitive', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(1) AND type='mention' AND comment_id='00000000-0000-0000-0000-00000000c003') $$);
SELECT pgtest.q('C6 an owner who is mentioned gets only the mention, not a second comment notice', $$ pgtest.n(pgtest.u(2),'mention') = 1 AND NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='comment' AND comment_id='00000000-0000-0000-0000-00000000c003') $$);
INSERT INTO public.comments (user_id,post_id,body,content) VALUES (pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', 'me@example.com @@ @x', 'me@example.com @@ @x');
SELECT pgtest.q('C7 e-mail addresses and unknown names do not create mentions', $$ pgtest.n(pgtest.u(4),'mention') = 1 $$);
INSERT INTO public.user_settings (user_id, allow_mentions) VALUES (pgtest.u(5),'none'), (pgtest.u(6),'friends');
INSERT INTO public.comments (id,user_id,post_id,body,content) VALUES ('00000000-0000-0000-0000-00000000c004', pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', '@user5_t @user6_t', '@user5_t @user6_t');
SELECT pgtest.q('C8 allow_mentions = none blocks the mention', $$ pgtest.n(pgtest.u(5),'mention') = 0 $$);
SELECT pgtest.q('C9 allow_mentions = friends needs a mutual follow', $$ pgtest.n(pgtest.u(6),'mention') = 0 $$);
INSERT INTO public.follows (follower_id,following_id) VALUES (pgtest.u(6),pgtest.u(3)),(pgtest.u(3),pgtest.u(6));
INSERT INTO public.comments (id,user_id,post_id,body,content) VALUES ('00000000-0000-0000-0000-00000000c005', pgtest.u(3), '00000000-0000-0000-0000-0000000a0001', 'again @user6_t', 'again @user6_t');
SELECT pgtest.q('C10 a mutual follow allows it', $$ pgtest.n(pgtest.u(6),'mention') = 1 $$);
INSERT INTO public.posts (id,user_id,title,caption,status) VALUES ('00000000-0000-0000-0000-0000000a0009', pgtest.u(3), 'p', 'new edit with @user3_t', 'published'),
  ('00000000-0000-0000-0000-0000000a000a', pgtest.u(3), 'p', 'draft with @user1_t', 'draft');
SELECT pgtest.q('C11 a mention in a published post caption notifies; a draft does not', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(4) AND type='mention' AND post_id='00000000-0000-0000-0000-0000000a0009') AND NOT EXISTS (SELECT 1 FROM public.notifications WHERE post_id='00000000-0000-0000-0000-0000000a000a') $$);

-- ---- follows, reposts, messages
INSERT INTO public.follows (follower_id,following_id) VALUES (pgtest.u(4),pgtest.u(2));
SELECT pgtest.q('D1 a follow notifies the followed person', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='follow' AND actor_id=pgtest.u(4)) $$);
DELETE FROM public.follows WHERE follower_id=pgtest.u(4) AND following_id=pgtest.u(2);
INSERT INTO public.follows (follower_id,following_id) VALUES (pgtest.u(4),pgtest.u(2));
SELECT pgtest.q('D2 unfollow + follow again does not notify twice', $$ (SELECT count(*) FROM public.notifications WHERE user_id=pgtest.u(2) AND type='follow' AND actor_id=pgtest.u(4)) = 1 $$);
INSERT INTO public.post_reposts (user_id,post_id) VALUES (pgtest.u(3),'00000000-0000-0000-0000-0000000a0001');
SELECT pgtest.q('D3 a repost notifies the post owner', $$ pgtest.n(pgtest.u(2),'repost') = 1 $$);
INSERT INTO public.messages (sender_id,recipient_id,content) VALUES (pgtest.u(3),pgtest.u(2),'secret plan one');
INSERT INTO public.messages (sender_id,recipient_id,content) VALUES (pgtest.u(3),pgtest.u(2),'secret plan two');
SELECT pgtest.q('D4 a burst of messages from one person is one unread notification', $$ (SELECT count(*) FROM public.notifications WHERE user_id=pgtest.u(2) AND type='message' AND actor_id=pgtest.u(3) AND read=false) = 1 $$);
SELECT pgtest.q('D5 message text is never copied into a notification', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE message ILIKE '%secret%' OR data::text ILIKE '%secret%') $$);
UPDATE public.notifications SET read = true WHERE user_id=pgtest.u(2) AND type='message';
INSERT INTO public.messages (sender_id,recipient_id,content) VALUES (pgtest.u(3),pgtest.u(2),'secret plan three');
SELECT pgtest.q('D6 after it was read, the next message notifies again', $$ (SELECT count(*) FROM public.notifications WHERE user_id=pgtest.u(2) AND type='message') = 2 $$);

-- ---- preferences and blocks
INSERT INTO public.user_settings (user_id, notif_prefs) VALUES (pgtest.u(3), '{"likes": false}'::jsonb);
INSERT INTO public.posts (id,user_id,title,status) VALUES ('00000000-0000-0000-0000-0000000a0010', pgtest.u(3), 'mine', 'published');
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(4),'00000000-0000-0000-0000-0000000a0010');
INSERT INTO public.comments (user_id,post_id,body,content) VALUES (pgtest.u(4),'00000000-0000-0000-0000-0000000a0010','hi','hi');
SELECT pgtest.q('E1 likes = false suppresses like notifications only', $$ pgtest.n(pgtest.u(3),'like') = 0 AND pgtest.n(pgtest.u(3),'comment') = 1 $$);
INSERT INTO public.user_blocks (user_id,target_id,kind) VALUES (pgtest.u(2),pgtest.u(5),'block');
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(5),'00000000-0000-0000-0000-0000000a0001');
SELECT pgtest.q('E2 a person you blocked cannot notify you', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND actor_id=pgtest.u(5)) $$);
INSERT INTO public.user_blocks (user_id,target_id,kind) VALUES (pgtest.u(6),pgtest.u(2),'block');
INSERT INTO public.posts (id,user_id,title,status) VALUES ('00000000-0000-0000-0000-0000000a0011', pgtest.u(6), 'six', 'published');
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(2),'00000000-0000-0000-0000-0000000a0011');
SELECT pgtest.q('E3 a block works in both directions', $$ pgtest.n(pgtest.u(6),'like') = 0 $$);
INSERT INTO public.user_blocks (user_id,target_id,kind) VALUES (pgtest.u(2),pgtest.u(4),'mute');
INSERT INTO public.comments (user_id,post_id,body,content) VALUES (pgtest.u(4),'00000000-0000-0000-0000-0000000a0001','muted comment','muted comment');
SELECT pgtest.q('E4 a muted person does not notify you', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND type='comment' AND actor_id=pgtest.u(4) AND created_at > now() - interval '1 minute' AND comment_id IN (SELECT id FROM public.comments WHERE body='muted comment')) $$);

-- ---- privileges and RLS
SELECT pgtest.q('F1 a person sees only their own notifications', $$ (SELECT count(*) FROM public.notifications WHERE user_id <> pgtest.u(2)) = 0 AND (SELECT count(*) FROM public.notifications) > 0 $$, 'authenticated', pgtest.u(2));
SELECT pgtest.t('F2 the browser cannot insert a notification (forgery)', $$ INSERT INTO public.notifications (user_id, actor_id, type) VALUES (pgtest.u(3), pgtest.u(2), 'like') $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F3 the browser cannot delete notifications', $$ DELETE FROM public.notifications WHERE user_id = pgtest.u(2) $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F4 the browser cannot rewrite a notification (type)', $$ UPDATE public.notifications SET type = 'system' WHERE user_id = pgtest.u(2) $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F5 the browser cannot move a notification to someone else', $$ UPDATE public.notifications SET user_id = pgtest.u(3) WHERE user_id = pgtest.u(2) $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F6 the browser cannot touch push state', $$ UPDATE public.notifications SET push_status = 'sent' WHERE user_id = pgtest.u(2) $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F7 anon cannot read notifications', $$ SELECT * FROM public.notifications $$, 'anon', NULL, '42501');
SELECT pgtest.t('F8 marking your own as read works', $$ UPDATE public.notifications SET read = true WHERE user_id = pgtest.u(2) AND read = false $$, 'authenticated', pgtest.u(2));
SELECT pgtest.t('F9 updating someone else''s notification changes no row', $$ DO $d$ DECLARE n int; BEGIN UPDATE public.notifications SET read = true WHERE user_id = pgtest.u(3); GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN RAISE EXCEPTION 'leak: % rows', n; END IF; END $d$ $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('F10 read_at is stamped by the database', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = pgtest.u(2) AND read AND read_at IS NULL AND message IS DISTINCT FROM 'pre-existing') $$);
SELECT pgtest.t('F11 push_subscriptions is invisible to the browser', $$ SELECT * FROM public.push_subscriptions $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F12 the browser cannot call the emitter directly', $$ SELECT public.bmn_emit_notification(pgtest.u(3), pgtest.u(2), 'like', NULL, NULL, 'x', 'k', NULL) $$, 'authenticated', pgtest.u(2), '42501');
SELECT pgtest.t('F13 the browser cannot call the push queue', $$ SELECT * FROM public.bmn_push_claim(5) $$, 'authenticated', pgtest.u(2), '42501');
UPDATE public.notifications SET read = false WHERE user_id = pgtest.u(2) AND type = 'follow';
SELECT pgtest.q('G1 unread count is per person', $$ public.bmn_unread_notification_count() = (SELECT count(*) FROM public.notifications WHERE user_id = pgtest.u(2) AND read = false) AND public.bmn_unread_notification_count() >= 1 $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('G2 mark all read marks them', $$ public.bmn_mark_notifications_read() >= 1 $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('G2b ... and the unread count is then 0', $$ public.bmn_unread_notification_count() = 0 $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('G3 mark one read by id never touches someone else''s', $$ public.bmn_mark_notifications_read(ARRAY(SELECT id FROM public.notifications WHERE user_id = pgtest.u(3))) = 0 $$, 'authenticated', pgtest.u(2));

UPDATE public.notifications SET read = false WHERE user_id = pgtest.u(2) AND type = 'repost';
SELECT pgtest.t('G4 the older Inbox hub marks read by setting only read_at', $$ UPDATE public.notifications SET read_at = now() WHERE user_id = pgtest.u(2) AND type = 'repost' $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('G4b ... which also sets read = true', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = pgtest.u(2) AND type = 'repost' AND (read = false OR read_at IS NULL)) $$);
SELECT pgtest.t('G5 marking unread clears read_at', $$ UPDATE public.notifications SET read = false WHERE user_id = pgtest.u(2) AND type = 'repost' $$, 'authenticated', pgtest.u(2));
SELECT pgtest.q('G5b ... consistently', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id = pgtest.u(2) AND type = 'repost' AND (read = true OR read_at IS NOT NULL)) $$);

-- ---- system notifications
SELECT pgtest.t('H1 an ordinary user cannot send a system notification', $$ SELECT public.bmn_send_system_notification('Hi','Body') $$, 'authenticated', pgtest.u(3), '42501');
SELECT pgtest.t('H2 a moderator cannot either (admin or owner only)', $$ SELECT public.bmn_send_system_notification('Hi','Body') $$, 'authenticated', pgtest.u(6), '42501');
INSERT INTO public.bmn_admins (user_id, role) VALUES (pgtest.u(6), 'moderator');
SELECT pgtest.t('H2b a moderator still cannot', $$ SELECT public.bmn_send_system_notification('Hi','Body') $$, 'authenticated', pgtest.u(6), '42501');
SELECT pgtest.q('H3 an owner can broadcast to everyone once', $$ public.bmn_send_system_notification('Welcome','BMN has notifications now.','/#notifications',NULL,'launch-1') = (SELECT count(*) FROM public.profiles) $$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('H4 repeating the same key sends nothing new', $$ public.bmn_send_system_notification('Welcome','BMN has notifications now.','/#notifications',NULL,'launch-1') = 0 $$, 'authenticated', pgtest.u(1));
SELECT pgtest.q('H5 the notice carries title, url and level, and no actor', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(3) AND type='system' AND actor_id IS NULL AND data->>'title'='Welcome' AND data->>'url'='/#notifications' AND data->>'level'='info') $$);
SELECT pgtest.t('H6 a protocol-relative link is rejected', $$ SELECT public.bmn_send_system_notification('x','y','//evil.example/a') $$, 'authenticated', pgtest.u(1), '22023');
SELECT pgtest.t('H7 an absolute link is rejected', $$ SELECT public.bmn_send_system_notification('x','y','https://evil.example/a') $$, 'authenticated', pgtest.u(1), '22023');
SELECT pgtest.t('H8 a javascript: link is rejected', $$ SELECT public.bmn_send_system_notification('x','y','javascript:alert(1)') $$, 'authenticated', pgtest.u(1), '22023');
SELECT pgtest.t('H9 an over-long title is rejected', $$ SELECT public.bmn_send_system_notification(repeat('a',81),'y') $$, 'authenticated', pgtest.u(1), '22023');
SELECT pgtest.q('H10 targeting named people reaches only them', $$ public.bmn_send_system_notification('Just you','Hello','/',ARRAY[pgtest.u(4)],'one-person') = 1 $$, 'service_role');
INSERT INTO public.user_settings (user_id) VALUES (pgtest.u(4)) ON CONFLICT DO NOTHING;
UPDATE public.user_settings SET notif_prefs = '{"system": false}' WHERE user_id = pgtest.u(4);
SELECT pgtest.q('H11 system = false skips a normal notice', $$ public.bmn_send_system_notification('Tips','Try this','/',ARRAY[pgtest.u(4)],'tips-1') = 0 $$, 'service_role');
SELECT pgtest.q('H12 an important notice is still delivered', $$ public.bmn_send_system_notification('Security','Please review your account','/',ARRAY[pgtest.u(4)],'sec-1','important') = 1 $$, 'service_role');

-- ---- push queue
INSERT INTO public.push_subscriptions (user_id, endpoint, p256dh, auth) VALUES (pgtest.u(2), 'https://fcm.googleapis.com/fcm/send/test-endpoint-u2', 'k', 'a');
INSERT INTO public.posts (id,user_id,title,status) SELECT ('00000000-0000-0000-0000-0000000a00'||n)::uuid, pgtest.u(2), 'push post', 'published' FROM unnest(ARRAY['20','21','22','23']) n;
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(3),'00000000-0000-0000-0000-0000000a0020'), (pgtest.u(1),'00000000-0000-0000-0000-0000000a0020');
SELECT pgtest.q('I1 a person with a push subscription gets notifications queued', $$ (SELECT count(*) FROM public.notifications WHERE user_id=pgtest.u(2) AND push_status='pending') = 2 $$);
SELECT pgtest.q('I2 a person without one gets nothing queued', $$ NOT EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(3) AND push_status='pending') $$);
SELECT pgtest.q('I3 claim returns the pending ones (attempt 1)', $$ (SELECT count(*) FROM public.bmn_push_claim(10) WHERE push_attempts = 1) = 2 $$, 'service_role');
SELECT pgtest.q('I3b ... and marks them sending', $$ (SELECT count(*) FROM public.notifications WHERE push_status='sending') = 2 $$);
SELECT pgtest.q('I4 a second claim returns nothing (no double delivery)', $$ (SELECT count(*) FROM public.bmn_push_claim(10)) = 0 $$, 'service_role');
CREATE TEMP TABLE pgtest_ids AS SELECT id, row_number() OVER (ORDER BY created_at, id) rn FROM public.notifications WHERE push_status = 'sending';
SELECT public.bmn_push_finish((SELECT id FROM pgtest_ids WHERE rn = 1), true);
SELECT public.bmn_push_finish((SELECT id FROM pgtest_ids WHERE rn = 2), false, 'HTTP 503', 300);
SELECT pgtest.q('I5 success is recorded as sent', $$ (SELECT push_status FROM public.notifications WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 1)) = 'sent' $$);
SELECT pgtest.q('I6 a temporary failure goes back to pending with a delay', $$ EXISTS (SELECT 1 FROM public.notifications WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 2) AND push_status='pending' AND push_next_at > now() + interval '4 minutes' AND push_error = 'HTTP 503') $$);
SELECT pgtest.q('I7 it is not claimed again before the delay', $$ (SELECT count(*) FROM public.bmn_push_claim(10)) = 0 $$, 'service_role');
UPDATE public.notifications SET push_next_at = now() - interval '1 second' WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 2);
SELECT pgtest.q('I8 after the delay it is retried (attempt 2)', $$ (SELECT count(*) FROM public.bmn_push_claim(10) WHERE push_attempts = 2) = 1 $$, 'service_role');
SELECT public.bmn_push_finish((SELECT id FROM pgtest_ids WHERE rn = 2), false, 'again', 60);
UPDATE public.notifications SET push_next_at = now() - interval '1 second' WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 2);
SELECT count(*) FROM public.bmn_push_claim(10);
SELECT public.bmn_push_finish((SELECT id FROM pgtest_ids WHERE rn = 2), false, 'again', 60);
UPDATE public.notifications SET push_next_at = now() - interval '1 second' WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 2);
SELECT count(*) FROM public.bmn_push_claim(10);
SELECT public.bmn_push_finish((SELECT id FROM pgtest_ids WHERE rn = 2), false, 'again', 60);
SELECT pgtest.q('I9 after 4 attempts it is marked failed and stops', $$ (SELECT push_status FROM public.notifications WHERE id = (SELECT id FROM pgtest_ids WHERE rn = 2)) = 'failed' $$);
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(3),'00000000-0000-0000-0000-0000000a0022');
UPDATE public.notifications SET read = true WHERE user_id = pgtest.u(2) AND push_status = 'pending';
SELECT pgtest.q('I10 read before delivery = skipped, not pushed', $$ (SELECT count(*) FROM public.bmn_push_claim(10)) = 0 $$, 'service_role');
SELECT pgtest.q('I10b ... and records why', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND push_error = 'read before delivery') $$);
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(3),'00000000-0000-0000-0000-0000000a0023');
UPDATE public.notifications SET created_at = now() - interval '2 days' WHERE user_id = pgtest.u(2) AND push_status = 'pending';
SELECT pgtest.q('I11 stale notifications (over a day old) are skipped as expired', $$ (SELECT count(*) FROM public.bmn_push_claim(10)) = 0 $$, 'service_role');
SELECT pgtest.q('I11b ... and records why', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND push_error = 'expired') $$);
UPDATE public.user_settings SET notif_prefs = '{"push": false}' WHERE user_id = pgtest.u(2);
INSERT INTO public.user_settings (user_id, notif_prefs) VALUES (pgtest.u(2), '{"push": false}') ON CONFLICT (user_id) DO UPDATE SET notif_prefs = '{"push": false}';
INSERT INTO public.likes (user_id,post_id) VALUES (pgtest.u(3),'00000000-0000-0000-0000-0000000a0021');
SELECT pgtest.q('I12 push = false keeps the in-app notification but queues no push', $$ EXISTS (SELECT 1 FROM public.notifications WHERE user_id=pgtest.u(2) AND post_id='00000000-0000-0000-0000-0000000a0021' AND push_status='none') $$);
