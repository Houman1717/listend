import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAlbums } from '@/context/AlbumsContext';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { HomeCard } from '@/components/HomeCard';
import { useCoverColors } from '@/hooks/useCoverColors';
import { useAppColors } from '@/hooks/useAppColors';

const MIN_ALBUMS = 5;
const DISMISS_PREFIX = 'yirHomeCardDismissed:';

/**
 * The year being wrapped up, while it's the season for it: from 15 December
 * to 15 January (in January, it's last year). Null outside that window.
 */
export function reviewSeasonYear(now = new Date()): number | null {
  const m = now.getMonth();
  const d = now.getDate();
  if (m === 11 && d >= 15) return now.getFullYear();
  if (m === 0 && d <= 15) return now.getFullYear() - 1;
  return null;
}

// Tapping the "your year is ready" push brings the banner back even if it was
// closed (listend-server/yearInReviewPush.js → app/_layout.tsx).
const restoreListeners = new Set<() => void>();
export function restoreYearCard(year: number) {
  AsyncStorage.removeItem(DISMISS_PREFIX + year).catch(() => {});
  restoreListeners.forEach(fn => fn());
}

/**
 * "Your year in music" banner at the top of Home during the review season,
 * for anyone who logged at least a handful of albums that year — free or Pro.
 * Tapping it opens the story slides over Home (YearStorySheet): sharing
 * them is the point. Dismissal lasts for that year's season.
 */
export function YearInReviewHomeCard({
  onPress,
  onVisibleChange,
}: {
  onPress: (year: number) => void;
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const { loggedAlbums, isLoaded } = useAlbums();
  const year = reviewSeasonYear();
  // null = still reading storage; don't flash the card in before we know
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!year) return;
    let cancelled = false;
    AsyncStorage.getItem(DISMISS_PREFIX + year)
      .then(v => { if (!cancelled) setDismissed(!!v); })
      .catch(() => { if (!cancelled) setDismissed(false); });
    return () => { cancelled = true; };
  }, [year]);

  useEffect(() => {
    const show = () => setDismissed(false);
    restoreListeners.add(show);
    return () => { restoreListeners.delete(show); };
  }, []);

  const yearAlbums = year
    ? loggedAlbums.filter(a => new Date(a.dateLogged).getFullYear() === year)
    : [];
  const visible = !!year && isLoaded && dismissed === false && yearAlbums.length >= MIN_ALBUMS;

  // In its best album's colour, like the Year in Review card on My Stats.
  const covers = fanCovers(yearAlbums);
  const cover = useCoverColors(covers[0]);

  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);

  if (!visible || !year) return null;

  function dismiss() {
    setDismissed(true);
    AsyncStorage.setItem(DISMISS_PREFIX + year, String(Date.now())).catch(() => {});
  }

  return (
    <HomeCard
      c={cover ?? { bg: app.solid, text: app.onSolid }}
      big={String(year)}
      title="Your year in music"
      sub={`${yearAlbums.length} albums, wrapped into stories to share.`}
      action={`Play your ${year}`}
      icon="play"
      art={<CoverFan covers={covers} size={68} ring={cover?.bg ?? app.solid} style={{ marginTop: 14 }} />}
      onPress={() => onPress(year)}
      onDismiss={dismiss}
    />
  );
}
