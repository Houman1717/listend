import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';
import { effectiveRating } from '@/lib/effectiveRating';
import { capture } from '@/lib/analytics';
import { useAppStyles, useAppColors } from '@/hooks/useAppColors';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';
const COVER  = 78;

const dismissKey = (uid: string) => `top5HomeCardDismissed:${uid}`;

/**
 * Home card for people who have logged albums but have no Top 5 albums yet.
 * A podium of their own best-rated covers. Opens the Top 5 editor on their own profile, the same place they'd change it
 * later. Goes away once an album is in, or for good after the ✕.
 */
export function Top5HomeCard({ colors, onVisibleChange }: {
  colors: { card: string; border: string; text: string; subtext: string };
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const s = useAppStyles(sBase);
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

  // Second, first, third. Topped up from the popular albums for anyone who has
  // logged fewer than three.
  const podium = useMemo(() => {
    const mine = [...loggedAlbums]
      .sort((a, b) => effectiveRating(b) - effectiveRating(a))
      .map(a => a.artworkUrl);
    const urls = [...new Set([...mine, ...FIRST_ALBUMS.map(a => a.artworkUrl)])].filter(Boolean).slice(0, 3);
    return [urls[1], urls[0], urls[2]];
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
    <Pressable
      onPress={open}
      style={({ pressed }) => [s.card, { backgroundColor: colors.card, borderColor: app.tint + '8C', opacity: pressed ? 0.85 : 1 }]}>
      <View style={s.podium}>
        {podium.map((uri, i) => (
          <View
            key={i}
            style={[s.coverWrap, i === 0 && s.left, i === 1 && s.front, i === 2 && s.right, { borderColor: i === 1 ? colors.card : colors.border, backgroundColor: colors.border }]}>
            <ExpoImage source={{ uri }} style={s.cover} contentFit="cover" cachePolicy="disk" />
          </View>
        ))}
        <View style={[s.rank, { borderColor: colors.card }]}>
          <Text style={s.rankText}>1</Text>
        </View>
      </View>

      <View style={s.body}>
        <Text style={[s.title, { color: colors.text }]}>What's your Top 5?</Text>
        <Text style={[s.sub, { color: colors.subtext }]}>Show it off on your profile.</Text>
        <View style={s.cta}>
          <Text style={s.ctaText}>Choose mine</Text>
          <FontAwesome name="arrow-right" size={11} color={app.onTint} />
        </View>
      </View>

      <Pressable onPress={dismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss" style={s.close}>
        <FontAwesome name="times" size={13} color={colors.subtext} />
      </Pressable>
    </Pressable>
  );
}

const sBase = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    paddingVertical: 18, paddingLeft: 14, paddingRight: 16, borderRadius: 18,
    borderWidth: 1, borderColor: 'rgba(212,160,23,0.55)',
  },
  podium: { width: 140, height: 96, alignItems: 'center', justifyContent: 'center' },
  coverWrap: {
    position: 'absolute', width: COVER, height: COVER, borderRadius: 10, borderWidth: 2, overflow: 'hidden',
  },
  cover: { width: '100%', height: '100%' },
  left:  { transform: [{ translateX: -32 }, { translateY: 5 }, { rotate: '-10deg' }, { scale: 0.86 }] },
  right: { transform: [{ translateX: 32 },  { translateY: 5 }, { rotate: '10deg' },  { scale: 0.86 }] },
  front: { zIndex: 1 },
  rank: {
    position: 'absolute', zIndex: 2, bottom: -4, alignSelf: 'center',
    width: 26, height: 26, borderRadius: 13, borderWidth: 2, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  rankText: { color: INK, fontSize: 13, fontWeight: '800' },
  body:  { flex: 1 },
  title: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, paddingRight: 14 },
  sub:   { fontSize: 13, lineHeight: 18, marginTop: 3 },
  cta: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7,
    height: 34, paddingHorizontal: 15, borderRadius: 17, backgroundColor: ACCENT, marginTop: 11,
  },
  ctaText: { color: INK, fontSize: 13.5, fontWeight: '800' },
  close: { position: 'absolute', top: 8, right: 8, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
