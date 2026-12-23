import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { ColorsShape } from '@/constants/Colors';
import { accentHero } from '@/lib/coverColor';

// The small two-across buttons under a profile's Top 5s (My Listend, Sessions…).
// Shared by your own Listend tab and other people's profiles; both pass their
// own theme colours in.

export function ProfileNavGrid({ children }: { children: ReactNode }) {
  return <View style={s.grid}>{children}</View>;
}

export function ProfileNavButton({ icon, label, count, badge, wide, onPress, colors }: {
  icon: ComponentProps<typeof FontAwesome>['name'];
  label: string;
  /** Left out when there's nothing to count, or it isn't known yet. */
  count?: number | string | null;
  /** Unread messages: shown as a pill in place of the count. */
  badge?: number;
  /** Full width, for an odd one out at the end. */
  wide?: boolean;
  onPress: () => void;
  colors: ColorsShape;
}) {
  const accent = accentHero(colors);
  const hasBadge = !!badge && badge > 0;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, hasBadge ? `${badge} unread` : count].filter(x => x != null).join(', ')}
      style={({ pressed }) => [s.button, wide && s.wide, { backgroundColor: colors.card, opacity: pressed ? 0.6 : 1 }]}>
      <View style={[s.icon, { backgroundColor: accent.bg }]}>
        <FontAwesome name={icon} size={15} color={accent.text} />
      </View>
      <Text style={[s.label, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>{label}</Text>
      {hasBadge ? (
        <View style={[s.badge, { backgroundColor: accent.bg }]}>
          <Text style={[s.badgeText, { color: accent.text }]}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : count != null ? (
        <Text style={[s.count, { color: colors.subtext }]}>{count}</Text>
      ) : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  grid:   { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 8, marginHorizontal: 20, marginTop: 20 },
  button: { width: '48.8%', height: 54, borderRadius: 14, flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 9, paddingRight: 11 },
  wide:   { width: '100%' },
  icon:   { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  label:  { flex: 1, fontSize: 14, fontWeight: '700' },
  count:  { fontSize: 13, fontWeight: '700' },
  badge:  { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '800' },
});
