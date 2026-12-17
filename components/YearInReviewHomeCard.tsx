import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Image as ExpoImage } from 'expo-image';
import { useAlbums } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';

const ACCENT = '#D4A017';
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

/** mzstatic URLs at the cover's size (74pt at 3x). */
const sized = (u: string) => u.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/300x300bb.$1');

/**
 * "Your year in music" banner at the top of Home during the review season,
 * for anyone who logged at least a handful of albums that year — free or Pro.
 * Tapping it opens the story slides over Home (YearStorySheet): sharing
 * them is the point. Dismissal lasts for that year's season.
 */
export function YearInReviewHomeCard({
  colors,
  onPress,
  onVisibleChange,
}: {
  colors: { card: string; border: string; text: string; subtext: string };
  onPress: (year: number) => void;
  onVisibleChange?: (visible: boolean) => void;
}) {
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

  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);

  if (!visible || !year) return null;

  const seen = new Set<string>();
  const covers = [...yearAlbums]
    .sort((a, b) => effectiveRating(b) - effectiveRating(a))
    .filter(a => a.artworkUrl && !seen.has(a.id) && seen.add(a.id))
    .slice(0, 3)
    .map(a => sized(a.artworkUrl!));

  function dismiss() {
    setDismissed(true);
    AsyncStorage.setItem(DISMISS_PREFIX + year, String(Date.now())).catch(() => {});
  }

  // Fanned like a hand of records: middle one on top, the outer two tilted out.
  const fan = [
    { i: 1, rotate: '-12deg', left: 0,  top: 14, z: 1 },
    { i: 2, rotate: '12deg',  left: 58, top: 14, z: 1 },
    { i: 0, rotate: '0deg',   left: 29, top: 0,  z: 2 },
  ];

  return (
    <Pressable
      onPress={() => onPress(year)}
      style={({ pressed }) => [s.card, { opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }]}>
      <View style={s.glowDot} />
      <View style={{ flex: 1, zIndex: 3 }}>
        <Text style={s.eyebrow}>YOUR YEAR IN MUSIC</Text>
        <Text style={s.year}>{year}</Text>
        <Text style={s.sub} numberOfLines={2}>
          {yearAlbums.length} albums, wrapped into stories to share
        </Text>
        <View style={s.cta}>
          <Text style={s.ctaText}>Play your {year}</Text>
          <FontAwesome name="play" size={10} color={DARK} />
        </View>
      </View>

      <View style={s.fan}>
        {fan.map(f => covers[f.i] ? (
          <View key={f.i} style={[s.fanCover, { left: f.left, top: f.top, zIndex: f.z, transform: [{ rotate: f.rotate }] }]}>
            <ExpoImage source={{ uri: covers[f.i] }} style={s.fanImg} contentFit="cover" />
          </View>
        ) : null)}
      </View>

      <Pressable
        onPress={dismiss}
        hitSlop={12}
        style={({ pressed }) => [s.close, { opacity: pressed ? 0.5 : 1 }]}>
        <FontAwesome name="times" size={12} color="rgba(245,230,200,0.6)" />
      </Pressable>
    </Pressable>
  );
}

const DARK = '#140D08';
const COVER = 74;

const s = StyleSheet.create({
  // Always the dark Listend look, in light mode too: it should jump off Home.
  card: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    paddingVertical: 18, paddingLeft: 18, paddingRight: 12,
    borderRadius: 20, backgroundColor: DARK, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(212,160,23,0.45)',
  },
  // A soft gold disc behind the covers, like stage light.
  glowDot: {
    position: 'absolute', right: -40, top: -30, width: 190, height: 190, borderRadius: 95,
    backgroundColor: ACCENT, opacity: 0.16,
  },
  eyebrow: { color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  year:    { color: '#F5E6C8', fontSize: 46, fontWeight: '900', letterSpacing: -2, lineHeight: 50, marginTop: 2 },
  sub:     { color: 'rgba(245,230,200,0.75)', fontSize: 13, lineHeight: 18, marginTop: 2, paddingRight: 6 },
  cta: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
    backgroundColor: ACCENT, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8, marginTop: 12,
  },
  ctaText: { color: DARK, fontSize: 13.5, fontWeight: '800' },
  fan:      { width: 140, height: 110, marginRight: 4 },
  fanCover: {
    position: 'absolute', width: COVER, height: COVER, borderRadius: 6, overflow: 'hidden',
    backgroundColor: '#2E2018', borderWidth: 1.5, borderColor: DARK,
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  fanImg: { width: '100%', height: '100%' },
  close:  { position: 'absolute', top: 10, right: 10, width: 24, height: 24, alignItems: 'center', justifyContent: 'center', zIndex: 4 },
});
