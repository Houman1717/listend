import {
  View,
  Text,
  Pressable,
  Keyboard,
  StyleSheet,
} from 'react-native';
import { useEffect, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSongReviews } from '@/context/SongReviewsContext';
import { RateSongsPage, type SongsPageColors } from '@/components/RateSongsPage';
import type { SongMeta } from '@/lib/songReviews';
import { nearestHalf } from '@/lib/volume';
import { textOn } from '@/lib/coverColor';

// The optional "Rate the songs" row, which opens RateSongsPage (per-track rating,
// review and a favourite track), shared by Log Album and album-detail's edit mode. The
// draft lives in useTrackRatingsDraft; nothing is written until save().

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

export type AlbumTrack = { number: number; id: string; title: string; durationMs: number };

export type TrackAlbum = {
  id:          string;
  title:       string;
  artist:      string;
  artworkUrl?: string;
};

/**
 * `reListen`: the album is being re-listened, so the tracks start blank and
 * whatever you rate is saved as a new listen of that song — the first-listen
 * ratings are kept. `previous` holds each track's current rating for the
 * "last time" hint.
 */
export function useTrackRatingsDraft(
  album: TrackAlbum | null,
  preloadedTracks?: AlbumTrack[] | null,
  opts?: { reListen?: boolean },
) {
  const reListen = !!opts?.reListen;
  const { getSongReview, saveSongReview, addSongReListen, setFavoriteSong, songsLoaded } = useSongReviews();
  const [previous,      setPrevious]      = useState<Record<string, number>>({});
  const [open,          setOpen]          = useState(false);
  const [fetched,       setFetched]       = useState<AlbumTrack[] | null>(null);
  const [failed,        setFailed]        = useState(false);
  const [ratings,       setRatings]       = useState<Record<string, number>>({});
  const [reviews,       setReviews]       = useState<Record<string, string>>({});
  const [favoriteId,    setFavoriteId]    = useState<string | null>(null);
  const [seededFor,     setSeededFor]     = useState<AlbumTrack[] | null>(null);

  const tracks = preloadedTracks && preloadedTracks.length > 0 ? preloadedTracks : fetched;

  // Fetch the tracklist the first time the section opens (unless the caller
  // already has it).
  useEffect(() => {
    if (!open || tracks || !album?.id) return;
    let cancelled = false;
    setFailed(false);
    fetch(`${API_URL}/catalog/album/${album.id}/tracks`)
      .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
      .then((data: AlbumTrack[]) => { if (!cancelled) setFetched(data); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [open, !!tracks, album?.id]);

  /** Re-seed the draft from what's saved (on open, and to discard edits). */
  function reset(list: AlbumTrack[] | null = tracks) {
    if (!list) return;
    const r: Record<string, number> = {};
    const rv: Record<string, string> = {};
    const prev: Record<string, number> = {};
    let fav: string | null = null;
    for (const t of list) {
      const saved = getSongReview(meta(t));
      if (saved?.isFavorite) fav = t.id;
      if (reListen) {
        if (saved && saved.rating > 0) prev[t.id] = saved.rating;
        continue;
      }
      if (saved) r[t.id] = saved.rating;
      if (saved?.review) rv[t.id] = saved.review;
    }
    setPrevious(prev);
    setRatings(r);
    setReviews(rv);
    setFavoriteId(fav);
    setSeededFor(list);
  }

  // Seed only once the user's saved song ratings are loaded — seeding from an
  // empty list would make save() see every saved rating as "changed to 0".
  useEffect(() => {
    if (tracks && songsLoaded && seededFor !== tracks) reset(tracks);
  }, [tracks, songsLoaded]);

  const ready = !!tracks && seededFor === tracks;

  function meta(t: AlbumTrack): SongMeta {
    return {
      id:         t.id,
      title:      t.title,
      artist:     album!.artist,
      albumId:    album!.id,
      albumTitle: album!.title,
      artworkUrl: album!.artworkUrl || undefined,
      durationMs: t.durationMs,
    };
  }

  /**
   * Saves only the tracks the user actually touched: a changed rating or
   * review, or a new favourite. Untouched tracks are never logged as listened.
   * In re-listen mode a rated/reviewed track gets a new listen dated
   * `listenedAt` (a track never logged before is logged as its first listen).
   * Returns false if any write failed.
   */
  async function save(listenedAt?: Date): Promise<boolean> {
    if (!tracks || !album || seededFor !== tracks) return true;
    const writes: Promise<boolean>[] = [];
    for (const t of tracks) {
      const existing   = getSongReview(meta(t));
      const next       = ratings[t.id] ?? 0;
      const nextReview = (reviews[t.id] ?? '').trim();
      if (reListen) {
        if (next > 0 || nextReview.length > 0) {
          writes.push(existing
            ? addSongReListen({ song: meta(t), rating: next, review: nextReview, listenedAt })
            : saveSongReview({ song: meta(t), rating: next, review: nextReview }));
        }
        continue;
      }
      const changed = existing
        ? existing.rating !== next || (existing.review ?? '') !== nextReview
        : next > 0 || nextReview.length > 0;
      if (changed) writes.push(saveSongReview({ song: meta(t), rating: next, review: nextReview }));
    }
    const results = await Promise.all(writes);
    const prevFav = tracks.find(t => getSongReview(meta(t))?.isFavorite)?.id ?? null;
    if (favoriteId !== prevFav) {
      const target = tracks.find(x => x.id === (favoriteId ?? prevFav));
      if (target) results.push(await setFavoriteSong(meta(target), !!favoriteId));
    }
    return results.every(Boolean);
  }

  return {
    reListen, previous,
    open, setOpen, tracks, failed, ready,
    ratings, setRatings, reviews, setReviews,
    favoriteId, setFavoriteId, album,
    reset, save,
  };
}

export type TrackRatingsDraft = ReturnType<typeof useTrackRatingsDraft>;

// Songs rated before their average says anything about the album.
const SUGGEST_MIN = 3;

export function TrackRatingsEditor({ draft, isDark, colors, pageColors, accent, offColor, albumRating, onUseRating }: {
  draft:  TrackRatingsDraft;
  isDark: boolean;
  /** The row and card here. */
  colors: { text: string; subtext: string; surface: string };
  /** The songs' own page. */
  pageColors: SongsPageColors;
  accent: string;
  offColor?: string;
  /** The album's rating so far, and how to set it: the songs' average is offered, never filled in. */
  albumRating: number;
  onUseRating: (rating: number) => void;
}) {
  const { tracks, ready } = draft;

  const rated     = ready ? tracks!.map(t => draft.ratings[t.id] ?? 0).filter(r => r > 0) : [];
  const average   = rated.length > 0 ? rated.reduce((a, b) => a + b, 0) / rated.length : null;
  const suggested = average !== null && rated.length >= Math.min(SUGGEST_MIN, tracks!.length) ? nearestHalf(average) : null;

  return (
    <View style={s.wrap}>
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [s.toggle, { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 }]}
        onPress={() => { Keyboard.dismiss(); draft.setOpen(true); }}>
        <FontAwesome name="list-ol" size={15} color={accent} />
        <Text style={[s.toggleText, { color: colors.text }]}>
          {draft.reListen ? 'Re-rate the songs' : 'Rate the songs'}
        </Text>
        {!!tracks?.length && (
          <Text style={[s.toggleCount, { color: colors.subtext }]}>
            {rated.length > 0 ? `${rated.length} of ${tracks.length} rated` : `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}`}
          </Text>
        )}
        <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
      </Pressable>

      {suggested !== null && (
        <View style={[s.suggest, { backgroundColor: colors.surface }]}>
          <Text style={[s.suggestTitle, { color: colors.text }]}>Your songs average {average!.toFixed(1)}</Text>
          {albumRating === suggested ? (
            <View style={s.suggestDone}>
              <FontAwesome name="check" size={12} color={accent} />
              <Text style={[s.suggestDoneText, { color: accent }]}>Album rated {suggested}</Text>
            </View>
          ) : (
            <Pressable
              onPress={() => onUseRating(suggested)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Rate the album ${suggested}`}
              style={({ pressed }) => [s.suggestBtn, { backgroundColor: accent, opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[s.suggestBtnText, { color: textOn(accent) }]}>Use {suggested}</Text>
            </Pressable>
          )}
        </View>
      )}

      <RateSongsPage
        draft={draft}
        colors={pageColors}
        accent={accent}
        offColor={offColor}
        isDark={isDark}
        average={average}
        ratedCount={rated.length}
      />
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { width: '100%' },
  toggle: { marginTop: 10, width: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingHorizontal: 16, borderRadius: 20 },
  toggleText: { flex: 1, fontSize: 16, fontWeight: '700' },
  toggleCount: { fontSize: 14, fontWeight: '600' },
  suggest: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, minHeight: 56, paddingVertical: 10, paddingHorizontal: 16, borderRadius: 20 },
  suggestTitle: { flex: 1, fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  suggestBtn: { height: 34, borderRadius: 17, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  suggestBtnText: { fontSize: 14, fontWeight: '800' },
  suggestDone: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suggestDoneText: { fontSize: 14, fontWeight: '700' },
});
