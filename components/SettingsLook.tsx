import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { accentHero } from '@/lib/coverColor';

// The settings pages, built from the profile's own parts: its solid top (gold,
// or the Pro theme's colour) and the square icons of its buttons.

type Colors = { background: string; surface: string; text: string; subtext: string; tint: string; border: string; hero?: string };
type Icon = ComponentProps<typeof FontAwesome>['name'];

/** Header options that carry on the solid top. Also for a page's loading state. */
export function settingsHeader(colors: Colors) {
  const top = accentHero(colors);
  return { headerStyle: { backgroundColor: top.bg }, headerTintColor: top.text, headerShadowVisible: false };
}

/** Goes first in the page's ScrollView. */
export function SettingsTop({ title, sub, colors, children }: { title?: string; sub?: string; colors: Colors; children?: ReactNode }) {
  const top = accentHero(colors);
  return (
    <>
      <Stack.Screen options={settingsHeader(colors)} />
      <CoverStatusBar cover={top} />
      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[s.overscroll, { backgroundColor: top.bg }]} />
      <View style={[s.top, { backgroundColor: top.bg }]}>
        {title ? <Text style={[s.topTitle, { color: top.text }]}>{title}</Text> : null}
        {sub ? <Text style={[s.topSub, { color: top.subtext }]}>{sub}</Text> : null}
        {children}
      </View>
    </>
  );
}

export function SettingsIcon({ name, colors, color, children }: { name?: Icon; colors: Colors; color?: string; children?: (ink: string) => ReactNode }) {
  const top = accentHero(color ? { ...colors, tint: color, hero: undefined } : colors);
  return (
    <View style={[s.icon, { backgroundColor: top.bg }]}>
      {name ? <FontAwesome name={name} size={15} color={top.text} /> : children?.(top.text)}
    </View>
  );
}

export function SettingsHeading({ label, colors }: { label: string; colors: Colors }) {
  return <Text style={[s.heading, { color: colors.text }]}>{label}</Text>;
}

export function SettingsCard({ colors, style, children }: { colors: Colors; style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return <View style={[s.card, { backgroundColor: colors.surface }, style]}>{children}</View>;
}

/** A switch, or something to open. */
export function SettingsRow({ icon, drawIcon, title, sub, colors, value, onChange, disabled, onPress }: {
  icon?: Icon;
  /** Instead of `icon`, for one FontAwesome doesn't have. */
  drawIcon?: (ink: string) => ReactNode;
  title: string;
  sub?: string;
  colors: Colors;
  value?: boolean;
  onChange?: (value: boolean) => void;
  disabled?: boolean;
  onPress?: () => void;
}) {
  return (
    // Not one element when it holds a switch, or screen readers can't reach the switch.
    <Pressable onPress={onPress} disabled={!onPress} accessible={!!onPress} style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}>
      <SettingsIcon name={icon} colors={colors}>{drawIcon}</SettingsIcon>
      <View style={s.rowText}>
        <Text style={[s.rowTitle, { color: colors.text }]}>{title}</Text>
        {sub ? <Text style={[s.rowSub, { color: colors.subtext }]}>{sub}</Text> : null}
      </View>
      {onChange
        ? <Switch value={value} onValueChange={onChange} disabled={disabled} accessibilityLabel={title}
            trackColor={{ false: `${colors.subtext}55`, true: accentHero(colors).bg }} ios_backgroundColor={`${colors.subtext}55`} thumbColor="#fff" />
        : <FontAwesome name="chevron-right" size={13} color={colors.subtext} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  overscroll: { position: 'absolute', top: -600, left: 0, right: 0, height: 600 },
  top:      { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, marginBottom: 24 },
  topTitle: { fontSize: 26, lineHeight: 32, fontWeight: '800', letterSpacing: -0.7 },
  topSub:   { fontSize: 14, lineHeight: 20, fontWeight: '500', marginTop: 4 },

  heading: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, marginHorizontal: 20, marginBottom: 10 },
  card:    { borderRadius: 18, marginHorizontal: 16, marginBottom: 26, paddingVertical: 4 },
  row:     { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 14, paddingVertical: 11 },
  icon:    { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1 },
  rowTitle:{ fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  rowSub:  { fontSize: 13, lineHeight: 18, marginTop: 2 },
});
