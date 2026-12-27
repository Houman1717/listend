// An album review's like/comment target_id comes in two shapes:
//
//   `{userId}_{spotifyId}`                            — the original log
//   `relisten_{userId}_{spotifyId}_{listenedAt}`      — a review written on a re-listen
//
// Song reviews have a third, kept apart from those (see songReviewTargetId):
//
//   `song_{userId}_{encodeURIComponent(songKey)}`
//
// Splitting on the first "_" therefore reads a re-listen's owner as the literal
// string "relisten". Written into a uuid column (likes.target_owner_id,
// notifications.user_id) Postgres rejects it with 22P02, and passed into
// `.in('user_id', …)` it rejects the whole batch — so one re-listen id used to
// take out a like, a notification, or an entire section. Parse through here.

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SONG_PREFIX = 'song_';

export type ReviewTarget = {
  targetId:   string;
  userId:     string;
  spotifyId:  string;
  /** Set only for re-listen reviews — identifies which re-listen was liked. */
  listenedAt: string | null;
};

/** Album reviews only — song review ids (`song_…`) come back null. */
export function parseReviewTargetId(targetId: string): ReviewTarget | null {
  if (targetId.startsWith(SONG_PREFIX)) return null;
  if (targetId.startsWith('relisten_')) {
    const rest       = targetId.slice('relisten_'.length);
    const userId     = rest.slice(0, 36);
    const tail       = rest.slice(37);
    const idx        = tail.indexOf('_');
    if (idx === -1) return null;
    const spotifyId  = tail.slice(0, idx);
    const listenedAt = tail.slice(idx + 1);
    if (!UUID_RE.test(userId) || !spotifyId || !listenedAt) return null;
    return { targetId, userId, spotifyId, listenedAt };
  }
  const idx = targetId.indexOf('_');
  if (idx === -1) return null;
  const userId    = targetId.slice(0, idx);
  const spotifyId = targetId.slice(idx + 1);
  if (!UUID_RE.test(userId) || !spotifyId) return null;
  return { targetId, userId, spotifyId, listenedAt: null };
}

/**
 * The id a review's likes and comments are kept under. Every listen of an album
 * by one person is the same review to a reader, so a re-listen's goes with the
 * original's. Song reviews are already keyed that way.
 */
export function canonicalReviewId(targetId: string): string {
  if (!targetId.startsWith('relisten_')) return targetId;
  const t = parseReviewTargetId(targetId);
  return t ? `${t.userId}_${t.spotifyId}` : targetId;
}

export const isSongReviewId = (targetId: string) => targetId.startsWith(SONG_PREFIX);

// ─── Song reviews ─────────────────────────────────────────────────────────────

export type SongReviewTarget = {
  targetId: string;
  userId:   string;
  /** lib/songReviews songKey() — the same for the single and album versions. */
  songKey:  string;
};

/**
 * Like/comment target id for one person's review of a song. Keyed by song key,
 * not Apple Music id, so it follows the review across the single and album
 * versions and across re-listens — the Song page shows one card per person.
 * The key is URI-encoded: song keys hold spaces, `|`, commas and quotes, and a
 * quote inside a `.in('target_id', …)` list breaks PostgREST's parsing.
 */
export function songReviewTargetId(userId: string, songKey: string): string {
  return `${SONG_PREFIX}${userId}_${encodeURIComponent(songKey)}`;
}

export function parseSongReviewTargetId(targetId: string): SongReviewTarget | null {
  if (!targetId.startsWith(SONG_PREFIX)) return null;
  const rest   = targetId.slice(SONG_PREFIX.length);
  const userId = rest.slice(0, 36);
  if (!UUID_RE.test(userId) || rest[36] !== '_') return null;
  let songKey: string;
  try { songKey = decodeURIComponent(rest.slice(37)); } catch { return null; }
  if (!songKey) return null;
  return { targetId, userId, songKey };
}

/** The uuid of the user who wrote the review (album or song), or null if the id is malformed. */
export function reviewOwnerId(targetId: string): string | null {
  return parseSongReviewTargetId(targetId)?.userId ?? parseReviewTargetId(targetId)?.userId ?? null;
}
