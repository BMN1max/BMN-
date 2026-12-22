-- B4: allow a server-verified BMN owner to remove any video-feed post.
-- The normal owner/author check is enforced by RLS, not by the client-side menu.
BEGIN;
DROP POLICY IF EXISTS "BMN owner can delete any post" ON public.posts;
CREATE POLICY "BMN owner can delete any post"
  ON public.posts
  FOR DELETE
  TO authenticated
  USING (public.is_bmn_owner());
COMMIT;
