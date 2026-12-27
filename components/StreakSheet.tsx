import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { ColorsShape } from '@/constants/Colors';
import { CoverFan } from '@/components/CoverFan';
import { StreakRecord, StreakVinyl } from '@/components/StreakRecord';
import { accentHero } from '@/lib/coverColor';
import { getStreakTier, STREAK_META, nextTierProgress, textOn } from '@/lib/flipStreak';

type Props = {
  visible: boolean;
  onClose: () => void;
  onOpenFlip: () => void;
  onSeeFlips: () => void;
  streak: number;
  /** Longest run we know of; shown when it's beaten the current one. */
  best: number;
  /** The run's latest albums, newest first. */
  covers: string[];
  name: string;
  isOwn: boolean;
  colors: ColorsShape;
};

/**
 * Opens from the streak mark beside a profile's @handle: the run and the
 * albums in it, its level, how far to the next, and a way into Flip a Record.
 * Wears the profile's own theme, like the average rating sheet.
 *
 * `onOpenFlip` is a callback rather than a router push on purpose — router
 * navigation from inside a React Native Modal silently no-ops.
 */
export function StreakSheet(props: Props) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {/* Its own provider: a Modal is a separate view tree, so insets are 0 without one */}
      <SafeAreaProvider>
        <Sheet {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({ onClose, onOpenFlip, onSeeFlips, streak, best, covers, name, isOwn, colors: c }: Props) {
  const insets = useSafeAreaInsets();
  const top = accentHero(c);
  const tier = getStreakTier(streak);
  const meta = STREAK_META[tier];
  const next = nextTierProgress(streak);

  return (
    <View style={s.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.background, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.top, { backgroundColor: top.bg }]}>
          <View style={s.topRow}>
            <Text style={[s.label, { color: top.text }]} numberOfLines={1}>{isOwn ? 'Your' : `${name}’s`} flip streak</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
              style={({ pressed }) => [s.close, { backgroundColor: top.text, opacity: pressed ? 0.7 : 1 }]}>
              <FontAwesome name="times" size={14} color={top.bg} />
            </Pressable>
          </View>
          <View style={s.hero}>
            <StreakRecord streak={streak} size={124} behind={top.bg} art={covers[0]} />
            <CoverFan covers={covers} size={80} ring={top.bg} record={size => <StreakVinyl tier={tier} size={size} behind={top.bg} art={covers[0]} />} style={s.fan} />
          </View>
          <Text style={[s.level, { color: top.text }]}>{meta.label}</Text>
          <Text style={[s.sub, { color: top.subtext }]}>{streak === 1 ? '1 flip logged' : `${streak} flips in a row`} · {meta.caption}</Text>
        </View>

        <View style={s.body}>
          <View style={[s.card, { backgroundColor: c.surface }]}>
            {next ? (
              <>
                <View style={s.cardRow}>
                  <StreakRecord streak={0} tier={next.next} size={20} behind={c.surface} />
                  <Text style={[s.cardLabel, { color: c.text, flex: 1 }]} numberOfLines={1}>Next: {STREAK_META[next.next].label}</Text>
                  <Text style={[s.cardValue, { color: c.subtext }]}>{next.remaining} to go</Text>
                </View>
                <View style={[s.track, { backgroundColor: c.border }]}>
                  <View style={[s.fill, { backgroundColor: c.tint, width: `${Math.max(4, Math.round(next.progress * 100))}%` as `${number}%` }]} />
                </View>
              </>
            ) : (
              <Text style={[s.cardLabel, { color: c.text }]}>Top level reached</Text>
            )}
            {best > streak && <Text style={[s.best, { color: c.subtext }]}>Best ever: {best} in a row</Text>}
          </View>

          <Text style={[s.explain, { color: c.subtext }]}>
            Flip a Record picks a classic album at random. {isOwn ? 'Log it to keep your streak, skip it and you start again.' : 'Every one you log adds to your streak.'}
          </Text>

          {/* Your own leads to the next flip, someone else's to what they've flipped. */}
          <Pressable
            onPress={isOwn ? onOpenFlip : onSeeFlips}
            accessibilityRole="button"
            style={({ pressed }) => [s.cta, { backgroundColor: c.tint, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={[s.ctaText, { color: textOn(c.tint) }]} numberOfLines={1}>{isOwn ? 'Open Flip a Record' : `See ${name}’s flips`}</Text>
          </Pressable>
          <Pressable
            onPress={isOwn ? onSeeFlips : onOpenFlip}
            hitSlop={6}
            accessibilityRole="button"
            style={({ pressed }) => [s.second, { opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[s.secondText, { color: c.text }]}>{isOwn ? 'See your flips' : 'Try Flip a Record'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:    { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  top:      { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  topRow:   { flexDirection: 'row', alignItems: 'center', gap: 12 },
  label:    { flex: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  close:    { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  hero:     { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 8 },
  level:    { fontSize: 24, fontWeight: '800', letterSpacing: -0.7, marginTop: 14 },
  sub:      { fontSize: 14, fontWeight: '600', marginTop: 2 },
  fan:      { marginRight: 6, marginBottom: 4 },

  body:      { paddingHorizontal: 20, paddingTop: 18 },
  card:      { borderRadius: 18, padding: 16, gap: 10 },
  cardRow:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardLabel: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
  cardValue: { fontSize: 13, fontWeight: '600' },
  track:     { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill:      { height: 8, borderRadius: 4 },
  best:      { fontSize: 13, fontWeight: '500' },
  explain:   { fontSize: 13.5, lineHeight: 19, marginTop: 14, paddingHorizontal: 4 },
  cta:       { borderRadius: 26, paddingVertical: 16, paddingHorizontal: 20, alignItems: 'center', marginTop: 18 },
  second:    { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12, marginTop: 8 },
  secondText: { fontSize: 15, fontWeight: '700' },
  ctaText:   { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
});
