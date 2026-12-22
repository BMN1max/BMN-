-- BMN Social Features v2 — proposed schema only; not applied to production.
begin;
insert into public.bmn_remote_features (feature_key,title,description,enabled) values
('anonymous_questions','Anonymous Questions','Let members receive questions without revealing the sender to the recipient.',false),
('profile_visitors','Profile Visitors','Show recent profile visitors only when both sides allow visibility.',false),
('post_scheduling','Post Scheduling','Queue posts for a scheduled publishing worker.',false),
('community_challenges','Community Challenges','Create challenges and track member participation.',false),
('post_translation','Post Translation','Store opt-in translated captions and text.',false),
('creator_milestones','Creator Milestones','Track verified creator milestones.',false),
('mutual_friends','Mutual Friends','Show shared follows between members.',false),
('creator_subscriptions','Creator Subscriptions','Support creator membership entitlements after payment-provider integration.',false),
('bmn_achievements','BMN Achievements','Award and display earned platform achievements.',false),
('profile_highlights','Profile Highlights','Pin selected posts to a profile highlight area.',false)
on conflict (feature_key) do nothing;

create table if not exists public.bmn_anonymous_questions (
 id uuid primary key default gen_random_uuid(),
 recipient_id uuid not null references auth.users(id) on delete cascade,
 sender_id uuid references auth.users(id) on delete set null,
 question text not null check (char_length(btrim(question)) between 1 and 1000),
 answer text check (answer is null or char_length(answer) <= 3000),
 status text not null default 'open' check (status in ('open','answered','hidden','deleted')),
 answered_at timestamptz, created_at timestamptz not null default now()
);
create index if not exists bmn_anon_questions_inbox_idx on public.bmn_anonymous_questions(recipient_id,status,created_at desc);

create table if not exists public.bmn_profile_visit_settings (
 user_id uuid primary key references auth.users(id) on delete cascade,
 show_visitors boolean not null default false,
 allow_visit_recording boolean not null default false,
 updated_at timestamptz not null default now()
);
create table if not exists public.bmn_profile_visits (
 profile_id uuid not null references auth.users(id) on delete cascade,
 visitor_id uuid not null references auth.users(id) on delete cascade,
 last_visited_at timestamptz not null default now(),
 visit_count integer not null default 1 check (visit_count > 0),
 primary key(profile_id,visitor_id), check(profile_id <> visitor_id)
);
create index if not exists bmn_profile_visits_recent_idx on public.bmn_profile_visits(profile_id,last_visited_at desc);

create table if not exists public.bmn_scheduled_posts (
 id uuid primary key default gen_random_uuid(),
 creator_id uuid not null references auth.users(id) on delete cascade,
 caption text not null default '' check (char_length(caption) <= 5000),
 media_ref text, media_type text check (media_type is null or media_type in ('image','video','text')),
 publish_at timestamptz not null, status text not null default 'scheduled' check (status in ('scheduled','publishing','published','failed','cancelled')),
 published_post_id uuid references public.posts(id) on delete set null,
 last_error text, attempts smallint not null default 0 check (attempts between 0 and 10),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (publish_at > created_at)
);
create index if not exists bmn_scheduled_posts_due_idx on public.bmn_scheduled_posts(status,publish_at) where status in ('scheduled','failed');

