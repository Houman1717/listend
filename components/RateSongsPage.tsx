import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, LayoutAnimation, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MentionInput } from '@/components/MentionInput';
import { RatingPageButton } from '@/components/RatingPage';
import type { TrackRatingsDraft } from '@/components/TrackRatingsEditor';
import { VolumeRatingPicker } from '@/components/VolumeRatingPicker';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { textOn } from '@/lib/coverColor';

// Rating an album's songs: a plain list where one song at a time is open, with
// the full bars, its review and the favourite.
// Everything goes into the draft; the album's own button saves it.

export type SongsPageColors = { background: string; text: string; subtext: string; surface: string };

type Props = {
  draft:     TrackRatingsDraft;
  colors:    SongsPageColors;
  accent:    string;
  offColor?: string;
  isDark:    boolean;
  average:   number | null;
  ratedCount: number;
};

const ROW_H = 50;

export function RateSongsPage(props: Props) {
  const { draft } = props;
  return (
    <Modal visible={draft.open} animationType="slide" onRequestClose={() => draft.setOpen(false)}>
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <Page {...props} />
        </GestureHandlerRootView>
      </SafeAreaProvider>
    </Modal>
  );
}

function Page({ draft, colors, accent, offColor, isDark, average, ratedCount }: Props) {
  const insets = useSafeAreaInsets();
  const bottom = Math.max(insets.bottom, 16);
  const androidKeyboard = useAndroidKeyboardHeight();
  const { tracks, failed, ready, ratings, reviews, favoriteId, previous, album } = draft;

  const [openId,  setOpenId]  = useState<string | null>(null);
  const [writing, setWriting] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const scrollY   = useRef(0);
  const viewportH = useRef(0);
  const goTo      = useRef<number | null>(null);

  function openSong(id: string | null) {
    Keyboard.dismiss();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenId(id);
    setWriting(false);
    if (id === null) return;
    // Every row above the open one is closed, so its place is known.
    const top = tracks!.findIndex(t => t.id === id) * ROW_H;
    const hidden = top < scrollY.current || top + 230 > scrollY.current + viewportH.current;
    goTo.current = hidden ? Math.max(0, top - ROW_H * 2) : null;
  }
  // After the song has opened: before that the page may be too short to scroll there.
  useEffect(() => {
    if (goTo.current !== null) scrollRef.current?.scrollTo({ y: goTo.current, animated: true });
    goTo.current = null;
  }, [openId]);

  // Start on the first song still to rate.
  useEffect(() => {
    if (!ready || openId) return;
    const first = tracks!.find(t => !((ratings[t.id] ?? 0) > 0));
    if (first) openSong(first.id);
  }, [ready]);

  // Once the keys are up, the open song goes to the top, so its review box is clear of them.
  function toReview() {
    const i = tracks?.findIndex(t => t.id === openId) ?? -1;
    if (i >= 0) scrollRef.current?.scrollTo({ y: i * ROW_H, animated: true });
  }
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', toReview);
    return () => shown.remove();
  }, [openId]);
  // On Android the page only has room to scroll once the padding is in.
  useEffect(() => { if (androidKeyboard > 0) toReview(); }, [androidKeyboard]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={[s.top, { paddingTop: insets.top + 6 }]}>
        <RatingPageButton onPress={() => draft.setOpen(false)} label="Back" colors={colors}>
          <Ionicons name="chevron-back" size={21} color={colors.text} />
        </RatingPageButton>
        <View style={{ flex: 1 }}>
          <Text style={[s.heading, { color: colors.text }]} numberOfLines={1}>{draft.reListen ? 'Re-rate the songs' : 'Rate the songs'}</Text>
          <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{album?.title}</Text>
        </View>
        {!!album?.artworkUrl && <ExpoImage source={{ uri: album.artworkUrl }} style={s.cover} contentFit="cover" cachePolicy="disk" />}
      </View>

      <ScrollView
        ref={scrollRef}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 + (androidKeyboard > 0 ? androidKeyboard : 0) }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        onLayout={e => { viewportH.current = e.nativeEvent.layout.height; }}
        onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={16}>
        {failed && !tracks ? (
          <Text style={[s.empty, { color: colors.subtext }]}>Couldn't load the tracklist.</Text>
        ) : !ready ? (
          <ActivityIndicator color={accent} style={{ marginTop: 40 }} />
        ) : tracks!.length === 0 ? (
          <Text style={[s.empty, { color: colors.subtext }]}>No tracks available.</Text>
        ) : tracks!.map(t => {
          const rating = ratings[t.id] ?? 0;
          const review = reviews[t.id] ?? '';
          const fav    = favoriteId === t.id;
          const last   = draft.reListen ? previous[t.id] ?? 0 : 0;
          const open   = openId === t.id;
          return (
            <View key={t.id} style={open && [s.open, { backgroundColor: colors.surface }]}>
              <Pressable
                onPress={() => openSong(open ? null : t.id)}
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                accessibilityLabel={`${t.title}, ${rating > 0 ? `rated ${rating}` : 'not rated'}${fav ? ', favourite track' : ''}`}
                style={({ pressed }) => [s.row, { opacity: pressed ? 0.7 : 1 }]}>
                <Text style={[s.num, { color: colors.subtext }]}>{t.number}</Text>
                <Text style={[s.title, open && s.titleOpen, { color: colors.text }]} numberOfLines={open ? 2 : 1}>{t.title}</Text>
                {!open && review.trim().length > 0 && <FontAwesome name="pencil" size={12} color={colors.subtext} />}
                {!open && fav && <Ionicons name="trophy" size={14} color={accent} />}
                {last > 0 && <Text style={[s.last, { color: colors.subtext }]}>Last {last}</Text>}
                {rating > 0 || open ? (
                  <Text style={[s.rating, open && s.ratingOpen, { color: rating > 0 ? accent : colors.subtext }]}>{rating > 0 ? rating : '–'}</Text>
                ) : (
                  <View style={[s.rate, { backgroundColor: colors.surface }]}>
                    <Text style={[s.rateText, { color: colors.text }]}>Rate</Text>
                  </View>
                )}
              </Pressable>

              {open && (
                <>
                  <VolumeRatingPicker
                    bare
                    rating={rating}
                    onChange={r => draft.setRatings(prev => ({ ...prev, [t.id]: r }))}
                    isDark={isDark}
                    tint={accent}
                    offColor={offColor}
                  />
                  {(writing || review.length > 0) && (
                    <View style={{ marginTop: 14 }}>
                      <MentionInput
                        colors={{ ...colors, surface: colors.background }}
                        style={[s.review, { color: colors.text, backgroundColor: colors.background }]}
                        placeholder="What did you think of this song?"
                        placeholderTextColor={colors.subtext}
                        value={review}
                        onChangeText={text => draft.setReviews(prev => ({ ...prev, [t.id]: text }))}
                        onFocus={() => setWriting(true)}
                        autoFocus={writing}
                        multiline
                        textAlignVertical="top"
                        maxLength={5000}
                      />
                    </View>
                  )}
                  <View style={s.actions}>
                    {!writing && review.length === 0 && (
                      <Action label="Write a review" colors={colors} onPress={() => setWriting(true)}>
                        <FontAwesome name="pencil" size={14} color={colors.text} />
                      </Action>
                    )}
                    <Action
                      label={fav ? 'Your favourite' : 'Favourite'}
                      selected={fav}
                      colors={colors}
                      onPress={() => draft.setFavoriteId(fav ? null : t.id)}>
                      <Ionicons name={fav ? 'trophy' : 'trophy-outline'} size={15} color={fav ? accent : colors.text} />
                    </Action>
                  </View>
                </>
              )}
            </View>
          );
        })}
      </ScrollView>

      <View style={[s.footer, { paddingBottom: bottom }]}>
        <View style={{ flex: 1 }}>
          <Text style={[s.average, { color: colors.text }]}>{average !== null ? `Average ${average.toFixed(1)}` : 'No ratings yet'}</Text>
          {!!tracks?.length && <Text style={[s.sub, { color: colors.subtext }]}>{ratedCount} of {tracks.length} rated</Text>}
        </View>
        <Pressable
          onPress={() => draft.setOpen(false)}
          accessibilityRole="button"
          style={({ pressed }) => [s.done, { backgroundColor: accent, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.doneText, { color: textOn(accent) }]}>Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Action({ label, onPress, colors, selected, children }: {
  label: string; onPress: () => void; colors: SongsPageColors; selected?: boolean; children: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      style={({ pressed }) => [s.action, { backgroundColor: colors.background, opacity: pressed ? 0.7 : 1 }]}>
      {children}
      <Text style={[s.actionText, { color: colors.text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  top:        { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingBottom: 12 },
  heading:    { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  sub:        { fontSize: 13.5, marginTop: 1 },
  cover:      { width: 44, height: 44, borderRadius: 12 },
  empty:      { fontSize: 15, marginTop: 40, textAlign: 'center' },
  row:        { minHeight: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 10 },
  open:       { marginHorizontal: -8, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 14, borderRadius: 24, marginVertical: 4 },
  num:        { width: 22, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  title:      { flex: 1, fontSize: 16.5, fontWeight: '700' },
  titleOpen:  { fontSize: 19, fontWeight: '800', letterSpacing: -0.3 },
  last:       { fontSize: 13, fontWeight: '600' },
  rating:     { minWidth: 26, fontSize: 21, fontWeight: '800', letterSpacing: -0.5, textAlign: 'right' },
  ratingOpen: { fontSize: 30, letterSpacing: -1 },
  rate:       { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 16 },
  rateText:   { fontSize: 13.5, fontWeight: '700' },
  review:     { width: '100%', minHeight: 76, maxHeight: 132, borderRadius: 18, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 16, lineHeight: 22 },
  actions:    { flexDirection: 'row', gap: 10, marginTop: 14 },
  action:     { flex: 1, height: 42, borderRadius: 21, paddingHorizontal: 10, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  actionText: { flexShrink: 1, fontSize: 14.5, fontWeight: '700' },
  footer:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12 },
  average:    { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  done:       { height: 54, borderRadius: 27, paddingHorizontal: 42, alignItems: 'center', justifyContent: 'center' },
  doneText:   { fontSize: 17, fontWeight: '800' },
});
