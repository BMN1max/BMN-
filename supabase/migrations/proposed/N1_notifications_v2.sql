-- =====================================================================
-- N1  Notifications v2: real events, no duplicates, preferences, blocks, system notices, Web Push queue
-- STATUS: PROPOSED. Not run anywhere. Review first, then run ONCE in the Supabase SQL editor.
--         Run bmn-community-audit-readonly.sql first (read-only) and keep its output.
-- PURPOSE  Everything the notification centre and Web Push need on the database side:
--          * columns on public.notifications for payload (data), duplicate prevention (dedupe_key) and push state
--          * one server-side emitter (bmn_emit_notification) that honours blocks, mutes and the person's own
--            notification preferences, and never touches message text
--          * triggers for like, comment, mention (comments and posts), repost, follow and message events
--          * a system / announcement pathway (bmn_send_system_notification) restricted to BMN admins
--          * push_subscriptions (server only) and a claim / finish queue for the Render push worker
--          * the browser can no longer INSERT or DELETE notifications or edit anything except read / read_at
-- REUSES   public.user_settings.notif_prefs / allow_mentions and public.user_blocks (both exist in production,
--          see M1). Nothing is duplicated. If either table is missing the checks simply allow.
-- NOT DESTRUCTIVE  No table, column or row is dropped or rewritten. Existing notifications are untouched.
--          Existing trigger FUNCTIONS (bmn_notify_*) are replaced with the same names (CREATE OR REPLACE) so
--          existing triggers keep working; N1_notifications_v2.down.sql restores the previous bodies.
-- BEHAVIOUR CHANGE (intended)  authenticated users lose INSERT / DELETE on notifications and UPDATE is limited to
--          read, read_at. Before this, a browser with an INSERT grant could forge notifications for other people.
-- IDEMPOTENT  Yes.
-- =====================================================================

-- ---------- 1. columns ----------
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message text;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS data jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS dedupe_key text;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS push_status text NOT NULL DEFAULT 'none';
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS push_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS push_next_at timestamptz;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS push_claimed_at timestamptz;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS push_error text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notifications_push_status_check' AND conrelid = 'public.notifications'::regclass) THEN
    ALTER TABLE public.notifications ADD CONSTRAINT notifications_push_status_check
      CHECK (push_status IN ('none','pending','sending','sent','failed','skipped')) NOT VALID;
  END IF;
END $$;

-- Duplicate prevention. Likes, follows, comments, reposts, mentions and system notices: once per key, ever.
-- Messages: one UNREAD notification per sender, so a burst of messages is one notification, and a read one lets the next through.
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_once_uidx
  ON public.notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND type <> 'message';
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_unread_msg_uidx
  ON public.notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL AND type = 'message' AND read = false;
CREATE INDEX IF NOT EXISTS notifications_unread_idx ON public.notifications (user_id, created_at DESC) WHERE read = false;
CREATE INDEX IF NOT EXISTS notifications_push_pending_idx ON public.notifications (created_at) WHERE push_status = 'pending';

-- ---------- 2. push subscriptions (server only) ----------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  endpoint      text NOT NULL UNIQUE,
  p256dh        text NOT NULL,
  auth          text NOT NULL,
  expires_at    timestamptz,
  user_agent    text,
  platform      text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  failure_count integer NOT NULL DEFAULT 0,
  disabled_at   timestamptz,
  CONSTRAINT push_subscriptions_endpoint_len CHECK (char_length(endpoint) BETWEEN 20 AND 2048)
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON public.push_subscriptions (user_id) WHERE disabled_at IS NULL;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: browsers never read or write this table (it holds each device's push keys).
-- The Render API uses the service role, which bypasses RLS, after checking the person's session.
REVOKE ALL ON public.push_subscriptions FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

-- ---------- 3. what a browser may do with notifications ----------
REVOKE INSERT, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.notifications FROM PUBLIC, anon, authenticated;
REVOKE UPDATE ON public.notifications FROM PUBLIC, anon, authenticated;
REVOKE SELECT ON public.notifications FROM PUBLIC, anon;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read, read_at) ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;

