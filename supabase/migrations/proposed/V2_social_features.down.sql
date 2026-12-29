-- Rollback for V2_social_features.sql (removes only what V2 created; posts, profiles and messages are untouched)
DROP TABLE IF EXISTS public.hidden_words, public.search_history, public.feed_preferences, public.event_rsvps, public.events,
  public.poll_votes, public.poll_options, public.polls, public.notes, public.collection_items, public.collections,
  public.broadcast_messages, public.broadcast_subscribers, public.broadcast_channels,
  public.community_posts, public.community_members, public.communities CASCADE;
DROP FUNCTION IF EXISTS public.bmn_poll_results(uuid);
DROP FUNCTION IF EXISTS public.bmn_poll_vote_guard();
DROP FUNCTION IF EXISTS public.bmn_community_owner_member();
DROP FUNCTION IF EXISTS public.bmn_is_community_mod(uuid);
DROP FUNCTION IF EXISTS public.bmn_is_member(uuid);
