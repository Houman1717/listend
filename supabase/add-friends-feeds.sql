-- One request each for Home's Friends Recent Listend and Friends Recent Activity.
--
-- The app used to send every friend's id in the address, which the API refuses
-- at about 420 friends, and each query read all of those friends' rows (4 s for
-- someone with 369 friends) while checking privacy on every one.
--
-- SECURITY DEFINER skips that per-row check. It's safe because both functions
-- work out the friends themselves from auth.uid(): a friend is someone the
-- caller follows, and can_view_user() is always true for those.
--
-- Run before publishing an app version that calls these. Safe to re-run.

-- Newest first per person, so 30 rows never means reading a whole library.
CREATE INDEX IF NOT EXISTS user_albums_user_listened_idx
  ON public.user_albums (user_id, listened_at DESC) INCLUDE (id)
  WHERE rating IS NOT NULL AND listened_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS top5_changes_user_changed_idx
  ON public.top5_changes (user_id, changed_at DESC) INCLUDE (id);
CREATE INDEX IF NOT EXISTS want_to_listen_user_created_idx
  ON public.want_to_listen (user_id, created_at DESC) INCLUDE (id);

CREATE OR REPLACE FUNCTION public.friends_recent_listens()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH f AS MATERIALIZED (
    SELECT a.following_id AS id
    FROM public.follows a
    JOIN public.follows b ON b.follower_id = a.following_id AND b.following_id = a.follower_id
    WHERE a.follower_id = auth.uid()
  ),
  albums AS MATERIALIZED (
    SELECT u.user_id, u.spotify_id, u.title, u.artist, u.year, u.artwork_url, u.rating, u.review, u.listened_at
    FROM (
      SELECT x.id FROM f CROSS JOIN LATERAL (
        SELECT ua.id, ua.listened_at FROM public.user_albums ua
        WHERE ua.user_id = f.id AND ua.rating IS NOT NULL AND ua.listened_at IS NOT NULL
        ORDER BY ua.listened_at DESC LIMIT 30
      ) x ORDER BY x.listened_at DESC LIMIT 30
    ) newest
    JOIN public.user_albums u ON u.id = newest.id
  ),
  again AS MATERIALIZED (
    SELECT r.user_id, r.spotify_id, r.title, r.artist, r.artwork_url, r.rating, r.review, r.listened_at
    FROM public.re_listens r WHERE r.user_id IN (SELECT id FROM f)
    ORDER BY r.listened_at DESC LIMIT 30
  )
  SELECT jsonb_build_object(
    'albums',    (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.listened_at DESC), '[]') FROM albums a),
    'reListens', (SELECT coalesce(jsonb_agg(to_jsonb(g) ORDER BY g.listened_at DESC), '[]') FROM again g),
    'profiles',  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_pro', p.is_pro)), '[]')
                  FROM public.profiles p
                  WHERE p.id IN (SELECT user_id FROM albums UNION SELECT user_id FROM again))
  );
$$;

