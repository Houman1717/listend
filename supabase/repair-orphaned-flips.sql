-- Flips saved without a pool_id by app versions before July 2026 (an artwork
-- write raced the flip's own insert) are skipped by every page that lists flips.
-- Gives each back its pool_id, from other people's flips of the same album.
--   in their library          -> logged
--   not, with a later flip    -> stays pending (listed under "Not Listend")
--   not, and their last flip  -> didnt_listen, so it doesn't come back as the
--                                record waiting for them months later
with pool as (
  select distinct lower(album_title) t, lower(album_artist) a, pool_id from flip_records where pool_id is not null
  union select 'let it be', 'the replacements', 'flip-0536'
),
norm_albums as (
  select user_id,
    regexp_replace(regexp_replace(replace(lower(regexp_replace(title, '\s*[\(\[].*$', '')), '&', 'and'), '^the\s+', ''), '[^a-z0-9]', '', 'g') t,
    regexp_replace(regexp_replace(replace(lower(artist), '&', 'and'), '^the\s+', ''), '[^a-z0-9]', '', 'g') a
  from user_albums where user_id in (select user_id from flip_records where pool_id is null)
),
fix as (
  select f.id, p.pool_id,
    exists (
      select 1 from norm_albums u
      where u.user_id = f.user_id and u.t <> ''
        and u.t = regexp_replace(regexp_replace(replace(lower(regexp_replace(f.album_title, '\s*[\(\[].*$', '')), '&', 'and'), '^the\s+', ''), '[^a-z0-9]', '', 'g')
        and (u.a like '%' || k.a || '%' or k.a like '%' || u.a || '%')
    ) heard,
    exists (select 1 from flip_records n where n.user_id = f.user_id and n.flipped_at > f.flipped_at) later
  from flip_records f
  join pool p on p.t = lower(f.album_title) and p.a = lower(f.album_artist)
  cross join lateral (select regexp_replace(regexp_replace(replace(lower(f.album_artist), '&', 'and'), '^the\s+', ''), '[^a-z0-9]', '', 'g') a) k
  where f.pool_id is null
)
update flip_records f
set pool_id = fix.pool_id,
    status  = case when fix.heard then 'logged' when fix.later then 'pending' else 'didnt_listen' end
from fix where fix.id = f.id and f.pool_id is null;
