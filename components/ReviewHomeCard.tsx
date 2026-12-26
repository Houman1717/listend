import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { capture } from '@/lib/analytics';
import { useAppStyles, useAppColors } from '@/hooks/useAppColors';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';
const COVER  = 96;
// Past this many albums they know how logging works; no reviews is a choice.
const MAX_ALBUMS = 20;

const dismissKey = (uid: string) => `reviewHomeCardDismissed:${uid}`;

/**
 * Home card for people who have just started logging and never written a review.
 * The onboarding grid logs with a tap and doesn't mention reviews, so this asks
 * about their best-rated album and opens it on the normal editor. Goes away
 * once any review is written, or for good after the ✕.
 */
export function ReviewHomeCard({ colors, onVisibleChange }: {
  colors: { card: string; border: string; text: string; subtext: string };
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const s = useAppStyles(sBase);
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
    <Pressable
      onPress={open}
      style={({ pressed }) => [s.card, { backgroundColor: colors.card, borderColor: app.tint + '8C', opacity: pressed ? 0.85 : 1 }]}>
      <View>
        <ExpoImage
          source={{ uri: album.artworkUrl }}
          style={[s.cover, { backgroundColor: colors.border }]}
          contentFit="cover"
          cachePolicy="disk"
        />
        {rating > 0 && (
          <View style={[s.badge, { borderColor: colors.card }]}>
            <Text style={s.badgeText}>{rating}</Text>
          </View>
        )}
      </View>

      <View style={s.body}>
        <Text style={[s.title, { color: colors.text }]} numberOfLines={3}>
          {rating > 0
            ? `You gave ${album.title} ${rating === 8 ? 'an' : 'a'}\u00A0${rating}`   // "a 10" stays on one line
            : `You logged ${album.title}`}
        </Text>
        <Text style={[s.sub, { color: colors.subtext }]}>
          {rating >= 8 ? 'What makes it so good?' : 'What did you think of it?'}
        </Text>
        <View style={s.cta}>
          <FontAwesome name="pencil" size={12} color={app.onTint} />
          <Text style={s.ctaText}>Write a review</Text>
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
    flexDirection: 'row', alignItems: 'center', gap: 20,
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    paddingVertical: 18, paddingHorizontal: 18, borderRadius: 18,
    borderWidth: 1, borderColor: 'rgba(212,160,23,0.55)',
  },
  cover: { width: COVER, height: COVER, borderRadius: 10 },
  badge: {
    position: 'absolute', right: -10, bottom: -8,
    width: 32, height: 32, borderRadius: 16, borderWidth: 2, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: INK, fontSize: 14, fontWeight: '800' },
  body:  { flex: 1 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '800', letterSpacing: -0.3, paddingRight: 14 },
  sub:   { fontSize: 13, lineHeight: 18, marginTop: 3 },
  cta: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7,
    height: 34, paddingHorizontal: 15, borderRadius: 17, backgroundColor: ACCENT, marginTop: 11,
  },
  ctaText: { color: INK, fontSize: 13.5, fontWeight: '800' },
  close: { position: 'absolute', top: 8, right: 8, width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
