-- Finding an album's logs matches titles without regard to case, which no
-- ordinary index can answer: every first visit to an album page compared all
-- 175,000 titles (about 0.4 s each time, and the database's heaviest query).
-- A trigram index answers ILIKE directly.
--
-- CONCURRENTLY keeps logging working while it builds, and can't run inside a
-- transaction: run the two statements one at a time.
-- Undo: DROP INDEX CONCURRENTLY public.user_albums_title_trgm_idx;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

CREATE INDEX CONCURRENTLY IF NOT EXISTS user_albums_title_trgm_idx
  ON public.user_albums USING gin (title extensions.gin_trgm_ops);
