-- BMN Social Features v1
-- PROPOSED ONLY: do not apply to production until reviewed and approved.
-- Adds backend foundations for polls, Close Friends, creator collaboration invites,
-- and remotely controlled feature availability. No existing content is rewritten.

begin;

create table if not exists public.bmn_remote_features (
  feature_key text primary key check (feature_key ~ '^[a-z][a-z0-9_]{1,63}$'),
  title text not null check (char_length(title) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  enabled boolean not null default false,
  rollout_percent smallint not null default 100 check (rollout_percent between 0 and 100),
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.bmn_remote_features (feature_key, title, description, enabled)
values
  ('polls', 'Community Polls', 'Create polls and let members vote.', false),
  ('close_friends', 'Close Friends', 'Share stories with a private circle.', false),
  ('creator_collaborations', 'Creator Collaborations', 'Invite another creator to collaborate.', false)
on conflict (feature_key) do nothing;

create table if not exists public.bmn_polls (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  question text not null check (char_length(btrim(question)) between 3 and 240),
  allow_multiple boolean not null default false,
  status text not null default 'active' check (status in ('draft','active','closed')),
  closes_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bmn_polls_creator_idx on public.bmn_polls(creator_id, created_at desc);
create index if not exists bmn_polls_active_idx on public.bmn_polls(status, closes_at, created_at desc);

create table if not exists public.bmn_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.bmn_polls(id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 100),
  position smallint not null check (position between 0 and 9),
  created_at timestamptz not null default now(),
  unique (poll_id, position),
  unique (id, poll_id)
);
create index if not exists bmn_poll_options_poll_idx on public.bmn_poll_options(poll_id, position);

create table if not exists public.bmn_poll_votes (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.bmn_polls(id) on delete cascade,
  option_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint bmn_poll_vote_option_belongs_to_poll
    foreign key (option_id, poll_id)
    references public.bmn_poll_options(id, poll_id) on delete cascade,
  unique (poll_id, user_id, option_id)
);
create index if not exists bmn_poll_votes_poll_idx on public.bmn_poll_votes(poll_id, option_id);
create index if not exists bmn_poll_votes_user_idx on public.bmn_poll_votes(user_id, poll_id);

create table if not exists public.bmn_close_friends (
  owner_id uuid not null references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, friend_id),
  constraint bmn_close_friends_not_self check (owner_id <> friend_id)
);
create index if not exists bmn_close_friends_friend_idx on public.bmn_close_friends(friend_id, owner_id);

create table if not exists public.bmn_collaboration_invites (
  id uuid primary key default gen_random_uuid(),
  inviter_id uuid not null references auth.users(id) on delete cascade,
  invitee_id uuid not null references auth.users(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint bmn_collab_not_self check (inviter_id <> invitee_id)
);
create unique index if not exists bmn_collab_pending_unique
  on public.bmn_collaboration_invites(inviter_id, invitee_id, coalesce(post_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'pending';
create index if not exists bmn_collab_invitee_idx on public.bmn_collaboration_invites(invitee_id, status, created_at desc);
create index if not exists bmn_collab_inviter_idx on public.bmn_collaboration_invites(inviter_id, status, created_at desc);

-- Atomic voting: serializes votes per poll, validates options, and replaces a member's previous choice.
create or replace function public.bmn_cast_poll_vote(
  p_poll_id uuid,
  p_user_id uuid,
  p_option_ids uuid[]
) returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  v_poll public.bmn_polls%rowtype;
  v_count integer;
  v_unique_count integer;
begin
  if p_user_id is null or p_poll_id is null or p_option_ids is null
     or cardinality(p_option_ids) < 1 or cardinality(p_option_ids) > 10 then
    raise exception 'Invalid vote.' using errcode = '22023';
  end if;

  select * into v_poll
  from public.bmn_polls
  where id = p_poll_id
  for update;

  if not found or v_poll.status <> 'active'
     or (v_poll.closes_at is not null and v_poll.closes_at <= now()) then
    raise exception 'Poll is closed.' using errcode = 'P0001';
  end if;

  select count(distinct x), count(*)
    into v_unique_count, v_count
  from unnest(p_option_ids) as x;

  if v_unique_count <> v_count then
    raise exception 'Duplicate options are not allowed.' using errcode = '22023';
  end if;
  if not v_poll.allow_multiple and v_count <> 1 then
    raise exception 'Choose one option for this poll.' using errcode = '22023';
  end if;

  select count(*) into v_count
  from public.bmn_poll_options
  where poll_id = p_poll_id and id = any(p_option_ids);

  if v_count <> cardinality(p_option_ids) then
    raise exception 'An option does not belong to this poll.' using errcode = '22023';
  end if;

  delete from public.bmn_poll_votes
  where poll_id = p_poll_id and user_id = p_user_id;

  insert into public.bmn_poll_votes (poll_id, option_id, user_id)
  select p_poll_id, x, p_user_id from unnest(p_option_ids) as x;

  return jsonb_build_object('ok', true);
end;
$$;

-- Efficient poll summary: aggregate vote counts in Postgres rather than transferring every vote row.
create or replace function public.bmn_poll_summary(
  p_poll_id uuid,
  p_viewer_id uuid
) returns jsonb
language sql
security invoker
set search_path = pg_catalog, public
as $$
  with poll_row as (
    select id, creator_id, post_id, question, allow_multiple, status, closes_at, created_at
    from public.bmn_polls
    where id = p_poll_id and (status = 'active' or creator_id = p_viewer_id)
  ),
  option_rows as (
    select o.id, o.label, o.position, count(v.id)::bigint as votes
    from public.bmn_poll_options o
    left join public.bmn_poll_votes v on v.poll_id = o.poll_id and v.option_id = o.id
    where o.poll_id = p_poll_id
    group by o.id, o.label, o.position
  ),
  vote_rows as (
    select user_id, option_id from public.bmn_poll_votes where poll_id = p_poll_id
  )
  select jsonb_build_object(
    'id', p.id,
    'creator_id', p.creator_id,
    'post_id', p.post_id,
    'question', p.question,
    'allow_multiple', p.allow_multiple,
    'status', p.status,
    'closes_at', p.closes_at,
    'created_at', p.created_at,
    'options', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'position', o.position, 'votes', o.votes) order by o.position)
      from option_rows o
    ), '[]'::jsonb),
    'total_votes', (select count(distinct v.user_id) from vote_rows v),
    'my_votes', coalesce((select jsonb_agg(v.option_id) from vote_rows v where v.user_id = p_viewer_id), '[]'::jsonb)
  )
  from poll_row p;
