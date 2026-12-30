-- =====================================================================
-- V3  Reads: authors publish books (cover, title, about, tags, chapters); readers browse by tag, read chapter by chapter,
--     keep a library with reading progress, like books. Offline copies are kept on the reader's phone by the app (no table needed).
-- STATUS: PROPOSED. Not run anywhere on your Supabase. Review first; apply only with approval.
-- DEPENDS ON  Nothing from V1 or V2. It only references auth.users (always present). Safe to apply before or after V1/V2.
-- WHAT IT DOES
--   * Only NEW tables: reads_books, reads_chapters, reads_library, reads_likes. It does not touch posts, profiles, messages or any existing table.
--   * RLS is ON for every table. Authors write only their own books and chapters. Drafts are visible only to their author.
--     Everyone signed in (and visitors who are not signed in) can read PUBLISHED books and PUBLISHED chapters of published books.
--     Library rows and likes: you see and change only your own (likes are counted through reads_like_counts()).
-- SAFE TO RERUN  Yes (IF NOT EXISTS / guarded).   ROLLBACK  V3_reads.down.sql
-- Nothing in the app uses these tables until this is applied; the Reads screens stay hidden until the tables exist.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.reads_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  about text CHECK (about IS NULL OR char_length(about) <= 2000),
  cover_url text,
  tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 8),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE INDEX IF NOT EXISTS reads_books_author_idx ON public.reads_books (author_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS reads_books_pub_idx ON public.reads_books (published_at DESC) WHERE status = 'published';
CREATE INDEX IF NOT EXISTS reads_books_tags_idx ON public.reads_books USING gin (tags);

CREATE TABLE IF NOT EXISTS public.reads_chapters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.reads_books(id) ON DELETE CASCADE,
  no integer NOT NULL CHECK (no >= 1),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 60000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (book_id, no)
);

CREATE TABLE IF NOT EXISTS public.reads_library (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES public.reads_books(id) ON DELETE CASCADE,
  last_no integer NOT NULL DEFAULT 1 CHECK (last_no >= 1),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book_id)
);

CREATE TABLE IF NOT EXISTS public.reads_likes (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES public.reads_books(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book_id)
);
CREATE INDEX IF NOT EXISTS reads_likes_book_idx ON public.reads_likes (book_id);

-- helper used by RLS: is this book published?  (SECURITY DEFINER so chapter/like policies do not depend on the reader's own access to reads_books)
CREATE OR REPLACE FUNCTION public.reads_book_is_published(b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM public.reads_books WHERE id = b AND status = 'published') $$;
CREATE OR REPLACE FUNCTION public.reads_book_is_mine(b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT EXISTS (SELECT 1 FROM public.reads_books WHERE id = b AND author_id = auth.uid()) $$;
-- like totals for published books
CREATE OR REPLACE FUNCTION public.reads_like_counts(ids uuid[]) RETURNS TABLE (book_id uuid, likes bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.book_id, count(*) FROM public.reads_likes l JOIN public.reads_books b ON b.id = l.book_id
  WHERE l.book_id = ANY (ids) AND b.status = 'published' GROUP BY l.book_id $$;
REVOKE ALL ON FUNCTION public.reads_book_is_published(uuid), public.reads_book_is_mine(uuid), public.reads_like_counts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.reads_book_is_published(uuid), public.reads_book_is_mine(uuid), public.reads_like_counts(uuid[]) TO anon, authenticated;

ALTER TABLE public.reads_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reads_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reads_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reads_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reads_books_read ON public.reads_books;
CREATE POLICY reads_books_read ON public.reads_books FOR SELECT USING (status = 'published' OR author_id = auth.uid());
DROP POLICY IF EXISTS reads_books_insert ON public.reads_books;
CREATE POLICY reads_books_insert ON public.reads_books FOR INSERT TO authenticated WITH CHECK (author_id = auth.uid());
DROP POLICY IF EXISTS reads_books_update ON public.reads_books;
CREATE POLICY reads_books_update ON public.reads_books FOR UPDATE TO authenticated USING (author_id = auth.uid()) WITH CHECK (author_id = auth.uid());
DROP POLICY IF EXISTS reads_books_delete ON public.reads_books;
CREATE POLICY reads_books_delete ON public.reads_books FOR DELETE TO authenticated USING (author_id = auth.uid());

DROP POLICY IF EXISTS reads_chapters_read ON public.reads_chapters;
CREATE POLICY reads_chapters_read ON public.reads_chapters FOR SELECT USING ((status = 'published' AND public.reads_book_is_published(book_id)) OR public.reads_book_is_mine(book_id));
DROP POLICY IF EXISTS reads_chapters_insert ON public.reads_chapters;
CREATE POLICY reads_chapters_insert ON public.reads_chapters FOR INSERT TO authenticated WITH CHECK (public.reads_book_is_mine(book_id));
DROP POLICY IF EXISTS reads_chapters_update ON public.reads_chapters;
CREATE POLICY reads_chapters_update ON public.reads_chapters FOR UPDATE TO authenticated USING (public.reads_book_is_mine(book_id)) WITH CHECK (public.reads_book_is_mine(book_id));
DROP POLICY IF EXISTS reads_chapters_delete ON public.reads_chapters;
CREATE POLICY reads_chapters_delete ON public.reads_chapters FOR DELETE TO authenticated USING (public.reads_book_is_mine(book_id));

DROP POLICY IF EXISTS reads_library_own ON public.reads_library;
CREATE POLICY reads_library_own ON public.reads_library FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.reads_book_is_published(book_id));
DROP POLICY IF EXISTS reads_likes_own ON public.reads_likes;
CREATE POLICY reads_likes_own ON public.reads_likes FOR ALL TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid() AND public.reads_book_is_published(book_id));

GRANT SELECT ON public.reads_books, public.reads_chapters TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reads_books, public.reads_chapters, public.reads_library, public.reads_likes TO authenticated;
