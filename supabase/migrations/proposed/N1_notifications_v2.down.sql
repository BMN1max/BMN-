-- =====================================================================
-- N1 ROLLBACK. Restores the pre-N1 behaviour. Never deletes notifications or any user data.
-- Run only if you need to undo N1_notifications_v2.sql. It keeps the added columns (they are harmless and may hold history)
-- and the push_subscriptions table (drop it by hand if you really want to: see the last lines).
-- =====================================================================
DROP TRIGGER IF EXISTS bmn_post_mention_notification ON public.posts;
DROP TRIGGER IF EXISTS bmn_repost_notification ON public.post_reposts;
DROP TRIGGER IF EXISTS bmn_notifications_read_stamp ON public.notifications;
DROP FUNCTION IF EXISTS public.bmn_notify_post_mentions();
DROP FUNCTION IF EXISTS public.bmn_notify_repost();
DROP FUNCTION IF EXISTS public.bmn_notifications_read_stamp();
DROP FUNCTION IF EXISTS public.bmn_push_claim(integer);
DROP FUNCTION IF EXISTS public.bmn_push_finish(uuid,boolean,text,integer);
DROP FUNCTION IF EXISTS public.bmn_send_system_notification(text,text,text,uuid[],text,text);
DROP FUNCTION IF EXISTS public.bmn_mark_notifications_read(uuid[]);
DROP FUNCTION IF EXISTS public.bmn_unread_notification_count();

-- previous trigger functions (from bmn-supabase-social-features.sql)
CREATE OR REPLACE FUNCTION public.bmn_notify_follow() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.notifications (user_id, actor_id, type, message) VALUES (NEW.following_id, NEW.follower_id, 'follow', 'Someone started following you.');
  RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.bmn_notify_like() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE post_owner uuid;
BEGIN
  SELECT user_id INTO post_owner FROM public.posts WHERE id = NEW.post_id;
  IF post_owner IS NOT NULL AND post_owner <> NEW.user_id THEN
    INSERT INTO public.notifications (user_id, actor_id, post_id, type, message) VALUES (post_owner, NEW.user_id, NEW.post_id, 'like', 'Someone liked your post.');
  END IF;
  RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.bmn_notify_comment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE post_owner uuid;
BEGIN
  SELECT user_id INTO post_owner FROM public.posts WHERE id = NEW.post_id;
  IF post_owner IS NOT NULL AND post_owner <> NEW.user_id THEN
    INSERT INTO public.notifications (user_id, actor_id, post_id, type, message) VALUES (post_owner, NEW.user_id, NEW.post_id, 'comment', 'Someone commented on your post.');
  END IF;
  RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.bmn_notify_message() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.notifications (user_id, actor_id, type, message) VALUES (NEW.recipient_id, NEW.sender_id, 'message', 'You received a new private message.');
  RETURN NEW;
END; $$;

DROP FUNCTION IF EXISTS public.bmn_emit_notification(uuid,uuid,text,uuid,uuid,text,text,text,jsonb);
DROP FUNCTION IF EXISTS public.bmn_mention_allowed(uuid,uuid);
DROP FUNCTION IF EXISTS public.bmn_notif_blocked(uuid,uuid);
DROP FUNCTION IF EXISTS public.bmn_notif_pref(uuid,text);

-- privileges back to the Supabase default (note: this re-opens browser INSERT/DELETE; only do it if you must)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.notifications TO authenticated;

DROP INDEX IF EXISTS public.notifications_dedupe_once_uidx;
DROP INDEX IF EXISTS public.notifications_dedupe_unread_msg_uidx;
DROP INDEX IF EXISTS public.notifications_push_pending_idx;
DROP INDEX IF EXISTS public.notifications_unread_idx;
-- optional, destructive to push state only:
-- DROP TABLE IF EXISTS public.push_subscriptions;
-- ALTER TABLE public.notifications DROP COLUMN IF EXISTS data, DROP COLUMN IF EXISTS dedupe_key, DROP COLUMN IF EXISTS push_status,
--   DROP COLUMN IF EXISTS push_attempts, DROP COLUMN IF EXISTS push_next_at, DROP COLUMN IF EXISTS push_claimed_at, DROP COLUMN IF EXISTS push_error;
