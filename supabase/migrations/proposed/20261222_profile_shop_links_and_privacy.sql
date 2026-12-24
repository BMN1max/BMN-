-- BMN Delivery 6 - PROPOSED, NOT APPLIED. Review, then run once in the Supabase SQL editor (or ask Claude to apply it).
-- Everything here is additive or replaces one function/policy. It is safe to run twice.
--
-- A) Shop on profile + profile links  (needed for: "Show Shop on my profile" switch and "Profile links" in Settings)
alter table public.profiles add column if not exists show_shop boolean not null default true;
alter table public.profiles add column if not exists profile_links jsonb not null default '[]'::jsonb;
alter table public.profiles drop constraint if exists profiles_profile_links_is_array;
alter table public.profiles add constraint profiles_profile_links_is_array check (jsonb_typeof(profile_links) = 'array' and jsonb_array_length(profile_links) <= 5);
-- (profiles already has RLS: everyone can read, you can update your own row - the new columns follow the same rules.)

-- B) Make "Who can comment" work for other people
--    user_settings is private to its owner, so other people cannot read the choice. This function reads it on the server side only.
--    allow_comments values: 'everyone' | 'followers' (what the app calls Friends) | 'nobody'
create or replace function public.bmn_can_comment(p_post uuid)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare v_owner uuid; v_mode text;
begin
  if auth.uid() is null then return false; end if;
  select user_id into v_owner from public.posts where id = p_post;
  if v_owner is null or v_owner = auth.uid() then return true; end if;
  if public.bmn_is_blocked_between(auth.uid(), v_owner) then return false; end if;
  select lower(btrim(allow_comments)) into v_mode from public.user_settings where user_id = v_owner;
  if v_mode is null or v_mode = 'everyone' then return true; end if;
  if v_mode in ('followers','following','friends') then
    return exists (select 1 from public.follows where follower_id = v_owner and following_id = auth.uid());
  end if;
  return false;   -- 'nobody' / 'none'
end $$;
revoke all on function public.bmn_can_comment(uuid) from public, anon;
grant execute on function public.bmn_can_comment(uuid) to authenticated;
-- The comments INSERT policy currently only checks user_id = auth.uid(). Replace it with the same check plus bmn_can_comment(post_id).
-- Run this query first and make sure the table/column names match (comments.post_id):
--   select policyname, with_check from pg_policies where schemaname='public' and tablename='comments';
-- then:
-- drop policy if exists "Users can create their own comments on comments" on public.comments;
-- create policy "Users can create their own comments on comments" on public.comments
--   for insert to authenticated with check (user_id = (select auth.uid()) and public.bmn_can_comment(post_id));
