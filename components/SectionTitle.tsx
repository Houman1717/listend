import { Pressable, StyleSheet, Text } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';

/** A row's title on Home and Discover. With `onSeeAll` it gets a small arrow, and tapping it opens the full list. */
export function SectionTitle({ title, colors, onSeeAll }: {
  title: string;
  colors: { text: string; subtext: string };
  onSeeAll?: () => void;
}) {
  const label = <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{title}</Text>;
  if (!onSeeAll) return label;
  return (
    <Pressable
      onPress={onSeeAll}
      hitSlop={{ top: 12, bottom: 8, left: 16, right: 24 }}
      accessibilityRole="button"
      accessibilityLabel={`See all ${title}`}
      style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}>
      {label}
      <FontAwesome name="chevron-right" size={13} color={colors.subtext} style={s.arrow} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
  title: { flexShrink: 1, fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  arrow: { marginTop: 2 },
});
