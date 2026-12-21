-- BMN Shop: PROPOSED migration. NOT applied anywhere. Apply only after your explicit approval (Supabase SQL editor or migration).
-- Additive and reversible (see 001_shop.down.sql). Touches no existing table. Writes go through the API with the service key only:
-- RLS is ON and there are no policies, so the public (anon/authenticated) keys can neither read nor write these tables directly.
begin;

create table if not exists public.shop_listings (
  id               uuid primary key default gen_random_uuid(),
  seller_id        uuid not null references auth.users(id) on delete cascade,
  title            text not null check (char_length(title) between 3 and 80),
  description      text not null default '' check (char_length(description) <= 1000),
  category         text not null,
  price            numeric(14,2) not null check (price >= 0 and price <= 1000000000),
  currency         text not null default 'NGN',
  link_url         text not null check (char_length(link_url) <= 500 and link_url like 'https://%'),
  link_type        text not null default 'website',
  image_key        text check (image_key is null or image_key ~ '^shop/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'),
  status           text not null default 'active' check (status in ('active', 'removed')),
  removal_reason   text,
  link_checked_at  timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists shop_listings_active_idx   on public.shop_listings (status, created_at desc);
create index if not exists shop_listings_category_idx on public.shop_listings (category, status, created_at desc);
create index if not exists shop_listings_seller_idx   on public.shop_listings (seller_id, created_at desc);
create index if not exists shop_listings_recheck_idx  on public.shop_listings (link_checked_at nulls first) where status = 'active';

create table if not exists public.shop_reports (
  listing_id   uuid not null references public.shop_listings(id) on delete cascade,
  reporter_id  uuid not null references auth.users(id) on delete cascade,
  reason       text not null default 'other',
  created_at   timestamptz not null default now(),
  primary key (listing_id, reporter_id)
);

create table if not exists public.shop_moderation_log (
  id          bigserial primary key,
  user_id     uuid references auth.users(id) on delete cascade,
  listing_id  uuid references public.shop_listings(id) on delete set null,
  decision    text not null check (decision in ('rejected', 'removed', 'allowed')),
  codes       text[] not null default '{}',
  severe      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists shop_moderation_log_user_idx on public.shop_moderation_log (user_id, created_at desc);

alter table public.shop_listings       enable row level security;
alter table public.shop_reports        enable row level security;
alter table public.shop_moderation_log enable row level security;
revoke all on public.shop_listings, public.shop_reports, public.shop_moderation_log from anon, authenticated;
revoke all on sequence public.shop_moderation_log_id_seq from anon, authenticated;

commit;