create table if not exists public.bmn_challenges (
 id uuid primary key default gen_random_uuid(),
 creator_id uuid not null references auth.users(id) on delete cascade,
 title text not null check (char_length(btrim(title)) between 3 and 100),
 description text not null default '' check (char_length(description) <= 2000),
 rules jsonb not null default '{}'::jsonb check(jsonb_typeof(rules)='object'),
 starts_at timestamptz not null, ends_at timestamptz not null,
 status text not null default 'draft' check(status in ('draft','active','completed','cancelled')),
 created_at timestamptz not null default now(), check(ends_at > starts_at)
);
create index if not exists bmn_challenges_active_idx on public.bmn_challenges(status,starts_at,ends_at);
create table if not exists public.bmn_challenge_entries (
 challenge_id uuid not null references public.bmn_challenges(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 post_id uuid references public.posts(id) on delete set null,
 status text not null default 'joined' check(status in ('joined','submitted','approved','rejected','withdrawn')),
 joined_at timestamptz not null default now(), submitted_at timestamptz,
 primary key(challenge_id,user_id)
);
create index if not exists bmn_challenge_entries_user_idx on public.bmn_challenge_entries(user_id,joined_at desc);

create table if not exists public.bmn_post_translations (
 id uuid primary key default gen_random_uuid(),
 post_id uuid not null references public.posts(id) on delete cascade,
 source_hash text not null, source_language text, target_language text not null,
 translated_caption text not null check(char_length(translated_caption) <= 10000),
 provider text, created_at timestamptz not null default now(),
 unique(post_id,source_hash,target_language)
);
create index if not exists bmn_post_translations_post_idx on public.bmn_post_translations(post_id,target_language);

create table if not exists public.bmn_creator_milestones (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 milestone_key text not null, title text not null check(char_length(title) between 2 and 100),
 achieved_value bigint not null default 0 check(achieved_value >= 0),
 achieved_at timestamptz not null default now(), verified boolean not null default false,
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 unique(user_id,milestone_key)
);
create index if not exists bmn_creator_milestones_user_idx on public.bmn_creator_milestones(user_id,achieved_at desc);

create table if not exists public.bmn_creator_subscription_tiers (
 id uuid primary key default gen_random_uuid(),
 creator_id uuid not null references auth.users(id) on delete cascade,
 name text not null check(char_length(name) between 2 and 60),
 description text not null default '' check(char_length(description) <= 500),
 price_minor integer not null check(price_minor > 0), currency text not null check(currency ~ '^[A-Z]{3}$'),
 interval text not null check(interval in ('month','year')),
 active boolean not null default false, created_at timestamptz not null default now(),
 unique(creator_id,name)
);
create table if not exists public.bmn_creator_subscriptions (
 id uuid primary key default gen_random_uuid(),
 creator_id uuid not null references auth.users(id) on delete cascade,
 subscriber_id uuid not null references auth.users(id) on delete cascade,
 tier_id uuid not null references public.bmn_creator_subscription_tiers(id) on delete restrict,
 provider text not null, provider_subscription_id text not null,
 status text not null check(status in ('pending','active','past_due','cancelled','expired','refunded')),
 current_period_end timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(creator_id <> subscriber_id), unique(provider,provider_subscription_id)
);
create index if not exists bmn_creator_subscriptions_creator_idx on public.bmn_creator_subscriptions(creator_id,status);
create index if not exists bmn_creator_subscriptions_subscriber_idx on public.bmn_creator_subscriptions(subscriber_id,status);

create table if not exists public.bmn_achievement_catalog (
 achievement_key text primary key, title text not null, description text not null default '',
 icon_key text not null, points integer not null default 0 check(points >= 0), active boolean not null default true
);
create table if not exists public.bmn_user_achievements (
 user_id uuid not null references auth.users(id) on delete cascade,
 achievement_key text not null references public.bmn_achievement_catalog(achievement_key) on delete restrict,
 awarded_at timestamptz not null default now(), source text not null default 'system',
 primary key(user_id,achievement_key)
);
create index if not exists bmn_user_achievements_recent_idx on public.bmn_user_achievements(user_id,awarded_at desc);

create table if not exists public.bmn_profile_highlights (
 user_id uuid not null references auth.users(id) on delete cascade,
 post_id uuid not null references public.posts(id) on delete cascade,
 position smallint not null check(position between 0 and 5),
 created_at timestamptz not null default now(),
 primary key(user_id,post_id), unique(user_id,position)
);

do $$ declare t text; begin
 foreach t in array array['bmn_anonymous_questions','bmn_profile_visit_settings','bmn_profile_visits','bmn_scheduled_posts','bmn_challenges','bmn_challenge_entries','bmn_post_translations','bmn_creator_milestones','bmn_creator_subscription_tiers','bmn_creator_subscriptions','bmn_achievement_catalog','bmn_user_achievements','bmn_profile_highlights'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon, authenticated',t);
  execute format('grant all on public.%I to service_role',t);
 end loop;
end $$;

commit;