-- Rollback for P1_profile_cover.sql. Removes the cover column (cover files in storage are not touched).
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_cover_url_own_folder;
ALTER TABLE public.profiles DROP COLUMN IF EXISTS cover_url;
