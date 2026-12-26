import { useEffect, useState } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import VolumeBars from '@/components/VolumeBars';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';

// What the album and song pages have in common: both are painted in the
// cover's colour (hooks/useCoverPage), with everything under the score on one
// panel.

// ─── Top bar ──────────────────────────────────────────────────────────────────

// Our own bar: iOS draws header buttons as glass in the phone's light or dark,
// which left white icons on pale glass over a dark cover.
export function CoverTopBar({ text, chip, onSend, onAddToPlaylist }: {
  text: string;
  chip: string;
  onSend: () => void;
  onAddToPlaylist: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.topBar, { height: insets.top + 56, paddingTop: insets.top + 4 }]}>
      <Pressable
        onPress={() => router.back()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [s.topBtn, { backgroundColor: chip, opacity: pressed ? 0.7 : 1 }]}>
        <Ionicons name="chevron-back" size={24} color={text} style={{ marginLeft: -2 }} />
      </Pressable>
      <View style={s.topBarRight}>
        <Pressable
          onPress={onSend}
          hitSlop={{ top: 8, bottom: 8, left: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Send to a friend"
          style={({ pressed }) => [s.topBtn, { backgroundColor: chip, opacity: pressed ? 0.7 : 1 }]}>
          <FontAwesome name="paper-plane-o" size={17} color={text} style={{ marginLeft: -2 }} />
        </Pressable>
        <Pressable
          onPress={onAddToPlaylist}
          hitSlop={{ top: 8, bottom: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Add to a playlist"
          style={({ pressed }) => [s.topBtn, { backgroundColor: chip, opacity: pressed ? 0.7 : 1 }]}>
          <FontAwesome name="list" size={17} color={text} />
        </Pressable>
      </View>
    </View>
  );
}

// ─── Your own rating (read-only) ──────────────────────────────────────────────

const MINE_BAR_HEIGHTS = [7, 11, 15, 18, 22, 26, 30, 34, 38, 42];

export function MyRating({ rating, color, offColor, textColor }: { rating: number; color: string; offColor: string; textColor: string }) {
  return (
    <View style={s.myRating}>
      <FontAwesome name="volume-up" size={22} color={color} />
      <VolumeBars rating={rating} activeColor={color} inactiveColor={offColor} heights={MINE_BAR_HEIGHTS} barWidth={11} gap={4} />
      <Text style={[s.myRatingNum, { color: textColor }]}>{rating}</Text>
      <Text style={[s.myRatingWord, { color: textColor }]} numberOfLines={1}>{RATING_LABELS[rating]}</Text>
    </View>
  );
}

// ─── Community score ──────────────────────────────────────────────────────────

const SCORE_BAR_MAX = 78;
// Votes one rating needs before its bar can reach full height. Below that the
// bars stay low, so two people don't look like a crowd.
const FULL_BAR_VOTES = 10;

// Rises into place when the page opens, each bar just after the one before it.
// Already up when the phone is set to reduce motion.
function ScoreBar({ index, height, color }: { index: number; height: number; color: string }) {
  const hidden = useSharedValue(1);
  useEffect(() => {
    hidden.value = withDelay(150 + index * 45, withTiming(0, { duration: 450, easing: Easing.out(Easing.cubic) }));
  }, [hidden, index]);
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: hidden.value * height }] }));
  return <Animated.View style={[s.scoreBar, { height, backgroundColor: color }, rise]} />;
}

/** The score under the name, and how many people gave each rating. */
export function CoverScore({ ratings, avg, count = ratings.length, minimum, noun, ready, colors, color }: {
  /** One per person, for the bars. */
  ratings: number[];
  /** Worked out from `ratings` when left out. */
  avg?: number;
  count?: number;
  /** The score stays hidden until this many people have rated. */
  minimum: number;
  noun: 'album' | 'song';
  ready: boolean;
  colors: { text: string; subtext: string };
  color: string;
}) {
  // Holds its height while loading, so the panel below doesn't jump.
  if (!ready) return <View style={s.score} />;
  if (count < minimum) {
    return (
      <Text style={[s.scoreNote, { color: colors.subtext }]}>
        {count === 0 ? 'No ratings yet.' : `Ratings are revealed once more listeners have rated this ${noun}.`}
      </Text>
    );
  }
  const shown = (avg ?? ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1);
  const votes = Array.from({ length: 10 }, () => 0);
  for (const r of ratings) votes[Math.max(1, Math.min(10, Math.round(r))) - 1]++;
  const most = Math.max(FULL_BAR_VOTES, ...votes);
  return (
    <View style={s.score} accessible accessibilityLabel={`${shown} out of 10 from ${count} ratings`}>
      <View>
        <Text style={[s.scoreAvg, { color: colors.text }]}>{shown}</Text>
        <Text style={[s.scoreCount, { color: colors.subtext }]}>{count.toLocaleString()} ratings</Text>
      </View>
      <View style={s.scoreBars}>
        {/* Lifted by the power, or a rating few people gave would hardly show. */}
        {votes.map((v, i) => (
          <ScoreBar key={i} index={i} height={Math.max(2, Math.round(SCORE_BAR_MAX * (v / most) ** 0.65))} color={color} />
        ))}
      </View>
    </View>
  );
}