-- The app keeps the newest 30 things. Kinds that show one row as one thing never
-- need more than 30; Top 5 changes and song reviews fold together, so they do.
CREATE OR REPLACE FUNCTION public.friends_recent_activity()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH f AS MATERIALIZED (
    SELECT a.following_id AS id
    FROM public.follows a
    JOIN public.follows b ON b.follower_id = a.following_id AND b.following_id = a.follower_id
    WHERE a.follower_id = auth.uid()
  ),
  top5 AS MATERIALIZED (
    SELECT t.id, t.user_id, t.category, t.item_id, t.item_name, t.item_image_url, t.position, t.changed_at
    FROM (
      SELECT x.id FROM f CROSS JOIN LATERAL (
        SELECT c.id, c.changed_at FROM public.top5_changes c
        WHERE c.user_id = f.id ORDER BY c.changed_at DESC LIMIT 200
      ) x ORDER BY x.changed_at DESC LIMIT 200
    ) newest
    JOIN public.top5_changes t ON t.id = newest.id
  ),
  -- A Top 5 change only carries the name; the artist is in the Top 5 itself.
  artists AS MATERIALIZED (
    SELECT DISTINCT ON (x->>'id') x->>'id' AS item_id, x->>'artist' AS artist
    FROM public.profiles p
    CROSS JOIN LATERAL (VALUES (p.top_albums), (p.top_songs)) l(list)
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l.list) = 'array' THEN l.list ELSE '[]' END) x
    WHERE p.id IN (SELECT id FROM f) AND coalesce(x->>'artist', '') <> ''
      AND x->>'id' IN (SELECT item_id FROM top5)
  ),
  liked_artists AS MATERIALIZED (
    SELECT l.user_id, l.artist_id, l.name, l.artwork_url, l.created_at
    FROM public.liked_artists l WHERE l.user_id IN (SELECT id FROM f)
    ORDER BY l.created_at DESC LIMIT 30
  ),
  liked_playlists AS MATERIALIZED (
    SELECT l.user_id, l.target_id, l.created_at
    FROM public.likes l
    WHERE l.user_id IN (SELECT id FROM f) AND l.target_type = 'playlist' AND l.target_id NOT ILIKE 'featured:%'
      -- A song playlist that's gone, or that the caller can't see, isn't shown.
      AND (l.target_id NOT LIKE 'song:%' OR EXISTS (
        SELECT 1 FROM public.song_playlists s
        WHERE s.id::text = substr(l.target_id, 6) AND (s.user_id = auth.uid() OR public.can_view_user(s.user_id))))
    ORDER BY l.created_at DESC LIMIT 30
  ),
  playlists AS MATERIALIZED (
    SELECT p.id, p.user_id, p.name, p.created_at,
           (SELECT count(*) FROM public.playlist_albums a WHERE a.playlist_id = p.id) AS albums
    FROM public.playlists p WHERE p.user_id IN (SELECT id FROM f)
    ORDER BY p.created_at DESC LIMIT 30
  ),
  song_playlists AS MATERIALIZED (
    SELECT s.id, s.user_id, s.created_at
    FROM public.song_playlists s WHERE s.user_id IN (SELECT id FROM f)
    ORDER BY s.created_at DESC LIMIT 30
  ),
  want AS MATERIALIZED (
    SELECT w.user_id, w.spotify_id, w.title, w.artist, w.artwork_url, w.created_at
    FROM (
      SELECT x.id FROM f CROSS JOIN LATERAL (
        SELECT c.id, c.created_at FROM public.want_to_listen c
        WHERE c.user_id = f.id ORDER BY c.created_at DESC LIMIT 30
      ) x ORDER BY x.created_at DESC LIMIT 30
    ) newest
    JOIN public.want_to_listen w ON w.id = newest.id
  ),
  flips AS MATERIALIZED (
    SELECT r.id, r.user_id, r.pool_id, r.album_title, r.album_artist, r.album_year, r.artwork_url, r.flipped_at
    FROM public.flip_records r WHERE r.user_id IN (SELECT id FROM f)
    ORDER BY r.flipped_at DESC LIMIT 30
  ),
  songs AS MATERIALIZED (
    SELECT s.user_id, s.song_id, s.title, s.artist, s.album_id, s.album_title, s.artwork_url, s.duration_ms, s.rating, s.review, s.is_favorite, s.listened_at
    FROM public.song_reviews s WHERE s.user_id IN (SELECT id FROM f) AND s.review <> ''
    ORDER BY s.listened_at DESC LIMIT 200
  ),
  songs_again AS MATERIALIZED (
    SELECT s.user_id, s.id, s.song_id, s.song_key, s.title, s.artist, s.album_id, s.album_title, s.artwork_url, s.rating, s.review, s.listened_at
    FROM public.song_re_listens s WHERE s.user_id IN (SELECT id FROM f) AND s.review <> ''
    ORDER BY s.listened_at DESC LIMIT 100
  ),
  people AS (
    SELECT user_id FROM top5 UNION SELECT user_id FROM liked_artists UNION SELECT user_id FROM liked_playlists
    UNION SELECT user_id FROM playlists UNION SELECT user_id FROM song_playlists UNION SELECT user_id FROM want
    UNION SELECT user_id FROM flips UNION SELECT user_id FROM songs UNION SELECT user_id FROM songs_again
  )
  SELECT jsonb_build_object(
    'top5',           (SELECT coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('item_artist', ar.artist) ORDER BY t.changed_at DESC), '[]') FROM top5 t LEFT JOIN artists ar ON ar.item_id = t.item_id),
    'likedArtists',   (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM liked_artists x),
    'likedPlaylists', (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM liked_playlists x),
    'playlists',      (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM playlists x),
    'songPlaylists',  (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM song_playlists x),
    'wantToListen',   (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM want x),
    'flips',          (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM flips x),
    'songReviews',    (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM songs x),
    'songReListens',  (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM songs_again x),
    'profiles',       (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'display_name', p.display_name, 'avatar_url', p.avatar_url, 'is_pro', p.is_pro)), '[]')
                       FROM public.profiles p WHERE p.id IN (SELECT user_id FROM people))
  );
$$;

REVOKE ALL ON FUNCTION public.friends_recent_listens(), public.friends_recent_activity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.friends_recent_listens(), public.friends_recent_activity() TO authenticated;

-- To undo:
--   DROP FUNCTION public.friends_recent_listens(), public.friends_recent_activity();
--   DROP INDEX public.user_albums_user_listened_idx, public.top5_changes_user_changed_idx, public.want_to_listen_user_created_idx;
