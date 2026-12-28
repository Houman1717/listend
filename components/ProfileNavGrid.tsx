import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { ColorsShape } from '@/constants/Colors';
import { accentHero } from '@/lib/coverColor';

// The small two-across buttons under a profile's Top 5s (My Listend, Sessions…).
// Shared by your own Listend tab and other people's profiles; both pass their
// own theme colours in.

export function ProfileNavGrid({ children }: { children: ReactNode }) {
  return <View style={s.grid}>{children}</View>;
}

export function ProfileNavButton({ icon, label, count, wide, onPress, colors }: {
  /** `record` is drawn, as there's no vinyl among the icons. */
  icon: ComponentProps<typeof FontAwesome>['name'] | 'record';
  label: string;
  /** Left out when there's nothing to count, or it isn't known yet. */
  count?: number | string | null;
  /** Full width, for an odd one out at the end. */
  wide?: boolean;
  onPress: () => void;
  colors: ColorsShape;
}) {
  const accent = accentHero(colors);
  // One size for every label, set by the longest ("Recent Activity", ~106 wide
  // at 14): left to shrink one by one, they came out at different sizes.
  const { width } = useWindowDimensions();
  const room = (width - 40) * 0.488 - 61;
  const fontSize = Math.min(14, Math.floor((140 * room) / 108) / 10);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, count].filter(x => x != null).join(', ')}
      style={({ pressed }) => [s.button, wide && s.wide, { backgroundColor: colors.card, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[s.icon, { backgroundColor: accent.bg }]}>
        {icon === 'record' ? (
          <View style={[s.record, { backgroundColor: accent.text }]}>
            <View style={[s.recordLabel, { backgroundColor: accent.bg }]} />
          </View>
        ) : <FontAwesome name={icon} size={15} color={accent.text} />}
      </View>
      <View style={s.words}>
        <Text style={[s.label, { color: colors.text, fontSize }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text>
        {count != null ? (
          <Text style={[s.count, { color: colors.subtext }]} numberOfLines={1}>{count}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  grid:   { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginHorizontal: 20, marginTop: 20 },
  button: { width: '48.8%', height: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 9, paddingRight: 10 },
  wide:   { width: '100%' },
  icon:   { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  record: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  recordLabel: { width: 7, height: 7, borderRadius: 3.5 },
  words:  { flex: 1 },
  label:  { fontWeight: '700' },
  count:  { fontSize: 12, fontWeight: '600', marginTop: 1 },
});
