import { StyleSheet, View, Text, Pressable } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { CoverMosaic, mosaicCovers, MIN_MOSAIC_COVERS } from '@/components/CoverMosaic';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { accentHero } from '@/lib/coverColor';

// The opening card of Month and Year in Review (and My Stats, including the
// free tease): the period's best covers in full colour, over a solid strip of
// the theme's colour with the big number and how it compares with the period
// before. With too few covers for a wall, a solid block with a fan of them.

export function ReviewHero({
  label,
  albums,
  value,
  caption,
  previousCount,
  previousLabel = '',
  note,
  onPress,
  colors,
}: {
  /** "2026" or "October 2026". */
  label: string;
  albums: LoggedAlbum[];
  /** The big number; defaults to the album count. */
  value?: string | number;
  /** Under the number; defaults to "albums logged". */
  caption?: string;
  /** Albums logged in the period before; omitted when there was none. */
  previousCount?: number;
  /** "2025" or "September". */
  previousLabel?: string;
  /** Chip text when there's no comparison, e.g. "Since Jun 2022". */
  note?: string;
  onPress?: () => void;
  colors: { tint: string; background: string; text: string; hero?: string };
}) {
  const c = accentHero(colors);
  const count = albums.length;
  const big = String(value ?? count);
  let comparison = note ?? '';
  if (previousCount != null && previousCount > 0) {
    const diff = count - previousCount;
    comparison = diff > 0 ? `↑ ${diff} more than ${previousLabel}`
      : diff < 0 ? `↓ ${-diff} fewer than ${previousLabel}`
      : `Same as ${previousLabel}`;
  }

  const sub = caption ?? (count === 1 ? 'album logged' : 'albums logged');
  const covers = mosaicCovers(albums);

  if (covers.length >= MIN_MOSAIC_COVERS) {
    return (
      <Pressable
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [s.wall, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
        <View style={s.covers}><CoverMosaic covers={covers} dim={0} /></View>
        <View style={s.strip}>
          <Text style={[s.wallCount, { color: c.text }]}>{big}</Text>
          <View style={{ flex: 1 }}>
            <Text style={[s.label, { color: c.text }]} numberOfLines={1}>{sub}</Text>
            <Text style={[s.wallNote, { color: c.text }]} numberOfLines={1}>{comparison || label}</Text>
          </View>
        </View>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <View style={s.row}>
        <View style={s.words}>
          <Text style={[s.label, { color: c.text }]} numberOfLines={1}>{label}</Text>
          <Text style={[s.count, { color: c.text }, big.length > 3 && s.countLong]} numberOfLines={1}>{big}</Text>
          <Text style={[s.sub, { color: c.text }]}>{sub}</Text>
        </View>
        <CoverFan covers={fanCovers(albums)} size={82} ring={c.bg} />
      </View>
      {comparison ? (
        <View style={[s.chip, { backgroundColor: c.text }]}>
          <Text style={[s.chipText, { color: c.bg }]} numberOfLines={1}>{comparison}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    borderRadius: 24,
    paddingVertical: 20,
    paddingLeft: 20,
    paddingRight: 22,
  },
  wall:      { borderRadius: 24, overflow: 'hidden' },
  covers:    { height: 172, overflow: 'hidden' },
  strip:     { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  wallCount: { fontSize: 56, lineHeight: 62, fontWeight: '800', letterSpacing: -2.5 },
  wallNote:  { fontSize: 13.5, fontWeight: '600', marginTop: 1 },
  row:      { flexDirection: 'row', alignItems: 'center', gap: 8 },
  words:    { flex: 1, alignItems: 'flex-start' },
  label:    { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  count:    { fontSize: 76, fontWeight: '800', letterSpacing: -3.5, lineHeight: 82 },
  // Four digits and up, so it clears the covers.
  countLong: { fontSize: 54, letterSpacing: -2.5, lineHeight: 62 },
  sub:      { fontSize: 15, fontWeight: '700' },
  chip:     { alignSelf: 'flex-start', marginTop: 12, paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  chipText: { fontSize: 12.5, fontWeight: '700' },
});
