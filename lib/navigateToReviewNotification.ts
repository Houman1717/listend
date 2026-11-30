import { Router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { parseReviewTargetId, parseSongReviewTargetId } from '@/lib/reviewTargets';
import { openSongPage } from '@/lib/openSong';

/**
 * Notifications only store target_id (`{userId}_{spotifyId}`), so a bare
 * `id` param isn't enough for album-detail to reliably find the review —
 * older comments/likes can carry a spotify_id that no longer matches how
 * the album is keyed in the reviewer's own library. Fetching the real
 * title/artist/year lets album-detail's existing title+artist fallback
 * matching find the right album regardless of ID drift.
 */
export async function navigateToReviewNotification(
  router: Router,
  targetId: string,
  openComments: boolean,
  highlightCommentId?: string,
) {
  const song = parseSongReviewTargetId(targetId);
  if (song) return navigateToSongReview(router, song.userId, song.songKey, openComments, highlightCommentId);

  // Re-listen reviews are keyed `relisten_{userId}_{spotifyId}_{listenedAt}`,
  // so a plain split hands back userId "relisten" and the wrong album id.
  const parsed    = parseReviewTargetId(targetId);
  const userId    = parsed?.userId;
  const spotifyId = parsed?.spotifyId;

  let title: string | undefined;
  let artist: string | undefined;
  let year: string | undefined;
  let artworkUrl: string | undefined;

  let albumId = spotifyId;

  if (userId && spotifyId) {
    let { data } = await supabase
      .from('user_albums')
      .select('spotify_id, title, artist, year, artwork_url')
      .eq('user_id', userId)
      .eq('spotify_id', spotifyId)
      .maybeSingle();
    // Likes/comments made from album-detail's Friends row used to be keyed
    // `{userId}_{album_title_slug}` ("in_tension") instead of the catalog id.
    // `_` is ILIKE's single-char wildcard, so the slug still matches the title.
    // No shape check: slugs can be one word ("amnesiac") or keep punctuation
    // ("the_fall-off"), and a real catalog id never matches a title anyway.
    if (!data) {
      const { data: rows } = await supabase
        .from('user_albums')
        .select('spotify_id, title, artist, year, artwork_url')
        .eq('user_id', userId)
        .ilike('title', spotifyId)
        .limit(1);
      data = rows?.[0] ?? null;
    }
    if (data) {
      albumId    = data.spotify_id ?? spotifyId;
      title      = data.title      ?? undefined;
      artist     = data.artist     ?? undefined;
      year       = data.year ? String(data.year) : undefined;
      artworkUrl = data.artwork_url ?? undefined;
    }
  }

  router.push({
    pathname: '/album-detail',
    params: {
      id: albumId ?? '',
      title, artist, year, artworkUrl,
      reviewId: targetId,
      openComments: openComments ? '1' : undefined,
      highlightCommentId,
    },
  } as any);
}

/**
 * Song reviews are keyed by song key (title + artist), which covers every
 * version of the song — look up the reviewer's own log for an id and album to
 * open the Song page on, then let it open their review.
 */
async function navigateToSongReview(
  router: Router,
  userId: string,
  songKey: string,
  openComments: boolean,
  highlightCommentId?: string,
) {
  const cols = 'song_id, title, artist, album_id, album_title, artwork_url, duration_ms';
  let { data } = await supabase
    .from('song_reviews')
    .select(cols)
    .eq('user_id', userId)
    .eq('song_key', songKey)
    .order('listened_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  // Their first log may be gone while a re-listen remains.
  if (!data) {
    ({ data } = await supabase
      .from('song_re_listens')
      .select('song_id, title, artist, album_id, album_title, artwork_url')
      .eq('user_id', userId)
      .eq('song_key', songKey)
      .order('listened_at', { ascending: false })
      .limit(1)
      .maybeSingle() as any);
  }
  if (!data?.song_id) {
    console.warn('[navigateToReviewNotification] song review not found', songKey);
    return;
  }
  openSongPage(router, {
    id:         data.song_id,
    title:      data.title,
    artist:     data.artist,
    albumId:    data.album_id ?? undefined,
    albumTitle: data.album_title ?? undefined,
    artworkUrl: data.artwork_url ?? undefined,
    durationMs: (data as any).duration_ms ?? undefined,
  }, {
    reviewUser:         userId,
    openComments,
    highlightCommentId,
  });
}
