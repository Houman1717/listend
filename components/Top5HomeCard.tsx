import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';
import { capture } from '@/lib/analytics';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { HomeCard } from '@/components/HomeCard';
import { useAppColors } from '@/hooks/useAppColors';

const dismissKey = (uid: string) => `top5HomeCardDismissed:${uid}`;

/**
 * Home card for people who have logged albums but have no Top 5 albums yet.
 * A fan of their own best-rated covers. Opens the Top 5 editor on their own profile, the same place they'd change it
 * later. Goes away once an album is in, or for good after the ✕.
 */
export function Top5HomeCard({ onVisibleChange }: {
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const router = useRouter();
  const { user } = useAuth();
  const { loggedAlbums, topAlbums, topFavouritesLoaded } = useAlbums();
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

  // Their three best, topped up from the popular albums for anyone who has
  // logged fewer.
  const covers = useMemo(() => {
    const mine = fanCovers(loggedAlbums);
    return [...new Set([...mine, ...FIRST_ALBUMS.map(a => a.artworkUrl)])].filter(Boolean).slice(0, 3);
  }, [loggedAlbums]);

  // topFavouritesLoaded: an empty list after a failed read isn't "no Top 5".
  const visible = topFavouritesLoaded && dismissed === false && loggedAlbums.length > 0 && !topAlbums.some(Boolean);
  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);
  if (!visible || !user) return null;

  function open() {
    capture('top5_card_opened');
    // A new value each time, so a second tap opens the editor again.
    router.navigate({ pathname: '/(tabs)/listend', params: { editTop5: String(Date.now()) } });
  }

  function dismiss() {
    capture('top5_card_dismissed');
    setDismissed(true);
    AsyncStorage.setItem(dismissKey(user!.id), '1').catch(() => {});
  }

  return (
    <HomeCard
      c={{ bg: app.solid, text: app.onSolid }}
      title={'What\'s your Top\u00A05?'}
      sub="Show it off on your profile."
      action="Choose mine"
      art={<CoverFan covers={covers} size={68} ring={app.solid} style={{ marginTop: 12 }} />}
      onPress={open}
      onDismiss={dismiss}
    />
  );
}