$$;

-- Exposed tables always have RLS. Sensitive writes are performed only by the authenticated
-- Render API using its server-only service key; the browser receives no direct write grants.
alter table public.bmn_remote_features enable row level security;
alter table public.bmn_polls enable row level security;
alter table public.bmn_poll_options enable row level security;
alter table public.bmn_poll_votes enable row level security;
alter table public.bmn_close_friends enable row level security;
alter table public.bmn_collaboration_invites enable row level security;

revoke all on public.bmn_remote_features, public.bmn_polls, public.bmn_poll_options,
  public.bmn_poll_votes, public.bmn_close_friends, public.bmn_collaboration_invites
  from anon, authenticated;

grant select on public.bmn_polls, public.bmn_poll_options, public.bmn_close_friends to authenticated;
grant select on public.bmn_polls, public.bmn_poll_options to anon;
grant all on public.bmn_remote_features, public.bmn_polls, public.bmn_poll_options,
  public.bmn_poll_votes, public.bmn_close_friends, public.bmn_collaboration_invites to service_role;
revoke all on function public.bmn_cast_poll_vote(uuid, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.bmn_cast_poll_vote(uuid, uuid, uuid[]) to service_role;
revoke all on function public.bmn_poll_summary(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bmn_poll_summary(uuid, uuid) to service_role;

drop policy if exists bmn_polls_read_active_or_own on public.bmn_polls;
create policy bmn_polls_read_active_or_own on public.bmn_polls
  for select to anon, authenticated
  using (status = 'active' or creator_id = (select auth.uid()));

drop policy if exists bmn_poll_options_read_active_or_own on public.bmn_poll_options;
create policy bmn_poll_options_read_active_or_own on public.bmn_poll_options
  for select to anon, authenticated
  using (exists (
    select 1 from public.bmn_polls p
    where p.id = poll_id and (p.status = 'active' or p.creator_id = (select auth.uid()))
  ));

drop policy if exists bmn_close_friends_read_participants on public.bmn_close_friends;
create policy bmn_close_friends_read_participants on public.bmn_close_friends
  for select to authenticated
  using (owner_id = (select auth.uid()) or friend_id = (select auth.uid()));

-- Extend the allowed story audiences without changing existing rows.
alter table public.bmn_stories drop constraint if exists bmn_stories_audience_check;
alter table public.bmn_stories add constraint bmn_stories_audience_check
  check (audience = any (array['public'::text, 'followers'::text, 'private'::text, 'close_friends'::text]));

-- Extend existing story privacy so Close Friends audience is enforceable by the database.
drop policy if exists stories_select on public.bmn_stories;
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
      or (audience = 'close_friends' and exists (
        select 1 from public.bmn_close_friends cf
        where cf.owner_id = bmn_stories.user_id and cf.friend_id = (select auth.uid())
      ))
    )
  );

commit;
