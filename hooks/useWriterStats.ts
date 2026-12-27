import { useEffect, useMemo, useState } from 'react';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { parseReviewTargetId } from '@/lib/reviewTargets';
import { albumReviewText, countReviewWords } from '@/lib/albumReview';

// Likes received: one row per like, paged. 20 pages is 20k likes on one user's
// reviews — far past anything real, and it fails closed rather than part-way.
const LIKE_PAGES = 20;

export type WrittenReview = { album: LoggedAlbum; text: string; words: number };

export const fmtCount = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n);

/** The numbers behind the review stats, for My Stats and Month / Year in Review. */
export function useWriterStats({ userId, albums, within }: {
  /** Whose reviews: null for your own, else the profile being viewed. */
  userId: string | null;
  /** That same user's library — the reviews are read off these rows. */
  albums: LoggedAlbum[];
  /** Keep only albums logged in a period. */
  within?: (loggedAt: Date) => boolean;
}) {
  const { user } = useAuth();
  const ownerId = userId ?? user?.id ?? null;

  // null = not answered yet (or the query failed); the tile says so rather
  // than claiming zero likes on a library full of reviews.
  const [likes, setLikes] = useState<{ total: number; byAlbum: Record<string, number> } | null>(null);
  // Kept apart from `likes === null` so a failed query reads as "unknown" (—)
  // rather than sitting on the loading ellipsis for the rest of the session.
  const [likesFailed, setLikesFailed] = useState(false);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    setLikes(null);
    setLikesFailed(false);
    fetchAllRows<{ target_id: string }>(
      (from, to) => supabase
        .from('likes')
        .select('target_id')
        .eq('target_type', 'review')
        .eq('target_owner_id', ownerId)
        .range(from, to),
      LIKE_PAGES,
    ).then(rows => {
      if (cancelled) return;
      if (!rows) { setLikesFailed(true); return; }
      const byAlbum: Record<string, number> = {};
      for (const row of rows) {
        // Song review ids (`song_…`) parse to null — they still count toward
        // the total, they just have no album to pin a cover on.
        const parsed = parseReviewTargetId(row.target_id);
        if (parsed) byAlbum[parsed.spotifyId] = (byAlbum[parsed.spotifyId] ?? 0) + 1;
      }
      setLikes({ total: rows.length, byAlbum });
    });
    return () => { cancelled = true; };
  }, [ownerId]);

  // Albums logged in the period (all of them, all-time).
  const scoped = useMemo(
    () => (within ? albums.filter(a => within(new Date(a.dateLogged))) : albums),
    [albums, within],
  );

  const stats = useMemo(() => {
    const written: WrittenReview[] = [];
    for (const album of scoped) {
      const text = albumReviewText(album);
      if (!text) continue;
      written.push({ album, text, words: countReviewWords(text) });
    }
    const totalWords = written.reduce((n, r) => n + r.words, 0);
    const avgWords = written.length > 0 ? Math.round(totalWords / written.length) : 0;
    const longest = written.reduce<WrittenReview | null>(
      (best, r) => (best === null || r.words > best.words ? r : best), null);
    return { written, totalWords, avgWords, longest };
  }, [scoped]);

  // A like carries its own date, but a like arriving this month is usually on
  // a far older review — two different meanings for one number. The period
  // card therefore counts likes ON this period's reviews, never likes
  // received during it. Song-review likes have no album to place in a period,
  // so they only count on the all-time card.
  const likeTotal = useMemo(() => {
    if (!likes) return null;
    if (!within) return likes.total;
    return stats.written.reduce((n, r) => n + (likes.byAlbum[r.album.id] ?? 0), 0);
  }, [likes, within, stats.written]);

  // The review with the most likes on it. Ties go to the longer review, so the
  // same album doesn't jump around between renders.
  const mostLiked = useMemo(() => {
    if (!likes) return null;
    let best: { review: WrittenReview; count: number } | null = null;
    for (const r of stats.written) {
      const count = likes.byAlbum[r.album.id] ?? 0;
      if (count === 0) continue;
      if (!best || count > best.count || (count === best.count && r.words > best.review.words)) {
        best = { review: r, count };
      }
    }
    return best;
  }, [likes, stats.written]);

  return { scoped, stats, likeTotal, likesFailed, mostLiked };
}
