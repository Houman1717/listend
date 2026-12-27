import { useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { usePro } from '@/context/ProContext';
import { useAlbums } from '@/context/AlbumsContext';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { HomeCard } from '@/components/HomeCard';
import { getProTheme } from '@/lib/proThemes';
import { useAppColors } from '@/hooks/useAppColors';

const DISMISS_KEY  = 'proHomeCardDismissedAt';
const VARIANT_KEY  = 'proHomeCardVariant';
const DISMISS_DAYS = 14;

/**
 * Three pitches for the same product, rotated one per appearance: the feature
 * list, the personal-data angle, and the identity angle. Someone who ignored
 * one of them gets a different reason to care rather than the same card again.
 */
const VARIANTS = [
  {
    art:   'covers',
    title: 'Get more from Listend',
    sub:   'Full stats, unlimited playlists, hourly flips and your own colours.',
  },
  {
    art:   'bars',
    title: 'See your listening in numbers',
    sub:   'Top genres, decades, streaks and how your ratings compare.',
  },
  {
    art:   'colours',
    title: 'Make Listend yours',
    sub:   'Pick your colours, wear the gold tick and make unlimited playlists.',
  },
] as const;

const BARS = [0.34, 0.52, 0.44, 0.78, 1];
const SWATCHES = ['ocean', 'rose', 'violet', 'midnight', 'forest', 'ember'].map(k => getProTheme(k).accent);

/**
 * Dismissible Pro promo at the top of the home feed. Pro was previously only
 * reachable from the settings sheet, so most users never learned it existed.
 *
 * Dismissal is remembered for two weeks rather than forever — long enough not
 * to nag, short enough that a user who has since built a library sees it again.
 */
export function ProHomeCard({
  onPress,
  onVisibleChange,
}: {
  onPress: () => void;
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const { isPro, proLoaded } = usePro();
  const { loggedAlbums } = useAlbums();
  // null = still reading storage; don't flash the card in before we know
  const [dismissed, setDismissed] = useState<boolean | null>(null);
  const [variant,   setVariant]   = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      AsyncStorage.getItem(DISMISS_KEY),
      AsyncStorage.getItem(VARIANT_KEY),
    ])
      .then(([rawAt, rawVariant]) => {
        if (cancelled) return;
        const at = rawAt ? Number(rawAt) : 0;
        const expired = !at || Date.now() - at > DISMISS_DAYS * 24 * 60 * 60 * 1000;
        const stored = Number(rawVariant);
        setVariant(Number.isInteger(stored) ? Math.abs(stored) % VARIANTS.length : 0);
        setDismissed(!expired);
      })
      .catch(() => { if (!cancelled) setDismissed(false); });
    return () => { cancelled = true; };
  }, []);

  // Wait for proLoaded too — otherwise a paying user sees the card flash up
  // on every cold start while their profile row is still being fetched.
  const visible = !isPro && proLoaded && dismissed === false;
  useEffect(() => { onVisibleChange?.(visible); }, [visible, onVisibleChange]);
  if (!visible) return null;

  const copy = VARIANTS[variant];

  function dismiss() {
    setDismissed(true);
    // Advance on dismissal so the next window opens on a different pitch.
    const next = (variant + 1) % VARIANTS.length;
    AsyncStorage.multiSet([
      [DISMISS_KEY, String(Date.now())],
      [VARIANT_KEY, String(next)],
    ]).catch(() => {});
  }

  const art = copy.art === 'covers' ? <CoverFan covers={fanCovers(loggedAlbums)} size={64} ring={app.solid} style={{ marginTop: 12 }} />
    : copy.art === 'bars' ? (
      <View style={s.bars}>
        {BARS.map((h, i) => <View key={i} style={[s.bar, { height: 92 * h, backgroundColor: app.onSolid, opacity: i === BARS.length - 1 ? 1 : 0.45 }]} />)}
      </View>
    ) : (
      <View style={s.swatches}>
        {SWATCHES.map(colour => <View key={colour} style={[s.swatch, { backgroundColor: colour, borderColor: app.onSolid }]} />)}
      </View>
    );

  return (
    <HomeCard
      c={{ bg: app.solid, text: app.onSolid }}
      title={copy.title}
      sub={copy.sub}
      action="See Pro"
      art={art}
      onPress={onPress}
      onDismiss={dismiss}
    />
  );
}

const s = StyleSheet.create({
  bars:     { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 92, marginRight: 8, marginTop: 18 },
  bar:      { width: 15, borderRadius: 6 },
  swatches: { width: 78, flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginRight: 8, marginTop: 18 },
  swatch:   { width: 35, height: 35, borderRadius: 18, borderWidth: 2 },
});
