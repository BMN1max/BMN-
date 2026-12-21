-- Rollback for 001_shop.up.sql. Deletes every Shop listing, report and moderation record. Only run it if you mean to.
begin;
drop table if exists public.shop_moderation_log;
drop table if exists public.shop_reports;
drop table if exists public.shop_listings;
commit;
