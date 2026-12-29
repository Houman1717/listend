import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/context/AuthContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { type AlbumTrack, fetchTracklist } from '@/lib/albumTracks';
import { songsAlbumId, songsMatchingAlbum } from '@/lib/songReviews';
import { supabase } from '@/lib/supabase';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { type CardColors, useOwnCardColors } from '@/components/share/ShareCards';
import {
  type FavoriteSong, MAX_CARD_TRACKS, type RatedTrack, ReviewCard, type ReviewCardAlbum, type ReviewCardPerson, reviewCardImages, TracklistCard,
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
  /** The full tracklist with your ratings, 0 where you haven't. Null until you've rated half of it. */
  tracks: RatedTrack[] | null;
  /** Your favourite song on it. */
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
    return f ? { title: f.title } : null;
  }, [mine]);

  const { tracks, hint } = useMemo(() => {
    let best: { rated: RatedTrack[]; done: number } | null = null;
    for (const list of lists) {
      if (list.length < 2 || list.length > MAX_CARD_TRACKS) continue;
      const rated = list.map(t => {
        const r = getSongReview({ id: t.id, title: t.title, artist: album.artist });
        return { id: t.id, title: t.title, rating: r?.rating ?? 0, isFavorite: !!r?.isFavorite };
      });
      const done = rated.filter(t => t.rating > 0).length;
      // The edition you've rated the most of.
      if (!best || done / rated.length > best.done / best.rated.length) best = { rated, done };
    }
    if (!best || !songsLoaded) return { tracks: null, hint: '' };
    const left = Math.ceil(best.rated.length / 2) - best.done;
    return left <= 0
      ? { tracks: best.rated, hint: '' }
      : { tracks: null, hint: `Rate ${left} more ${left === 1 ? 'song' : 'songs'} to share the tracklist` };
  }, [lists, getSongReview, songsLoaded, album.artist]);

  return { tracks, favorite, hint };
}

const FAVORITE_KEY = 'share_favorite_song';

/** Whether your favourite song goes on the image. On until you turn it off, then remembered on this phone. */
function useFavoriteChoice(visible: boolean): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  // Asked again each time it opens: it may have been changed from another review.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    AsyncStorage.getItem(FAVORITE_KEY).then(v => { if (!cancelled) setOn(v !== 'off'); }).catch(() => {});
    return () => { cancelled = true; };
  }, [visible]);
  return [on, next => {
    setOn(next);
    AsyncStorage.setItem(FAVORITE_KEY, next ? 'on' : 'off').catch(() => {});
  }];
}

const OPTIONS = [{ key: 'review', label: 'Review' }, { key: 'tracklist', label: 'Tracklist' }];

/**
 * Share sheet for one album review. On your own, your favourite song
 * goes under it unless you turn it off, and you can share the tracklist once you've rated half the songs.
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
  const [showFavorite, setShowFavorite] = useFavoriteChoice(visible);
  const [mode, setMode] = useState('review');
  useEffect(() => { if (visible) setMode('review'); }, [visible]);

  const person = reviewer?.person ?? ownPerson;
  const colors = reviewer?.colors ?? ownColors;
  const card = { album, rating, review: review ?? undefined, colors, person: person ?? { name: '' } };
  const showTracks = mode === 'tracklist' && !!tracks;

  return (
    <ShareCardSheet
      visible={visible}
      onClose={onClose}
      kind={!own ? 'review_other' : showTracks ? 'review_tracklist' : 'review'}
      images={reviewCardImages(album, person)}
      waiting={!person}
      options={tracks ? OPTIONS : undefined}
      selected={mode}
      onSelect={setMode}
      hint={own && !tracks ? hint : undefined}
      toggle={favorite ? { label: 'Show favourite song', icon: 'trophy', value: showFavorite, onChange: setShowFavorite, hidden: showTracks } : undefined}
      renderCard={() => (showTracks ? <TracklistCard {...card} tracks={tracks!} /> : <ReviewCard key={String(showFavorite)} {...card} favorite={showFavorite ? favorite : null} />)}
    />
  );
}
