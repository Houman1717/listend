import { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useCoverCard } from '@/hooks/useCoverColors';
import { PlaylistThumb } from '@/components/PlaylistLook';
import VolumeBars from '@/components/VolumeBars';

type Colors = { text: string; subtext: string; surface: string };
const THUMB = 52;

/** The day a stretch of activity belongs to. */
export function DayHeading({ label, colors, first }: { label: string; colors: Colors; first?: boolean }) {
  return <Text style={[s.day, { color: colors.text, marginTop: first ? 4 : 18 }]}>{label}</Text>;
}

/** Cover, or a round photo for people and artists. */
export function ActivityThumb({ url, round, label, colors }: { url?: string | null; round?: boolean; label: string; colors: Colors }) {
  const shape = [s.thumb, round && s.round];
  return url
    ? <ExpoImage source={{ uri: url }} style={shape} contentFit="cover" cachePolicy="disk" />
    : <View style={[shape, s.center, { backgroundColor: colors.surface }]}><Text style={[s.initial, { color: colors.subtext }]}>{label.charAt(0).toUpperCase()}</Text></View>;
}

/** One thing that happened: what it was about, and underneath, what was done. */
export function ActivityLine({ thumb, title, badge, sub, right, colors, onPress }: {
  thumb: ReactNode;
  title: string;
  badge?: ReactNode;
  sub: ReactNode;
  right?: ReactNode;
  colors: Colors;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.line, { opacity: pressed ? 0.7 : 1 }]}>
      {thumb}
      <View style={s.info}>
        <View style={s.titleRow}>
          <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{title}</Text>
          {badge}
        </View>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{sub}</Text>
      </View>
      {right}
    </Pressable>
  );
}

/** Several of the same thing on one day, folded into a line that opens up. */
export function ActivityStack({ title, names, urls, round, open, colors, onPress }: {
  title: string;
  names: string[];
  urls: string[];
  round?: boolean;
  open: boolean;
  colors: Colors;
  onPress: () => void;
}) {
  // Long names get one, so "and 3 more" is never what's cut off.
  const shown = names.slice(0, names.slice(0, 2).join('').length > 24 ? 1 : 2);
  const rest = names.length - shown.length;
  return (
    <ActivityLine
      thumb={round
        ? <ActivityThumb url={urls[0]} round label={names[0]} colors={colors} />
        : <PlaylistThumb urls={urls} size={THUMB} icon="music" colors={{ fill: colors.surface, ink: colors.subtext }} />}
      title={title}
      sub={`${shown.join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`}
      right={<FontAwesome name={open ? 'chevron-up' : 'chevron-down'} size={12} color={colors.subtext} />}
      colors={colors}
      onPress={onPress}
    />
  );
}

/** A review or rating, in the colour of its cover. `top` goes above it, on the same colour. */
export function ActivityCard({ top, label, artworkUrl, title, artist, rating, review, isDark, onPress }: {
  top?: (c: ReturnType<typeof useCoverCard>) => ReactNode;
  label: string;
  artworkUrl?: string;
  title: string;
  artist: string;
  rating: number;
  review?: string;
  isDark: boolean;
  onPress: () => void;
}) {
  const c = useCoverCard(artworkUrl, isDark);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {top?.(c)}
      <View style={s.cardRow}>
        {artworkUrl
          ? <ExpoImage source={{ uri: artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
          : <View style={[s.art, s.center, { backgroundColor: c.chip }]}><FontAwesome name="music" size={20} color={c.subtext} /></View>}
        <View style={s.info}>
          <Text style={[s.label, { color: c.subtext }]}>{label}</Text>
          <Text style={[s.cardTitle, { color: c.text }]} numberOfLines={1}>{title}</Text>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{artist}</Text>
          {rating > 0 && (
            <View style={s.rating}>
              <SpeakerIcon rating={rating} offColor={c.off} size={11} color={c.text} />
              <VolumeBars rating={rating} activeColor={c.text} inactiveColor={c.off} />
              <Text style={[s.score, { color: c.text }]}>{rating}</Text>
            </View>
          )}
          {!!review && <Text style={[s.review, { color: c.text }]} numberOfLines={2}>{review}</Text>}
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  day:      { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, marginHorizontal: 16, marginBottom: 6 },
  thumb:    { width: THUMB, height: THUMB, borderRadius: 10 },
  round:    { borderRadius: THUMB / 2 },
  center:   { alignItems: 'center', justifyContent: 'center' },
  initial:  { fontSize: 18, fontWeight: '700' },

  line:     { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 16, paddingVertical: 7 },
  info:     { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title:    { flexShrink: 1, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  sub:      { fontSize: 13 },

  card:      { gap: 10, padding: 12, borderRadius: 18, marginHorizontal: 16, marginVertical: 6 },
  cardRow:   { flexDirection: 'row', alignItems: 'center', gap: 12 },
  art:       { width: 84, height: 84, borderRadius: 10 },
  label:     { fontSize: 12, fontWeight: '600' },
  cardTitle: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  rating:    { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 },
  score:     { fontSize: 13, fontWeight: '800' },
  review:    { fontSize: 14, lineHeight: 19, marginTop: 4 },
});
