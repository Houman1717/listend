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
  MAX_CARD_TRACKS, type RatedTrack, ReviewCard, type ReviewCardAlbum, type ReviewCardPerson, reviewCardImages, TracklistCard,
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

/** Your ratings for every song on the album, in order. Null unless you've rated all of them. */
function useFullTracklist(album: ReviewCardAlbum, enabled: boolean): RatedTrack[] | null {
  const { songReviews, getSongReview } = useSongReviews();
  const mine = useMemo(
    () => (enabled ? songsMatchingAlbum(songReviews, album).filter(s => s.rating > 0) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, songReviews, album.id, album.title, album.artist],
  );
  // The songs may have been logged from another edition than the review.
  const other = songsAlbumId(mine, album.id);
  const ids = mine.length > 1 ? [...new Set([album.id, other])].filter(Boolean).join('|') : '';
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

  return useMemo(() => {
    for (const list of lists) {
      if (list.length < 2 || list.length > MAX_CARD_TRACKS) continue;
      const rated = list.map(t => {
        const r = getSongReview({ id: t.id, title: t.title, artist: album.artist });
        return { id: t.id, title: t.title, rating: r?.rating ?? 0, isFavorite: !!r?.isFavorite };
      });
      if (rated.every(t => t.rating > 0)) return rated;
    }
    return null;
  }, [lists, getSongReview, album.artist]);
}

const OPTIONS = [{ key: 'review', label: 'Review' }, { key: 'tracklist', label: 'Tracklist' }];

/**
 * Share sheet for one album review. On your own review of an album whose every
 * song you've rated, you can share the tracklist instead.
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
  const tracks = useFullTracklist(album, own);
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
      renderCard={() => (showTracks ? <TracklistCard {...card} tracks={tracks!} /> : <ReviewCard {...card} />)}
    />
  );
}
