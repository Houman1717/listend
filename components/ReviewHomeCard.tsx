import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { capture } from '@/lib/analytics';
import { HomeCard } from '@/components/HomeCard';
import { useAppColors } from '@/hooks/useAppColors';
import { useCoverColors } from '@/hooks/useCoverColors';

// Past this many albums they know how logging works; no reviews is a choice.
const MAX_ALBUMS = 20;

const dismissKey = (uid: string) => `reviewHomeCardDismissed:${uid}`;

/**
 * Home card for people who have just started logging and never written a review.
 * The onboarding grid logs with a tap and doesn't mention reviews, so this asks
 * about their best-rated album and opens it on the normal editor. Goes away
 * once any review is written, or for good after the ✕.
 */
export function ReviewHomeCard({ onVisibleChange }: {
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const router = useRouter();
  const { user } = useAuth();
  const { loggedAlbums, isRemoteLoaded } = useAlbums();
  // null = still reading storage; don't flash the card in before we know
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    setDismissed(null);
    if (!user?.id) return;
    let cancelled = false;
    AsyncStorage.getItem(dismissKey(user.id))
      .then(v => { if (!cancelled) setDismissed(!!v); })
      .catch(() => { if (!cancelled) setDismissed(false); });
    return () => { cancelled = true; };
  }, [user?.id]);

  const album = useMemo(() => {
    if (!loggedAlbums.length || loggedAlbums.length > MAX_ALBUMS) return null;
    if (loggedAlbums.some(a => a.review?.trim() || a.lastReview?.trim())) return null;
    return [...loggedAlbums].sort((a, b) => effectiveRating(b) - effectiveRating(a))[0];
  }, [loggedAlbums]);

  const cover = useCoverColors(album?.artworkUrl);
  const visible = isRemoteLoaded && dismissed === false && !!album;
  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);
  if (!visible || !album || !user) return null;

  const rating = effectiveRating(album);

  function open() {
    capture('review_card_opened', { rating });
    navigateToAlbum(router, album!, { edit: true });
  }

  function dismiss() {
    capture('review_card_dismissed');
    setDismissed(true);
    AsyncStorage.setItem(dismissKey(user!.id), '1').catch(() => {});
  }

  return (
    <HomeCard
      c={cover ?? { bg: app.solid, text: app.onSolid }}
      title={rating > 0
        ? `You gave ${album.title} ${Math.floor(rating) === 8 ? 'an' : 'a'}\u00A0${rating}`   // "a 10" stays on one line
        : `You logged ${album.title}`}
      sub={rating >= 8 ? 'What makes it so good?' : 'What did you think of it?'}
      action="Write a review"
      icon="pencil"
      art={<ExpoImage source={{ uri: album.artworkUrl }} style={{ width: 112, height: 112, borderRadius: 13, marginRight: 12 }} contentFit="cover" cachePolicy="disk" />}
      onPress={open}
      onDismiss={dismiss}
    />
  );
}
