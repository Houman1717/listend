import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { type AlbumTrack, fetchTracklist } from '@/lib/albumTracks';
import { songsAlbumId, songsMatchingAlbum } from '@/lib/songReviews';
import { supabase } from '@/lib/supabase';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { type CardColors, useOwnCardColors } from '@/components/share/ShareCards';
import {
  FavoriteCard, type FavoriteSong, MAX_CARD_TRACKS, type RatedTrack, ReviewCard, type ReviewCardAlbum, type ReviewCardPerson, reviewCardImages, TracklistCard,
} from '@/components/share/ReviewCards';

type ProfileRow = { username?: string | null; display_name?: string | null; avatar_url?: string | null };

export function cardPerson(p: ProfileRow | null, userId: string): ReviewCardPerson {
  return {
    name: nameOrHandle(p?.display_name, p?.username, userId, 'Listend member'),
    handle: handleText(p?.username, userId),
    avatarUrl: p?.avatar_url,
  };
}

/** You, as you'll look on the card. Null until loaded; asked for again each time in case you changed it. */
function useOwnPerson(enabled: boolean): ReviewCardPerson | null {
  const { user } = useAuth();
  const [person, setPerson] = useState<ReviewCardPerson | null>(null);
  useEffect(() => {
    if (!enabled || !user?.id) return;
    let cancelled = false;
    const show = (p: ProfileRow | null) => { if (!cancelled) setPerson(prev => (p || !prev ? cardPerson(p, user.id) : prev)); };
    // Offline or slow, the card still opens, just without the name.
    const giveUp = setTimeout(() => show(null), 5000);
    supabase.from('profiles').select('username, display_name, avatar_url').eq('id', user.id).maybeSingle()
      .then(({ data }) => { clearTimeout(giveUp); show(data as ProfileRow | null); });
    return () => { cancelled = true; clearTimeout(giveUp); };
  }, [enabled, user?.id]);
  return person;
}

type AlbumSongs = {
  /** Your ratings for every song on the album, in order. Null unless you've rated all of them. */
  tracks: RatedTrack[] | null;
  /** Your favourite song on it, rated or not. */
  favorite: FavoriteSong | null;
  /** What's left to rate before the tracklist can be shared. */
  hint: string;
};

function useAlbumSongs(album: ReviewCardAlbum, enabled: boolean, visible: boolean): AlbumSongs {
  const { songReviews, songsLoaded, getSongReview } = useSongReviews();
  const mine = useMemo(
    () => (enabled ? songsMatchingAlbum(songReviews, album) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, songReviews, album.id, album.title, album.artist],
  );
  // The songs may have been logged from another edition than the review.
  const other = songsAlbumId(mine, album.id);
  // Ready early when there may be a tracklist to share; otherwise only once opened, for the hint.
  const wanted = enabled && (visible || mine.filter(s => s.rating > 0).length > 1);
  const ids = wanted ? [...new Set([album.id, other])].filter(Boolean).join('|') : '';
  const [lists, setLists] = useState<AlbumTrack[][]>([]);
  useEffect(() => {
    setLists([]);
    if (!ids) return;
    let cancelled = false;
    Promise.all(ids.split('|').map(fetchTracklist)).then(all => {
      if (!cancelled) setLists(all.filter((l): l is AlbumTrack[] => !!l));
    });
    return () => { cancelled = true; };
  }, [ids]);

  const favorite = useMemo(() => {
    const f = mine.find(s => s.isFavorite);
    return f ? { title: f.title, artist: f.artist, rating: f.rating, review: f.review } : null;
  }, [mine]);

  const { tracks, hint } = useMemo(() => {
    let best: { done: number; total: number } | null = null;
    for (const list of lists) {
      if (list.length < 2 || list.length > MAX_CARD_TRACKS) continue;
      const rated = list.map(t => {
        const r = getSongReview({ id: t.id, title: t.title, artist: album.artist });
        return { id: t.id, title: t.title, rating: r?.rating ?? 0, isFavorite: !!r?.isFavorite };
      });
      const done = rated.filter(t => t.rating > 0).length;
      if (done === rated.length) return { tracks: rated, hint: '' };
      if (!best || done > best.done) best = { done, total: rated.length };
    }
    return {
      tracks: null,
      hint: best && songsLoaded ? `Rate all ${best.total} songs to share the tracklist${best.done ? ` (${best.done} done)` : ''}` : '',
    };
  }, [lists, getSongReview, songsLoaded, album.artist]);

  return { tracks, favorite, hint };
}

/**
 * Share sheet for one album review. On your own, you can share your favourite
 * song instead, or the tracklist once you've rated every song.
 */
export function ReviewShareSheet({ visible, onClose, album, rating, review, reviewer }: {
  visible: boolean;
  onClose: () => void;
  album: ReviewCardAlbum;
  rating: number;
  review?: string | null;
  /** Someone else's review: credited to them, in their colours. Left out for your own. */
  reviewer?: { person: ReviewCardPerson; colors: CardColors };
}) {
  const own = !reviewer;
  const ownColors = useOwnCardColors();
  const ownPerson = useOwnPerson(own && visible);
  const { tracks, favorite, hint } = useAlbumSongs(album, own, visible);
  const [mode, setMode] = useState('review');
  useEffect(() => { if (visible) setMode('review'); }, [visible]);

  const person = reviewer?.person ?? ownPerson;
  const colors = reviewer?.colors ?? ownColors;
  const card = { album, rating, review: review ?? undefined, colors, person: person ?? { name: '' } };
  const showTracks = mode === 'tracklist' && !!tracks;
  const showFavorite = mode === 'favorite' && !!favorite;
  const options = [
    { key: 'review', label: 'Review' },
    ...(favorite ? [{ key: 'favorite', label: 'Favourite' }] : []),
    ...(tracks ? [{ key: 'tracklist', label: 'Tracklist' }] : []),
  ];

  return (
    <ShareCardSheet
      visible={visible}
      onClose={onClose}
      kind={!own ? 'review_other' : showTracks ? 'review_tracklist' : showFavorite ? 'review_favorite' : 'review'}
      images={reviewCardImages(album, person)}
      waiting={!person}
      options={options}
      selected={mode}
      onSelect={setMode}
      hint={own && !tracks ? hint : undefined}
      renderCard={() => (
        showTracks ? <TracklistCard {...card} tracks={tracks!} />
          : showFavorite ? <FavoriteCard {...card} song={favorite!} />
            : <ReviewCard {...card} />
      )}
    />
  );
}