// ─── Review list: sort + one rating at a time ─────────────────────────────────

export type ReviewSort = 'popular' | 'newest';
const SORTS: { key: ReviewSort; label: string }[] = [{ key: 'popular', label: 'Most Popular' }, { key: 'newest', label: 'Newest' }];

export function ReviewSortBar({ sort, onSort, rating, onRating, available, colors, accent, onAccent }: {
  sort: ReviewSort;
  onSort: (sort: ReviewSort) => void;
  /** Only reviews with this rating. Null shows all. */
  rating: number | null;
  onRating: (rating: number | null) => void;
  /** Ratings somebody in the list gave; the others are faded. */
  available: Set<number>;
  colors: { text: string; surface: string };
  accent: string;
  onAccent: string;
}) {
  // The 1–10 row stays away until the Rating chip is tapped.
  const [open, setOpen] = useState(false);
  const picked = rating !== null;
  return (
    <>
      <View style={s.sortRow}>
        {SORTS.map(({ key, label }) => (
          <Pressable key={key} onPress={() => onSort(key)} style={[s.sortChip, { backgroundColor: sort === key ? accent : colors.surface }]}>
            <Text style={[s.sortText, { color: sort === key ? onAccent : colors.text }]}>{label}</Text>
          </Pressable>
        ))}
        <Pressable
          onPress={() => (picked ? onRating(null) : setOpen(o => !o))}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={picked ? `Only ${rating} out of 10. Show all ratings` : 'Pick a rating'}
          style={[s.sortChip, s.ratingPick, { backgroundColor: picked ? accent : colors.surface }]}>
          <Text style={[s.sortText, { color: picked ? onAccent : colors.text }]}>{picked ? `${rating}/10` : 'Rating'}</Text>
          <FontAwesome name={picked ? 'times' : open ? 'chevron-up' : 'chevron-down'} size={picked ? 12 : 9} color={picked ? onAccent : colors.text} />
        </Pressable>
      </View>
      {open && (
        <View style={s.ratingRow}>
          {Array.from({ length: 10 }, (_, i) => i + 1).map(n => {
            const empty = !available.has(n);
            return (
              <Pressable
                key={n}
                disabled={empty}
                onPress={() => { onRating(n); setOpen(false); }}
                hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                accessibilityRole="button"
                accessibilityState={{ disabled: empty }}
                accessibilityLabel={`Only ${n} out of 10`}
                style={[s.ratingChip, { backgroundColor: colors.surface, opacity: empty ? 0.4 : 1 }]}>
                <Text style={[s.ratingChipText, { color: colors.text }]}>{n}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  topBarRight: { flexDirection: 'row', gap: 10 },
  topBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },

  myRating: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  myRatingNum: { fontSize: 36, lineHeight: 36, fontWeight: '900', letterSpacing: -1.5, marginBottom: -5 },
  myRatingWord: { flexShrink: 1, fontSize: 17, lineHeight: 20, fontWeight: '800' },

  score: { alignSelf: 'stretch', minHeight: SCORE_BAR_MAX + 6, marginTop: 18, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  scoreAvg: { fontSize: 64, lineHeight: 66, fontWeight: '900', letterSpacing: -3 },
  scoreCount: { fontSize: 13, fontWeight: '600' },
  scoreBars: { overflow: 'hidden', flexDirection: 'row', alignItems: 'flex-end', gap: PixelRatio.roundToNearestPixel(4.5), marginBottom: 3 },
  scoreBar: { width: PixelRatio.roundToNearestPixel(15), borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  scoreNote: { alignSelf: 'stretch', marginTop: 14, fontSize: 14, lineHeight: 20 },

  sortRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10 },
  sortChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  sortText: { fontSize: 12, fontWeight: '600' },
  ratingPick: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ratingRow: { flexDirection: 'row', gap: 5, paddingHorizontal: 16, paddingBottom: 12 },
  ratingChip: { flex: 1, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  ratingChipText: { fontSize: 13, fontWeight: '700' },
});
