import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import VolumeBars from '@/components/VolumeBars';
import type { CoverColors } from '@/lib/coverColor';
import { useCoverColors } from '@/hooks/useCoverColors';
import type { AppColors } from '@/hooks/useAppColors';

// Search results as solid cards in their picture's colour: the best match big,
// the rest one line each. Members' photos aren't Apple's, so those cards stay plain.

type Icon = React.ComponentProps<typeof FontAwesome>['name'];

/** The picture's colours, or the page's own card colours until they're known. */
export function useSearchCard(artworkUrl: string | null | undefined, colors: AppColors): CoverColors {
  return useCoverColors(artworkUrl) ?? {
    bg: colors.surface, text: colors.text, subtext: colors.subtext,
    chip: colors.background, off: colors.border, isDark: colors.isDark ?? false,
  };
}

function Picture({ url, size, round, c, letter }: { url?: string | null; size: number; round?: boolean; c: CoverColors; letter: string }) {
  const shape = { width: size, height: size, borderRadius: round ? size / 2 : 12 };
  return url
    ? <ExpoImage source={{ uri: url }} style={shape} contentFit="cover" cachePolicy="disk" />
    : <View style={[shape, s.center, { backgroundColor: c.chip }]}>
        <Text style={{ color: c.subtext, fontSize: size * 0.36, fontWeight: '800' }}>{letter.charAt(0).toUpperCase()}</Text>
      </View>;
}

// A screen reader takes a pressable card as one button and can't reach the ones inside it,
// so on those cards the words are the button instead.
const cardA11y = (hasButtons: boolean) => hasButtons ? { accessible: false } : { accessibilityRole: 'button' as const };
const wordsA11y = (hasButtons: boolean, label: string, onPress: () => void) =>
  hasButtons ? { accessible: true, accessibilityRole: 'button' as const, accessibilityLabel: label, onAccessibilityTap: onPress } : {};

