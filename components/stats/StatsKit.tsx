import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useCoverColors } from '@/hooks/useCoverColors';
import { accentHero, blend, type CoverColors } from '@/lib/coverColor';
import VolumeBars from '@/components/VolumeBars';
import { nearestHalf } from '@/lib/volume';

// What every tab of My Stats is built from: a headline that says the stat in
// words, cards in the theme's colour, and cards in an album's or artist's own.

export type StatsColors = {
  text: string; subtext: string; textMuted: string; tint: string; hero?: string;
  background: string; surface: string; elevated: string; border: string; isDark: boolean;
};

const CHART_H = 118;

export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** 8 → "8", 7.46 → "7.5". */
export const score = (n: number) => (Math.round(n * 10) % 10 === 0 ? String(Math.round(n)) : n.toFixed(1));

/** A cover's colours, or the theme's card until they're known. */
export function useStatCover(artworkUrl: string | null | undefined, colors: StatsColors): CoverColors {
  return useCoverColors(artworkUrl) ?? {
    bg: colors.surface, text: colors.text, subtext: colors.subtext, chip: colors.border, off: colors.border, isDark: colors.isDark,
  };
}

export function StatsHeading({ title, sub, colors, first = false }: {
  title: string; sub?: string; colors: StatsColors;
  /** At the top of a tab: no space above. */
  first?: boolean;
}) {
  return (
    <View style={[s.heading, first && { marginTop: 0 }]}>
      <Text style={[s.headingText, { color: colors.text }]} accessibilityRole="header">{title}</Text>
      {!!sub && <Text style={[s.sub, { color: colors.subtext }]}>{sub}</Text>}
    </View>
  );
}

/** The headline inside a card. */
export function CardTitle({ title, sub, colors }: { title: string; sub?: string; colors: StatsColors }) {
  return (
    <View style={{ gap: 1 }}>
      <Text style={[s.cardTitle, { color: colors.text }]} accessibilityRole="header">{title}</Text>
      {!!sub && <Text style={[s.sub, { color: colors.subtext }]}>{sub}</Text>}
    </View>
  );
}

export function StatsCard({ children, colors, style }: { children: ReactNode; colors: StatsColors; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, { backgroundColor: colors.surface }, style]}>{children}</View>;
}

export function Cover({ uri, colors, style }: { uri?: string | null; colors: StatsColors; style: object }) {
  return uri
    ? <ExpoImage source={{ uri }} style={style} contentFit="cover" cachePolicy="disk" transition={150} />
    : <View style={[style, { backgroundColor: colors.border }]} />;
}

export function ArtistPic({ name, uri, size, colors, ring }: {
  name: string; uri?: string | null; size: number; colors: StatsColors; ring?: string;
}) {
  const shape = { width: size, height: size, borderRadius: size / 2, borderWidth: ring ? 3 : 0, borderColor: ring };
  if (uri) return <ExpoImage source={{ uri }} style={shape} contentFit="cover" cachePolicy="disk" transition={150} />;
  return (
    <View style={[shape, { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }]}>
      <Text style={{ color: colors.subtext, fontSize: size * 0.38, fontWeight: '800' }}>{name.trim().charAt(0).toUpperCase()}</Text>
    </View>
  );
}

/** A wide card in the colour of its picture. `children` get those colours. */
export function PictureCard({ uri, label, title, round = false, size = 104, colors, onPress, children }: {
  uri?: string | null; label: string; title: string;
  /** An artist's photo rather than a cover. */
  round?: boolean;
  size?: number;
  colors: StatsColors; onPress?: () => void;
  children?: (c: CoverColors) => ReactNode;
}) {
  const c = useStatCover(uri, colors);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [s.picture, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {round
        ? <ArtistPic name={title} uri={uri} size={size} colors={colors} />
        : <Cover uri={uri} colors={colors} style={{ width: size, height: size, borderRadius: 13 }} />}
      <View style={s.pictureInfo}>
        <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{label}</Text>
        <Text style={[s.pictureTitle, { color: c.text }]} numberOfLines={2}>{title}</Text>
        {children?.(c)}
      </View>
    </Pressable>
  );
}

/** A card in the theme's strong colour, for the number a tab opens with. */
export function AccentCard({ children, colors, style }: {
  children: (c: { bg: string; text: string; subtext: string }) => ReactNode; colors: StatsColors; style?: StyleProp<ViewStyle>;
}) {
  const c = accentHero(colors);
  return <View style={[s.card, { backgroundColor: c.bg }, style]}>{children(c)}</View>;
}

/** "You ▂▄▆ 8": a name, its volume bars and the number. */
export function ScoreLine({ name, value, c }: { name: string; value: number; c: { text: string; off: string } }) {
  return (
    <View style={s.scoreLine}>
      <Text style={[s.scoreName, { color: c.text }]} numberOfLines={1}>{name}</Text>
      <VolumeBars rating={nearestHalf(value)} activeColor={c.text} inactiveColor={c.off} heights={SCORE_BARS} barWidth={3.5} gap={1.5} />
      <Text style={[s.scoreValue, { color: c.text }]}>{score(value)}</Text>
    </View>
  );
}
const SCORE_BARS = [4, 5, 7, 9, 10, 12, 14, 16, 18, 20];

export type Column = { key: number; label: string; value: number; text: string; cover?: string | null };