CREATE OR REPLACE FUNCTION public.bmn_notifications_read_stamp() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.read_at IS NOT NULL AND NEW.read_at IS DISTINCT FROM OLD.read_at AND NOT NEW.read THEN NEW.read := true;   -- the older Inbox hub only sets read_at
  ELSIF NEW.read AND NEW.read_at IS NULL THEN NEW.read_at := now();
  ELSIF NOT NEW.read THEN NEW.read_at := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_notifications_read_stamp ON public.notifications;
CREATE TRIGGER bmn_notifications_read_stamp BEFORE UPDATE OF read, read_at ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.bmn_notifications_read_stamp();

-- ---------- 4. preference, block and mention checks ----------
CREATE OR REPLACE FUNCTION public.bmn_notif_pref(p_user uuid, p_kind text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF to_regclass('public.user_settings') IS NULL THEN RETURN true; END IF;
  SELECT us.notif_prefs ->> p_kind INTO v FROM public.user_settings us WHERE us.user_id = p_user;
  IF v IS NULL THEN RETURN true; END IF;          -- no row / no key = default ON
  RETURN v <> 'false';
END $$;

-- true when the recipient should not hear from the actor: blocked either way, or muted by the recipient
CREATE OR REPLACE FUNCTION public.bmn_notif_blocked(p_recipient uuid, p_actor uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r boolean := false;
BEGIN
  IF p_actor IS NULL OR to_regclass('public.user_blocks') IS NULL THEN RETURN false; END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks b
     WHERE (b.user_id = p_recipient AND b.target_id = p_actor AND b.kind IN ('block','mute'))
        OR (b.user_id = p_actor AND b.target_id = p_recipient AND b.kind = 'block')
  ) INTO r;
  RETURN r;
END $$;

-- may the actor @mention the recipient? honours user_settings.allow_mentions: everyone | friends (mutual follow) | none
CREATE OR REPLACE FUNCTION public.bmn_mention_allowed(p_recipient uuid, p_actor uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v text;
BEGIN
  IF to_regclass('public.user_settings') IS NULL THEN RETURN true; END IF;
  SELECT us.allow_mentions INTO v FROM public.user_settings us WHERE us.user_id = p_recipient;
  IF v IS NULL OR v = 'everyone' THEN RETURN true; END IF;
  IF v = 'none' THEN RETURN false; END IF;
  RETURN EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = p_recipient AND f.following_id = p_actor)
     AND EXISTS (SELECT 1 FROM public.follows f WHERE f.follower_id = p_actor AND f.following_id = p_recipient);
END $$;

-- ---------- 5. the one emitter ----------
CREATE OR REPLACE FUNCTION public.bmn_emit_notification(
  p_user uuid, p_actor uuid, p_type text, p_post uuid, p_comment uuid,
  p_message text, p_dedupe text, p_pref text, p_data jsonb DEFAULT '{}'::jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_push text := 'none';
BEGIN
  IF p_user IS NULL OR (p_actor IS NOT NULL AND p_user = p_actor) THEN RETURN NULL; END IF;
  IF p_pref IS NOT NULL AND NOT public.bmn_notif_pref(p_user, p_pref) THEN RETURN NULL; END IF;
  IF public.bmn_notif_blocked(p_user, p_actor) THEN RETURN NULL; END IF;
  IF public.bmn_notif_pref(p_user, 'push')
     AND EXISTS (SELECT 1 FROM public.push_subscriptions s WHERE s.user_id = p_user AND s.disabled_at IS NULL) THEN
    v_push := 'pending';
  END IF;
  INSERT INTO public.notifications (user_id, actor_id, type, post_id, comment_id, message, dedupe_key, data, push_status, push_next_at)
  VALUES (p_user, p_actor, p_type, p_post, p_comment, p_message, p_dedupe, COALESCE(p_data, '{}'::jsonb), v_push,
          CASE WHEN v_push = 'pending' THEN now() END)
  ON CONFLICT DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.bmn_emit_notification(uuid,uuid,text,uuid,uuid,text,text,text,jsonb) FROM PUBLIC, anon, authenticated;

-- ---------- 6. event triggers ----------
CREATE OR REPLACE FUNCTION public.bmn_notify_like() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT user_id INTO v_owner FROM public.posts WHERE id = NEW.post_id;
  PERFORM public.bmn_emit_notification(v_owner, NEW.user_id, 'like', NEW.post_id, NULL,
    'Someone liked your post.', 'like:' || NEW.user_id || ':' || NEW.post_id, 'likes');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_like_notification ON public.likes;
CREATE TRIGGER bmn_like_notification AFTER INSERT ON public.likes FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_like();

CREATE OR REPLACE FUNCTION public.bmn_notify_follow() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.bmn_emit_notification(NEW.following_id, NEW.follower_id, 'follow', NULL, NULL,
    'Someone started following you.', 'follow:' || NEW.follower_id || ':' || NEW.following_id, 'follows');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_follow_notification ON public.follows;
CREATE TRIGGER bmn_follow_notification AFTER INSERT ON public.follows FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_follow();

CREATE OR REPLACE FUNCTION public.bmn_notify_repost() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT user_id INTO v_owner FROM public.posts WHERE id = NEW.post_id;
  PERFORM public.bmn_emit_notification(v_owner, NEW.user_id, 'repost', NEW.post_id, NULL,
    'Someone reposted your post.', 'repost:' || NEW.user_id || ':' || NEW.post_id, 'reposts');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_repost_notification ON public.post_reposts;
CREATE TRIGGER bmn_repost_notification AFTER INSERT ON public.post_reposts FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_repost();

-- Direct messages: the notification never carries or reads the message text.
CREATE OR REPLACE FUNCTION public.bmn_notify_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.bmn_emit_notification(NEW.recipient_id, NEW.sender_id, 'message', NULL, NULL,
    'You received a new private message.', 'message:' || NEW.sender_id, 'messages');
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_message_notification ON public.messages;
CREATE TRIGGER bmn_message_notification AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_message();

-- Comments: the post owner hears about the comment; @username mentions in the text notify those people.
-- (Comments have no parent column today, so "reply" is expressed as an @mention of the person replied to.)
CREATE OR REPLACE FUNCTION public.bmn_notify_comment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_owner uuid; v_text text; v_name text; v_target uuid; v_mentioned uuid[] := '{}'; v_n int := 0;
BEGIN
  SELECT user_id INTO v_owner FROM public.posts WHERE id = NEW.post_id;
  v_text := COALESCE(NEW.content, NEW.body, '');
  FOR v_name IN SELECT DISTINCT lower(m[1]) FROM regexp_matches(v_text, '(?:^|[^A-Za-z0-9_.])@([A-Za-z0-9_.]{2,24})', 'g') AS m LOOP
    EXIT WHEN v_n >= 5;
    SELECT id INTO v_target FROM public.profiles WHERE lower(username) = v_name LIMIT 1;
    CONTINUE WHEN v_target IS NULL OR v_target = NEW.user_id;
    v_n := v_n + 1;
    v_mentioned := v_mentioned || v_target;
    IF public.bmn_mention_allowed(v_target, NEW.user_id) THEN
      PERFORM public.bmn_emit_notification(v_target, NEW.user_id, 'mention', NEW.post_id, NEW.id,
        'Someone mentioned you in a comment.', 'mention:comment:' || NEW.id || ':' || v_target, 'mentions');
    END IF;
  END LOOP;
  IF v_owner IS NOT NULL AND NOT (v_owner = ANY (v_mentioned)) THEN   -- an owner who was @mentioned already got the more specific notice
    PERFORM public.bmn_emit_notification(v_owner, NEW.user_id, 'comment', NEW.post_id, NEW.id,
      'Someone commented on your post.', 'comment:' || NEW.id, 'comments');
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_comment_notification ON public.comments;
CREATE TRIGGER bmn_comment_notification AFTER INSERT ON public.comments FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_comment();

-- Mentions in a new published post (caption / text)
CREATE OR REPLACE FUNCTION public.bmn_notify_post_mentions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_text text; v_name text; v_target uuid; v_n int := 0;
BEGIN
  IF NEW.status IS DISTINCT FROM 'published' THEN RETURN NEW; END IF;
  v_text := COALESCE(NEW.content, '') || ' ' || COALESCE(NEW.caption, '');
  FOR v_name IN SELECT DISTINCT lower(m[1]) FROM regexp_matches(v_text, '(?:^|[^A-Za-z0-9_.])@([A-Za-z0-9_.]{2,24})', 'g') AS m LOOP
    EXIT WHEN v_n >= 5;
    SELECT id INTO v_target FROM public.profiles WHERE lower(username) = v_name LIMIT 1;
    CONTINUE WHEN v_target IS NULL OR v_target = NEW.user_id;
    v_n := v_n + 1;
    IF public.bmn_mention_allowed(v_target, NEW.user_id) THEN
      PERFORM public.bmn_emit_notification(v_target, NEW.user_id, 'mention', NEW.id, NULL,
        'Someone mentioned you in a post.', 'mention:post:' || NEW.id || ':' || v_target, 'mentions');
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bmn_post_mention_notification ON public.posts;
CREATE TRIGGER bmn_post_mention_notification AFTER INSERT ON public.posts FOR EACH ROW EXECUTE FUNCTION public.bmn_notify_post_mentions();

-- ---------- 7. system notices (admins / server only) ----------
CREATE OR REPLACE FUNCTION public.bmn_send_system_notification(
  p_title text, p_body text, p_url text DEFAULT NULL, p_user_ids uuid[] DEFAULT NULL,
  p_key text DEFAULT NULL, p_level text DEFAULT 'info') RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_key text; v_count integer;
BEGIN
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT EXISTS (SELECT 1 FROM public.bmn_admins a WHERE a.user_id = auth.uid() AND a.role IN ('owner','admin')) THEN
    RAISE EXCEPTION 'Only BMN admins can send system notifications.' USING ERRCODE = '42501';
  END IF;
  p_title := btrim(COALESCE(p_title, '')); p_body := btrim(COALESCE(p_body, ''));
  IF char_length(p_title) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Title must be 1-80 characters.' USING ERRCODE = '22023'; END IF;
  IF char_length(p_body)  NOT BETWEEN 1 AND 240 THEN RAISE EXCEPTION 'Body must be 1-240 characters.' USING ERRCODE = '22023'; END IF;
  IF p_url IS NOT NULL AND (p_url !~ '^/[^/\\]' AND p_url <> '/') THEN RAISE EXCEPTION 'The link must be a path inside BMN (starting with /).' USING ERRCODE = '22023'; END IF;
  IF p_level NOT IN ('info','important') THEN RAISE EXCEPTION 'Level must be info or important.' USING ERRCODE = '22023'; END IF;
  v_key := 'system:' || COALESCE(NULLIF(btrim(p_key), ''), md5(p_title || '|' || p_body || '|' || COALESCE(p_url, '')));
  INSERT INTO public.notifications (user_id, actor_id, type, message, dedupe_key, data, push_status, push_next_at)
  SELECT p.id, NULL, 'system', p_body, v_key,
         jsonb_build_object('title', p_title, 'url', p_url, 'level', p_level),
         CASE WHEN public.bmn_notif_pref(p.id, 'push') AND (p_level = 'important' OR public.bmn_notif_pref(p.id, 'system'))
                   AND EXISTS (SELECT 1 FROM public.push_subscriptions s WHERE s.user_id = p.id AND s.disabled_at IS NULL)
              THEN 'pending' ELSE 'none' END,
         now()
    FROM public.profiles p
   WHERE (p_user_ids IS NULL OR p.id = ANY (p_user_ids))
     AND (p_level = 'important' OR public.bmn_notif_pref(p.id, 'system'))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.bmn_send_system_notification(text,text,text,uuid[],text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmn_send_system_notification(text,text,text,uuid[],text,text) TO authenticated, service_role;

-- ---------- 8. read state helpers (RLS applies: they are SECURITY INVOKER) ----------
CREATE OR REPLACE FUNCTION public.bmn_mark_notifications_read(p_ids uuid[] DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE v_count integer;
BEGIN
  UPDATE public.notifications SET read = true
   WHERE user_id = auth.uid() AND read = false AND (p_ids IS NULL OR id = ANY (p_ids));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.bmn_mark_notifications_read(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmn_mark_notifications_read(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.bmn_unread_notification_count() RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT count(*)::integer FROM public.notifications WHERE user_id = auth.uid() AND read = false $$;
REVOKE ALL ON FUNCTION public.bmn_unread_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmn_unread_notification_count() TO authenticated;

-- ---------- 9. push queue (service role only: the Render worker) ----------
CREATE OR REPLACE FUNCTION public.bmn_push_claim(p_limit integer DEFAULT 20)
RETURNS TABLE (id uuid, user_id uuid, actor_id uuid, type text, post_id uuid, comment_id uuid, message text, data jsonb, created_at timestamptz, push_attempts integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.notifications n SET push_status = 'pending', push_next_at = now()
   WHERE n.push_status = 'sending' AND n.push_claimed_at < now() - interval '2 minutes';       -- a worker died mid-send: try again
  UPDATE public.notifications n SET push_status = 'skipped', push_error = 'expired'
   WHERE n.push_status = 'pending' AND n.created_at < now() - interval '1 day';
  UPDATE public.notifications n SET push_status = 'skipped', push_error = 'read before delivery'
   WHERE n.push_status = 'pending' AND n.read;
  RETURN QUERY
  UPDATE public.notifications n
     SET push_status = 'sending', push_claimed_at = now(), push_attempts = n.push_attempts + 1
   WHERE n.id IN (SELECT q.id FROM public.notifications q
                   WHERE q.push_status = 'pending' AND COALESCE(q.push_next_at, q.created_at) <= now()
                   ORDER BY q.created_at LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 20), 100)) FOR UPDATE SKIP LOCKED)
  RETURNING n.id, n.user_id, n.actor_id, n.type, n.post_id, n.comment_id, n.message, n.data, n.created_at, n.push_attempts;
END $$;

CREATE OR REPLACE FUNCTION public.bmn_push_finish(p_id uuid, p_ok boolean, p_error text DEFAULT NULL, p_retry_seconds integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.notifications n SET
    push_status = CASE WHEN p_ok THEN 'sent'
                       WHEN p_retry_seconds IS NOT NULL AND n.push_attempts < 4 THEN 'pending'
                       ELSE 'failed' END,
    push_next_at = CASE WHEN NOT p_ok AND p_retry_seconds IS NOT NULL AND n.push_attempts < 4 THEN now() + make_interval(secs => p_retry_seconds) END,
    push_error = CASE WHEN p_ok THEN NULL ELSE left(COALESCE(p_error, 'error'), 200) END
  WHERE n.id = p_id AND n.push_status = 'sending';
END $$;
REVOKE ALL ON FUNCTION public.bmn_push_claim(integer), public.bmn_push_finish(uuid,boolean,text,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmn_push_claim(integer), public.bmn_push_finish(uuid,boolean,text,integer) TO service_role;

-- ---------- 10. realtime: new notifications appear instantly while BMN is open (RLS still applies) ----------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END $$;

-- VERIFY-BEGIN
-- select column_name from information_schema.columns where table_schema='public' and table_name='notifications' order by ordinal_position;
-- select tgname, tgrelid::regclass from pg_trigger where tgname like 'bmn\_%notification' or tgname='bmn_notifications_read_stamp';
-- select has_table_privilege('authenticated','public.notifications','INSERT') as can_insert;   -- expect false
-- VERIFY-END
