-- =====================================================================
-- V2  Social features: communities, broadcast channels, server collections, notes, polls and questions, events + RSVPs,
--     feed preferences (Tune your feed, synced), search history, hidden words
-- STATUS: PROPOSED. Not run anywhere on your Supabase. Review first; apply only with approval.
-- WHAT IT DOES
--   * Only NEW tables and two helper functions. It does not change posts, profiles, messages or any existing table.
--     (post_views, post_saves and saves already exist in the baseline, so they are not repeated here.)
--   * RLS is ON for every new table. People write their own rows only; public content is readable by everyone,
--     private communities and channels only by their members.
--   * Poll votes are private: people read their own vote, and everyone reads the totals through bmn_poll_results().
-- SAFE TO RERUN  Yes (IF NOT EXISTS / guarded).   ROLLBACK  V2_social_features.down.sql
-- Nothing in the app uses these tables until this is applied; the screens that need them stay hidden until the tables exist.
-- =====================================================================

-- ---------- communities ----------
CREATE TABLE IF NOT EXISTS public.communities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9_-]{2,39}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
  description text CHECK (description IS NULL OR char_length(description) <= 500),
  avatar_url text,
  cover_url text,
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','private')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.community_members (
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner','mod','member')),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, user_id)
);
CREATE INDEX IF NOT EXISTS community_members_user_idx ON public.community_members(user_id);
CREATE TABLE IF NOT EXISTS public.community_posts (
  community_id uuid NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (community_id, post_id)
);

-- membership helpers (SECURITY DEFINER so policies do not recurse into the table they protect)
CREATE OR REPLACE FUNCTION public.bmn_is_member(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.community_members m WHERE m.community_id = cid AND m.user_id = auth.uid())
$$;
CREATE OR REPLACE FUNCTION public.bmn_is_community_mod(cid uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.community_members m WHERE m.community_id = cid AND m.user_id = auth.uid() AND m.role IN ('owner','mod'))
$$;
REVOKE ALL ON FUNCTION public.bmn_is_member(uuid), public.bmn_is_community_mod(uuid) FROM PUBLIC;
-- anon needs it too: the read policies call it, and for a visitor who is not signed in it simply answers false
GRANT EXECUTE ON FUNCTION public.bmn_is_member(uuid), public.bmn_is_community_mod(uuid) TO anon, authenticated;

-- the creator is made owner automatically
CREATE OR REPLACE FUNCTION public.bmn_community_owner_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.community_members(community_id, user_id, role) VALUES (NEW.id, NEW.owner_id, 'owner') ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS communities_owner_member ON public.communities;
CREATE TRIGGER communities_owner_member AFTER INSERT ON public.communities FOR EACH ROW EXECUTE FUNCTION public.bmn_community_owner_member();

