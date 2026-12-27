import { useEffect, useMemo, useState } from 'react';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { fetchUserSongReviews, type SongReview } from '@/lib/songReviews';
import { groupByArtist } from '@/lib/songGroups';
import { countRatings } from '@/lib/volume';

const TOP_ARTISTS   = 5;
const STANDOUTS     = 5;
// Favourites are one per album, so a big library has hundreds — show the latest.
const FAVOURITES    = 20;
// A track only counts as a standout when it beats its album by this much.
const STANDOUT_MIN_GAP = 2;

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

/** The numbers behind the song stats, for My Stats and Month / Year in Review. */
export function useSongStats({ userId, albums, within }: {
  /** Whose songs: null for your own (from context), else fetched once. */
  userId: string | null;
  /** The same user's album library, for "tracks vs their albums". */
  albums: LoggedAlbum[];
  /** Keep only songs logged in a period. */
  within?: (listenedAt: Date) => boolean;
}) {
  const { songReviews } = useSongReviews();
  const [otherSongs, setOtherSongs] = useState<SongReview[] | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetchUserSongReviews(userId).then(list => { if (!cancelled && list) setOtherSongs(list); });
    return () => { cancelled = true; };
  }, [userId]);

  const allSongs = userId ? (otherSongs ?? []) : songReviews;
  const songs = useMemo(
    () => (within ? allSongs.filter(s => within(new Date(s.listenedAt))) : allSongs),
    [allSongs, within],
  );

  const stats = useMemo(() => {
    const rated = songs.filter(s => s.rating > 0);
    const avg = rated.length > 0 ? rated.reduce((n, s) => n + s.rating, 0) / rated.length : 0;
    const favourites = songs.filter(s => s.isFavorite);
    const latestFavourites = [...favourites].sort((a, b) => b.listenedAt.localeCompare(a.listenedAt)).slice(0, FAVOURITES);
    const written = songs.filter(s => !!s.review).length;

    const distribution = countRatings(rated.map(s => s.rating));

    // Rated albums by id and by title+artist — same matching as songsMatchingAlbum,
    // since logging can canonicalise the album id the songs were saved under.
    const albumById = new Map<string, LoggedAlbum>();
    const albumByName = new Map<string, LoggedAlbum>();
    for (const a of albums) {
      if (effectiveRating(a) <= 0) continue;
      albumById.set(a.id, a);
      albumByName.set(`${norm(a.title)}|${norm(a.artist)}`, a);
    }
    const albumFor = (s: SongReview) =>
      (s.albumId ? albumById.get(s.albumId) : undefined) ??
      (s.albumTitle ? albumByName.get(`${norm(s.albumTitle)}|${norm(s.artist)}`) : undefined);

    // Each album counts once (its tracks' average vs its rating), so one album
    // with every track rated doesn't outweigh the rest.
    const tracksByAlbum = new Map<string, { album: LoggedAlbum; ratings: number[] }>();
    const standouts: { song: SongReview; albumRating: number; gap: number }[] = [];
    for (const s of rated) {
      const album = albumFor(s);
      if (!album) continue;
      const entry = tracksByAlbum.get(album.id);
      if (entry) entry.ratings.push(s.rating); else tracksByAlbum.set(album.id, { album, ratings: [s.rating] });
      const gap = s.rating - effectiveRating(album);
      if (gap >= STANDOUT_MIN_GAP) standouts.push({ song: s, albumRating: effectiveRating(album), gap });
    }
    const albumGaps = [...tracksByAlbum.values()].map(({ album, ratings }) =>
      ratings.reduce((n, r) => n + r, 0) / ratings.length - effectiveRating(album));
    const vsAlbums = albumGaps.length > 0 ? albumGaps.reduce((n, d) => n + d, 0) / albumGaps.length : null;
    standouts.sort((a, b) => b.gap - a.gap || b.song.rating - a.song.rating);

    const topArtists = groupByArtist(songs.filter(s => !!norm(s.artist)))
      .map(g => {
        const ratings = g.songs.map(s => s.rating).filter(r => r > 0);
        return { artist: g.artist, count: g.songs.length, sum: ratings.reduce((n, r) => n + r, 0), rated: ratings.length };
      })
      .sort((a, b) => b.count - a.count || (b.rated ? b.sum / b.rated : 0) - (a.rated ? a.sum / a.rated : 0))
      .slice(0, TOP_ARTISTS);

    return {
      ratedCount: rated.length, avg, favourites, latestFavourites, written, distribution,
      vsAlbums, vsAlbumsCount: albumGaps.length, standouts: standouts.slice(0, STANDOUTS), topArtists,
    };
  }, [songs, albums]);

  // The rating most songs get; a tie goes to the higher rating.
  const peak = stats.distribution.reduce((best, n, i) => (n >= stats.distribution[best] ? i : best), 0) + 1;
  // On the peak bar: a favourite with that rating if there is one, else the latest.
  const peakSongs = songs.filter(s => s.rating === peak);
  const peakSong = peakSongs.find(s => s.isFavorite && s.artworkUrl) ?? peakSongs.find(s => s.artworkUrl);

  return { songs, stats, peak, peakSong, loading: !!userId && !otherSongs };
}
