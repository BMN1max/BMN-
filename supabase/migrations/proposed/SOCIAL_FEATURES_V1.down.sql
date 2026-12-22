-- Rollback for SOCIAL_FEATURES_V1.
-- Refuses to roll back while Close Friends stories still exist, to avoid silently changing audience semantics.
begin;

do $$
begin
  if exists (select 1 from public.bmn_stories where audience = 'close_friends') then
    raise exception 'Cannot roll back: Close Friends stories exist. Reassign or remove them first.';
  end if;
end;
$;

drop policy if exists stories_select on public.bmn_stories;
alter table public.bmn_stories drop constraint if exists bmn_stories_audience_check;
alter table public.bmn_stories add constraint bmn_stories_audience_check
  check (audience = any (array['public'::text, 'followers'::text, 'private'::text]));

create policy stories_select on public.bmn_stories
  for select to authenticated
  using (
    expires_at > now()
    and (
      user_id = (select auth.uid())
      or audience = 'public'
      or (audience = 'followers' and exists (
        select 1 from public.follows f
        where f.follower_id = (select auth.uid()) and f.following_id = bmn_stories.user_id
      ))
    )
  );

drop function if exists public.bmn_poll_summary(uuid, uuid);
drop function if exists public.bmn_cast_poll_vote(uuid, uuid, uuid[]);

drop table if exists public.bmn_collaboration_invites;
drop table if exists public.bmn_close_friends;
drop table if exists public.bmn_poll_votes;
drop table if exists public.bmn_poll_options;
drop table if exists public.bmn_polls;
drop table if exists public.bmn_remote_features;

commit;