/** One result. `picture` replaces the square cover, `right` goes at the end of the line. */
export function ResultCard({ c, url, round, picture, title, badge, sub, right, hasButtons = false, onPress }: {
  c: CoverColors;
  url?: string | null;
  round?: boolean;
  picture?: ReactNode;
  title: string;
  badge?: ReactNode;
  sub?: string | null;
  right?: ReactNode;
  /** `right` has buttons of its own. */
  hasButtons?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      {...cardA11y(hasButtons)}
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {picture ?? <Picture url={url} size={60} round={round} c={c} letter={title} />}
      <View style={s.words} {...wordsA11y(hasButtons, [title, sub].filter(Boolean).join(', '), onPress)}>
        <View style={s.titleRow}>
          <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{title}</Text>
          {badge}
        </View>
        {!!sub && <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </Pressable>
  );
}

/** Marks something you've already logged. */
export function ListendChip({ c }: { c: CoverColors }) {
  return (
    <View style={[s.chip, { backgroundColor: c.chip }]}>
      <FontAwesome name="check" size={11} color={c.text} />
      <Text style={[s.chipText, { color: c.text }]}>Listend</Text>
    </View>
  );
}

/** On a card you tap to add. */
export function AddMark({ c }: { c: CoverColors }) {
  return <View style={[s.log, s.center, { backgroundColor: c.text }]}><FontAwesome name="plus" size={14} color={c.bg} /></View>;
}

/** Save for later and log, on an album you haven't heard yet. */
export function AlbumActions({ c, title, saved, onSave, onLog }: { c: CoverColors; title: string; saved: boolean; onSave: () => void; onLog: () => void }) {
  return (
    <View style={s.actions}>
      <Pressable onPress={onSave} hitSlop={8} accessibilityRole="button" accessibilityLabel={saved ? `Remove ${title} from Want to Listen` : `Save ${title} to Want to Listen`}
        style={({ pressed }) => [s.save, s.center, { opacity: pressed ? 0.5 : 1 }]}>
        <FontAwesome name={saved ? 'bookmark' : 'bookmark-o'} size={18} color={c.text} />
      </Pressable>
      <Pressable onPress={onLog} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Log ${title}`}
        style={({ pressed }) => [s.log, s.center, { backgroundColor: c.text, opacity: pressed ? 0.7 : 1 }]}>
        <FontAwesome name="plus" size={14} color={c.bg} />
      </Pressable>
    </View>
  );
}

function BigButton({ icon, label, bg, text, onPress }: { icon: Icon; label: string; bg: string; text: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [s.big, s.center, { backgroundColor: bg, opacity: pressed ? 0.75 : 1 }]}>
      <FontAwesome name={icon} size={14} color={text} />
      <Text style={[s.bigText, { color: text }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** The best match. `rating` is the member's own: 0 for logged without one, undefined for not logged. */
export function TopResult({ c, url, round, title, sub, rating, buttons, onPress }: {
  c: CoverColors;
  url?: string | null;
  round?: boolean;
  title: string;
  sub?: string | null;
  rating?: number;
  buttons?: { icon: Icon; label: string; onPress: () => void }[];
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      {...cardA11y(!!buttons)}
      style={({ pressed }) => [s.top, { backgroundColor: c.bg, opacity: pressed ? 0.9 : 1 }]}>
      <View style={s.topRow}>
        <Picture url={url} size={buttons ? 128 : 104} round={round} c={c} letter={title} />
        <View style={{ flex: 1 }} {...wordsA11y(!!buttons, ['Top result', title, sub, rating ? `your rating ${rating} out of 10` : null].filter(Boolean).join(', '), onPress)}>
          <Text style={[s.topLabel, { color: c.subtext }]}>Top result</Text>
          <Text style={[s.topTitle, { color: c.text }]} numberOfLines={2}>{title}</Text>
          {!!sub && <Text style={[s.topSub, { color: c.subtext }]} numberOfLines={1}>{sub}</Text>}
          {rating !== undefined && (
            <View style={s.rating}>
              {rating > 0 ? (
                <>
                  <VolumeBars rating={rating} activeColor={c.text} inactiveColor={c.off} heights={BARS} barWidth={4} gap={2.5} />
                  <Text style={[s.ratingText, { color: c.text }]}>{rating}</Text>
                </>
              ) : <ListendChip c={c} />}
            </View>
          )}
        </View>
      </View>
      {buttons && (
        <View style={s.buttons}>
          {buttons.map((b, i) => (
            <BigButton key={b.label} icon={b.icon} label={b.label} onPress={b.onPress} bg={i === 0 ? c.text : c.chip} text={i === 0 ? c.bg : c.text} />
          ))}
        </View>
      )}
    </Pressable>
  );
}

const BARS = [5, 7, 8, 10, 12, 13, 15, 17, 18, 20];

const s = StyleSheet.create({
  center:   { alignItems: 'center', justifyContent: 'center' },
  card:     { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, borderRadius: 18, paddingVertical: 8, paddingLeft: 8, paddingRight: 12, marginHorizontal: 16, marginBottom: 10 },
  words:    { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  title:    { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 },
  sub:      { fontSize: 13.5, fontWeight: '500' },
  chip:     { flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, borderRadius: 15, paddingHorizontal: 11 },
  chipText: { fontSize: 13, fontWeight: '700' },
  actions:  { flexDirection: 'row', alignItems: 'center', gap: 6 },
  save:     { width: 34, height: 34 },
  log:      { width: 34, height: 34, borderRadius: 17 },

  top:        { borderRadius: 22, padding: 14, gap: 14, marginHorizontal: 16, marginBottom: 10 },
  topRow:     { flexDirection: 'row', alignItems: 'center', gap: 14 },
  topLabel:   { fontSize: 13, fontWeight: '700' },
  topTitle:   { fontSize: 24, lineHeight: 27, fontWeight: '800', letterSpacing: -0.8, marginTop: 2 },
  topSub:     { fontSize: 14, fontWeight: '600', marginTop: 2 },
  rating:     { flexDirection: 'row', alignItems: 'flex-end', gap: 7, marginTop: 10 },
  ratingText: { fontSize: 19, lineHeight: 21, fontWeight: '900' },
  buttons:    { flexDirection: 'row', gap: 10 },
  big:        { flex: 1, flexDirection: 'row', gap: 7, height: 44, borderRadius: 22, paddingHorizontal: 10 },
  bigText:    { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
});
