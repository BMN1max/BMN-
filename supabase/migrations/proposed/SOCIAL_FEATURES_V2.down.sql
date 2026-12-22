-- Rollback for SOCIAL_FEATURES_V2. Deletes only the new v2 feature tables.
begin;
drop table if exists public.bmn_profile_highlights;
drop table if exists public.bmn_user_achievements;
drop table if exists public.bmn_achievement_catalog;
drop table if exists public.bmn_creator_subscriptions;
drop table if exists public.bmn_creator_subscription_tiers;
drop table if exists public.bmn_creator_milestones;
drop table if exists public.bmn_post_translations;
drop table if exists public.bmn_challenge_entries;
drop table if exists public.bmn_challenges;
drop table if exists public.bmn_scheduled_posts;
drop table if exists public.bmn_profile_visits;
drop table if exists public.bmn_profile_visit_settings;
drop table if exists public.bmn_anonymous_questions;
delete from public.bmn_remote_features where feature_key in (
 'anonymous_questions','profile_visitors','post_scheduling','community_challenges','post_translation',
 'creator_milestones','mutual_friends','creator_subscriptions','bmn_achievements','profile_highlights'
);
commit;