/** A column chart with one column lit, wearing a cover. */
export function ColumnChart({ columns, lit, max, onPress, describe, colors }: {
  columns: Column[];
  /** Key of the lit column, or of each one that ties. */
  lit: number | number[] | null;
  /** The value of a full-height column. */
  max: number;
  /** Return nothing to make a column plain. */
  onPress?: (key: number) => (() => void) | undefined;
  describe?: (c: Column) => string;
  colors: StatsColors;
}) {
  const [width, setWidth] = useState(0);
  const gap = columns.length > 8 ? 6 : 8;
  const colW = width > 0 ? (width - gap * (columns.length - 1)) / columns.length : 0;
  const quiet = blend(colors.tint, colors.surface, 0.62);
  const lights = Array.isArray(lit) ? lit : [lit];
  return (
    <View style={[s.chart, { gap }]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
      {colW > 0 && columns.map(c => {
        const on = lights.includes(c.key) && c.value > 0;
        const h = c.value > 0 ? Math.max((c.value / Math.max(max, 1)) * CHART_H, 9) : 6;
        const press = onPress?.(c.key);
        return (
          <Pressable
            key={c.key}
            onPress={press}
            disabled={!press}
            accessibilityRole={press ? 'button' : undefined}
            accessibilityLabel={describe?.(c)}
            style={({ pressed }) => [s.column, { width: colW, opacity: pressed ? 0.6 : 1 }]}>
            {!!c.text && <Text style={[s.columnValue, { color: colors.text, width: colW + 20 }]} numberOfLines={1}>{c.text}</Text>}
            <View style={[s.columnBar, { height: h, backgroundColor: on ? colors.tint : quiet, borderRadius: Math.min(8, h / 2) }]}>
              {on && !!c.cover && h >= colW && (
                <ExpoImage source={{ uri: c.cover }} style={{ width: colW - 6, height: colW - 6, borderRadius: 5, margin: 3 }} contentFit="cover" cachePolicy="disk" />
              )}
            </View>
            <Text style={[s.columnLabel, { color: on ? colors.text : colors.subtext }]} numberOfLines={1}>{c.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Covers in a row, with a line under each, e.g. "10 vs 7". */
export function CoverRow({ items, colors }: {
  items: { key: string; uri?: string | null; title: string; strong: string; rest: string;
    /** A last line, e.g. the artist. */
    sub?: string;
    onPress: () => void;
  }[];
  colors: StatsColors;
}) {
  return (
    <StatsCard colors={colors} style={s.rowCard}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row}>
        {items.map(i => (
          <Pressable key={i.key} onPress={i.onPress} accessibilityRole="button" style={({ pressed }) => [s.rowItem, { opacity: pressed ? 0.7 : 1 }]}>
            <Cover uri={i.uri} colors={colors} style={s.rowCover} />
            <Text style={[s.rowTitle, { color: colors.text }]} numberOfLines={1}>{i.title}</Text>
            <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}><Text style={{ color: colors.text, fontWeight: '800' }}>{i.strong}</Text>{i.rest}</Text>
            {!!i.sub && <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{i.sub}</Text>}
          </Pressable>
        ))}
      </ScrollView>
    </StatsCard>
  );
}

/** Small numbers side by side. */
export function MiniStats({ items, colors }: { items: { value: string | number; label: string }[]; colors: StatsColors }) {
  return (
    <View style={s.minis}>
      {items.map(i => (
        <View key={i.label} style={[s.mini, { backgroundColor: colors.surface }]}>
          <Text style={[s.miniValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{i.value}</Text>
          <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** A line of text on a card, where there's nothing to show yet. */
export function StatsNote({ text, colors }: { text: string; colors: StatsColors }) {
  return <StatsCard colors={colors}><Text style={[s.sub, { color: colors.subtext }]}>{text}</Text></StatsCard>;
}

export function SeeAll({ label, colors, onPress }: { label: string; colors: StatsColors; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" style={({ pressed }) => [s.seeAll, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={{ color: colors.tint, fontSize: 14, fontWeight: '700' }}>{label}</Text>
      <FontAwesome name="chevron-right" size={11} color={colors.tint} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  heading:      { marginTop: 12, marginBottom: -2, gap: 2 },
  headingText:  { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.7 },
  sub:          { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  card:         { borderRadius: 22, padding: 16 },
  picture:      { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 22, padding: 13 },
  pictureInfo:  { flex: 1, gap: 2 },
  pictureTitle: { fontSize: 20, lineHeight: 24, fontWeight: '800', letterSpacing: -0.5 },
  cardTitle:    { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.6 },
  scoreLine:    { flexDirection: 'row', alignItems: 'center', gap: 9 },
  scoreName:    { width: 68, fontSize: 13.5, fontWeight: '700' },
  scoreValue:   { fontSize: 17, fontWeight: '800' },
  chart:        { flexDirection: 'row', alignItems: 'flex-end', height: CHART_H + 42 },
  column:       { alignItems: 'center', gap: 4 },
  columnBar:    { alignSelf: 'stretch', overflow: 'hidden' },
  columnValue:  { fontSize: 12.5, fontWeight: '800', textAlign: 'center' },
  columnLabel:  { fontSize: 13, fontWeight: '700' },
  rowCard:      { paddingHorizontal: 0, paddingVertical: 14 },
  row:          { gap: 11, paddingHorizontal: 14 },
  rowItem:      { width: 104 },
  rowCover:     { width: 104, height: 104, borderRadius: 12 },
  rowTitle:     { fontSize: 14, fontWeight: '700', marginTop: 6 },
  minis:        { flexDirection: 'row', gap: 10 },
  mini:         { flex: 1, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 13 },
  miniValue:    { fontSize: 24, lineHeight: 29, fontWeight: '800', letterSpacing: -0.9 },
  seeAll:       { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
});