-- ---------- broadcast channels (one-to-many updates) ----------
CREATE TABLE IF NOT EXISTS public.broadcast_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 60),
  description text CHECK (description IS NULL OR char_length(description) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.broadcast_subscribers (
  channel_id uuid NOT NULL REFERENCES public.broadcast_channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, user_id)
);
CREATE TABLE IF NOT EXISTS public.broadcast_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES public.broadcast_channels(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text CHECK (body IS NULL OR char_length(body) <= 2000),
  media_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (body IS NOT NULL OR media_url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS broadcast_messages_channel_idx ON public.broadcast_messages(channel_id, created_at DESC);

-- ---------- collections (saved videos you group yourself, synced across devices) ----------
CREATE TABLE IF NOT EXISTS public.collections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public','private')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.collection_items (
  collection_id uuid NOT NULL REFERENCES public.collections(id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES public.posts(id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, post_id)
);

-- ---------- notes (a short line on your profile for 24 hours) ----------
CREATE TABLE IF NOT EXISTS public.notes (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);

-- ---------- polls and questions ----------
CREATE TABLE IF NOT EXISTS public.polls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id uuid REFERENCES public.posts(id) ON DELETE CASCADE,
  question text NOT NULL CHECK (char_length(question) BETWEEN 2 AND 200),
  closes_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.poll_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 80),
  position integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS poll_options_poll_idx ON public.poll_options(poll_id, position);
CREATE TABLE IF NOT EXISTS public.poll_votes (
  poll_id uuid NOT NULL REFERENCES public.polls(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES public.poll_options(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (poll_id, user_id)
);
-- a vote must be for an option of that poll, and only while the poll is open
CREATE OR REPLACE FUNCTION public.bmn_poll_vote_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c timestamptz;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.poll_options o WHERE o.id = NEW.option_id AND o.poll_id = NEW.poll_id) THEN RAISE EXCEPTION 'option does not belong to this poll'; END IF;
  SELECT closes_at INTO c FROM public.polls WHERE id = NEW.poll_id;
  IF c IS NOT NULL AND c <= now() THEN RAISE EXCEPTION 'this poll is closed'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS poll_votes_guard ON public.poll_votes;
CREATE TRIGGER poll_votes_guard BEFORE INSERT OR UPDATE ON public.poll_votes FOR EACH ROW EXECUTE FUNCTION public.bmn_poll_vote_guard();
-- totals for everyone, without exposing who voted what
CREATE OR REPLACE FUNCTION public.bmn_poll_results(pid uuid) RETURNS TABLE(option_id uuid, votes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT o.id, count(v.user_id) FROM public.poll_options o LEFT JOIN public.poll_votes v ON v.option_id = o.id WHERE o.poll_id = pid GROUP BY o.id
$$;
REVOKE ALL ON FUNCTION public.bmn_poll_results(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmn_poll_results(uuid) TO anon, authenticated;

-- ---------- events + RSVPs ----------
CREATE TABLE IF NOT EXISTS public.events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  community_id uuid REFERENCES public.communities(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 2 AND 100),
  description text CHECK (description IS NULL OR char_length(description) <= 1000),
  place text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX IF NOT EXISTS events_starts_idx ON public.events(starts_at);
CREATE TABLE IF NOT EXISTS public.event_rsvps (
  event_id uuid NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'going' CHECK (status IN ('going','interested')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);

-- ---------- personal feed settings, search history, hidden words ----------
CREATE TABLE IF NOT EXISTS public.feed_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  more text[] NOT NULL DEFAULT '{}' CHECK (cardinality(more) <= 12),
  less text[] NOT NULL DEFAULT '{}' CHECK (cardinality(less) <= 12),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.search_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  query text NOT NULL CHECK (char_length(query) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_history_user_idx ON public.search_history(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.hidden_words (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  word text NOT NULL CHECK (char_length(word) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, word)
);

-- ---------- row level security ----------
ALTER TABLE public.communities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_subscribers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broadcast_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_rsvps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.search_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hidden_words ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS communities_read ON public.communities;
CREATE POLICY communities_read ON public.communities FOR SELECT USING (visibility = 'public' OR owner_id = auth.uid() OR public.bmn_is_member(id));
DROP POLICY IF EXISTS communities_insert ON public.communities;
CREATE POLICY communities_insert ON public.communities FOR INSERT WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS communities_update ON public.communities;
CREATE POLICY communities_update ON public.communities FOR UPDATE USING (public.bmn_is_community_mod(id)) WITH CHECK (public.bmn_is_community_mod(id));
DROP POLICY IF EXISTS communities_delete ON public.communities;
CREATE POLICY communities_delete ON public.communities FOR DELETE USING (owner_id = auth.uid());

DROP POLICY IF EXISTS community_members_read ON public.community_members;
CREATE POLICY community_members_read ON public.community_members FOR SELECT USING (user_id = auth.uid() OR public.bmn_is_member(community_id) OR EXISTS (SELECT 1 FROM public.communities c WHERE c.id = community_id AND c.visibility = 'public'));
-- anyone signed in can join a PUBLIC community as a plain member; private ones are joined by a moderator adding the person
DROP POLICY IF EXISTS community_members_join ON public.community_members;
CREATE POLICY community_members_join ON public.community_members FOR INSERT WITH CHECK (
  (user_id = auth.uid() AND role = 'member' AND EXISTS (SELECT 1 FROM public.communities c WHERE c.id = community_id AND c.visibility = 'public'))
  OR (public.bmn_is_community_mod(community_id) AND role IN ('member','mod')));
DROP POLICY IF EXISTS community_members_leave ON public.community_members;
CREATE POLICY community_members_leave ON public.community_members FOR DELETE USING ((user_id = auth.uid() AND role <> 'owner') OR (public.bmn_is_community_mod(community_id) AND role <> 'owner'));
DROP POLICY IF EXISTS community_members_role ON public.community_members;
CREATE POLICY community_members_role ON public.community_members FOR UPDATE USING (EXISTS (SELECT 1 FROM public.communities c WHERE c.id = community_id AND c.owner_id = auth.uid()) AND role <> 'owner') WITH CHECK (role IN ('member','mod'));

DROP POLICY IF EXISTS community_posts_read ON public.community_posts;
CREATE POLICY community_posts_read ON public.community_posts FOR SELECT USING (EXISTS (SELECT 1 FROM public.communities c WHERE c.id = community_id AND (c.visibility = 'public' OR public.bmn_is_member(c.id))));
DROP POLICY IF EXISTS community_posts_add ON public.community_posts;
CREATE POLICY community_posts_add ON public.community_posts FOR INSERT WITH CHECK (added_by = auth.uid() AND public.bmn_is_member(community_id) AND EXISTS (SELECT 1 FROM public.posts p WHERE p.id = post_id AND p.user_id = auth.uid()));
DROP POLICY IF EXISTS community_posts_remove ON public.community_posts;
CREATE POLICY community_posts_remove ON public.community_posts FOR DELETE USING (added_by = auth.uid() OR public.bmn_is_community_mod(community_id));

DROP POLICY IF EXISTS broadcast_channels_read ON public.broadcast_channels;
CREATE POLICY broadcast_channels_read ON public.broadcast_channels FOR SELECT USING (true);
DROP POLICY IF EXISTS broadcast_channels_write ON public.broadcast_channels;
CREATE POLICY broadcast_channels_write ON public.broadcast_channels FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS broadcast_subscribers_read ON public.broadcast_subscribers;
CREATE POLICY broadcast_subscribers_read ON public.broadcast_subscribers FOR SELECT USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.broadcast_channels c WHERE c.id = channel_id AND c.owner_id = auth.uid()));
DROP POLICY IF EXISTS broadcast_subscribers_own ON public.broadcast_subscribers;
CREATE POLICY broadcast_subscribers_own ON public.broadcast_subscribers FOR INSERT WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS broadcast_subscribers_leave ON public.broadcast_subscribers;
CREATE POLICY broadcast_subscribers_leave ON public.broadcast_subscribers FOR DELETE USING (user_id = auth.uid());
DROP POLICY IF EXISTS broadcast_messages_read ON public.broadcast_messages;
CREATE POLICY broadcast_messages_read ON public.broadcast_messages FOR SELECT USING (EXISTS (SELECT 1 FROM public.broadcast_subscribers s WHERE s.channel_id = broadcast_messages.channel_id AND s.user_id = auth.uid()) OR EXISTS (SELECT 1 FROM public.broadcast_channels c WHERE c.id = channel_id AND c.owner_id = auth.uid()));
DROP POLICY IF EXISTS broadcast_messages_post ON public.broadcast_messages;
CREATE POLICY broadcast_messages_post ON public.broadcast_messages FOR INSERT WITH CHECK (author_id = auth.uid() AND EXISTS (SELECT 1 FROM public.broadcast_channels c WHERE c.id = channel_id AND c.owner_id = auth.uid()));
DROP POLICY IF EXISTS broadcast_messages_delete ON public.broadcast_messages;
CREATE POLICY broadcast_messages_delete ON public.broadcast_messages FOR DELETE USING (author_id = auth.uid());

DROP POLICY IF EXISTS collections_read ON public.collections;
CREATE POLICY collections_read ON public.collections FOR SELECT USING (visibility = 'public' OR owner_id = auth.uid());
DROP POLICY IF EXISTS collections_write ON public.collections;
CREATE POLICY collections_write ON public.collections FOR ALL USING (owner_id = auth.uid()) WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS collection_items_read ON public.collection_items;
CREATE POLICY collection_items_read ON public.collection_items FOR SELECT USING (EXISTS (SELECT 1 FROM public.collections c WHERE c.id = collection_id AND (c.visibility = 'public' OR c.owner_id = auth.uid())));
DROP POLICY IF EXISTS collection_items_write ON public.collection_items;
CREATE POLICY collection_items_write ON public.collection_items FOR ALL USING (EXISTS (SELECT 1 FROM public.collections c WHERE c.id = collection_id AND c.owner_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.collections c WHERE c.id = collection_id AND c.owner_id = auth.uid()));

DROP POLICY IF EXISTS notes_read ON public.notes;
CREATE POLICY notes_read ON public.notes FOR SELECT USING (expires_at > now() OR user_id = auth.uid());
DROP POLICY IF EXISTS notes_write ON public.notes;
CREATE POLICY notes_write ON public.notes FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS polls_read ON public.polls;
CREATE POLICY polls_read ON public.polls FOR SELECT USING (true);
DROP POLICY IF EXISTS polls_write ON public.polls;
CREATE POLICY polls_write ON public.polls FOR ALL USING (author_id = auth.uid()) WITH CHECK (author_id = auth.uid());
DROP POLICY IF EXISTS poll_options_read ON public.poll_options;
CREATE POLICY poll_options_read ON public.poll_options FOR SELECT USING (true);
DROP POLICY IF EXISTS poll_options_write ON public.poll_options;
CREATE POLICY poll_options_write ON public.poll_options FOR ALL USING (EXISTS (SELECT 1 FROM public.polls p WHERE p.id = poll_id AND p.author_id = auth.uid())) WITH CHECK (EXISTS (SELECT 1 FROM public.polls p WHERE p.id = poll_id AND p.author_id = auth.uid()));
DROP POLICY IF EXISTS poll_votes_own ON public.poll_votes;
CREATE POLICY poll_votes_own ON public.poll_votes FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS events_read ON public.events;
CREATE POLICY events_read ON public.events FOR SELECT USING (true);
DROP POLICY IF EXISTS events_write ON public.events;
CREATE POLICY events_write ON public.events FOR ALL USING (host_id = auth.uid()) WITH CHECK (host_id = auth.uid());
DROP POLICY IF EXISTS event_rsvps_read ON public.event_rsvps;
CREATE POLICY event_rsvps_read ON public.event_rsvps FOR SELECT USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.events e WHERE e.id = event_id AND e.host_id = auth.uid()));
DROP POLICY IF EXISTS event_rsvps_own ON public.event_rsvps;
CREATE POLICY event_rsvps_own ON public.event_rsvps FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS feed_preferences_own ON public.feed_preferences;
CREATE POLICY feed_preferences_own ON public.feed_preferences FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS search_history_own ON public.search_history;
CREATE POLICY search_history_own ON public.search_history FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS hidden_words_own ON public.hidden_words;
CREATE POLICY hidden_words_own ON public.hidden_words FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- table privileges: signed-in people use the tables through RLS; visitors who are not signed in can only read public things
GRANT SELECT ON public.communities, public.community_posts, public.broadcast_channels, public.polls, public.poll_options, public.events, public.notes, public.collections, public.collection_items TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.communities, public.community_members, public.community_posts, public.broadcast_channels, public.broadcast_subscribers, public.broadcast_messages, public.collections, public.collection_items, public.notes, public.polls, public.poll_options, public.poll_votes, public.events, public.event_rsvps, public.feed_preferences, public.search_history, public.hidden_words TO authenticated;
