-- Half ratings (7.5) on album re-listens. user_albums.rating is already numeric;
-- this one was integer, so saving a half on a re-listen would fail.
-- Existing ratings keep their value. Run BEFORE the app update with halves goes out.
alter table public.re_listens alter column rating type numeric;
