-- Half ratings (7.5) on songs. Both columns were whole numbers, so saving a half
-- would fail, and the community totals were cast to whole numbers too.
-- Existing ratings keep their value. Run BEFORE the app update with halves goes out.
begin;

alter table public.song_reviews    alter column rating type numeric;
alter table public.song_re_listens alter column rating type numeric;

-- A function's return type can't be changed in place, so drop and recreate.
drop function public.song_community_ratings(text[]);
create function public.song_community_ratings(p_song_ids text[])
returns table(song_id text, rating_sum numeric, rating_count bigint)
language sql stable security definer set search_path to 'public'
as $$
  select sr.song_id, sum(sr.rating), count(*)
  from song_reviews sr
  where sr.song_id = any (p_song_ids[1:300])
    and sr.rating > 0
    and sr.user_id is distinct from auth.uid()
  group by sr.song_id;
$$;

drop function public.song_community_ratings_by_key(text[]);
create function public.song_community_ratings_by_key(p_keys text[])
returns table(song_key text, rating_sum numeric, rating_count bigint)
language sql stable security definer set search_path to 'public'
as $$
  select latest.song_key, sum(latest.rating), count(*)
  from (
    select distinct on (sr.user_id, sr.song_key)
      sr.song_key,
      coalesce(
        (select rl.rating from song_re_listens rl
          where rl.user_id = sr.user_id and rl.song_key = sr.song_key and rl.rating > 0
          order by rl.listened_at desc limit 1),
        sr.rating
      ) as rating
    from song_reviews sr
    where sr.song_key = any (p_keys[1:300])
      and sr.user_id is distinct from auth.uid()
    order by sr.user_id, sr.song_key, sr.listened_at desc
  ) latest
  where latest.rating > 0
  group by latest.song_key;
$$;

grant execute on function public.song_community_ratings(text[])        to anon, authenticated, service_role;
grant execute on function public.song_community_ratings_by_key(text[]) to anon, authenticated, service_role;

commit;
notify pgrst, 'reload schema';
