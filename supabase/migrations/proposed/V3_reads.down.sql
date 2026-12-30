-- Rollback for V3_reads.sql. Removes ONLY the Reads tables and helper functions. Nothing else is touched.
DROP TABLE IF EXISTS public.reads_likes CASCADE;
DROP TABLE IF EXISTS public.reads_library CASCADE;
DROP TABLE IF EXISTS public.reads_chapters CASCADE;
DROP TABLE IF EXISTS public.reads_books CASCADE;
DROP FUNCTION IF EXISTS public.reads_like_counts(uuid[]);
DROP FUNCTION IF EXISTS public.reads_book_is_mine(uuid);
DROP FUNCTION IF EXISTS public.reads_book_is_published(uuid);
