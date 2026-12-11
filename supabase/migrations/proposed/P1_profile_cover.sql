-- =====================================================================
-- P1  Profile cover image
-- STATUS: PROPOSED. Not run anywhere. Review first; apply only with approval.
-- PURPOSE  One optional cover picture per profile, separate from avatar_url.
-- WHAT IT DOES
--   Adds ONE nullable column to public.profiles. Nothing else is touched:
--   no new table, no policy change, no trigger, no data change, no realtime change.
-- STORAGE  The file itself is NOT in the database. The column holds the object path in the existing private
--          "community-media" bucket, exactly like avatar_url (for example <user-id>/covers/1733000000000-ab12c.jpg).
--          The existing storage policies already limit uploads / deletes to the owner's own folder.
-- SECURITY Existing profile RLS applies unchanged: everyone can read profiles, a user can only UPDATE their own row
--          (id = auth.uid()), so nobody can set or remove another user's cover.
--          The CHECK below also forces the stored path to live inside the row owner's own folder, so a cover can never
--          point at someone else's files.
-- SAFE TO RERUN  Yes (IF NOT EXISTS / guarded).   ROLLBACK  P1_profile_cover.down.sql
-- BEFORE IT IS APPLIED  The app detects that the column is missing and shows a clear "needs a database update" note
--          in Edit profile instead of a broken upload button. Existing profiles and avatars are unaffected either way.
-- =====================================================================

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_cover_url_own_folder' AND conrelid = 'public.profiles'::regclass) THEN
    ALTER TABLE public.profiles ADD CONSTRAINT profiles_cover_url_own_folder
      CHECK (cover_url IS NULL OR (char_length(cover_url) <= 300 AND cover_url LIKE (id::text || '/covers/%')));
  END IF;
END $$;

COMMENT ON COLUMN public.profiles.cover_url IS 'Optional profile cover: object path in the community-media bucket, always <profile id>/covers/<file>. NULL = generated cover.';
