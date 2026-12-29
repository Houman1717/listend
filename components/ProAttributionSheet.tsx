import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import Ionicons from '@expo/vector-icons/Ionicons';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { ColorsShape } from '@/constants/Colors';
import { CoverFan } from '@/components/CoverFan';
import { ProRing } from '@/components/ProRing';
import { accentHero } from '@/lib/coverColor';
import { textOn } from '@/lib/flipStreak';

const PHOTO = 84;

type Props = {
  visible: boolean;
  onClose: () => void;
  onGetPro: () => void;
  name: string;
  avatarUrl?: string | null;
  /** Their Pro theme, for the ring; 'default' is gold. */
  theme: string;
  /** Their top albums' covers, best first. */
  covers: string[];
  colors: ColorsShape;
};

// One line each, so the sheet still fits a small phone.
const PERKS = [
  { icon: 'bar-chart',   label: 'All-time stats',      sub: 'Your genres, decades and streaks' },
  { icon: 'paint-brush', label: 'Your own colours',    sub: 'Match your profile or app to any cover' },
  { icon: 'list',        label: 'Unlimited playlists', sub: 'Free accounts stop at three' },
  { icon: 'plus',        label: 'Plus more',           sub: 'Compare with friends, flip every hour' },
] as const;

/**
 * Explains the tick a viewer just tapped on someone else's profile, and offers
 * the upgrade. This is the only place Pro sells itself off the back of another
 * user's purchase, so it stays short and non-pushy. Wears the profile's own
 * theme, like the flip streak sheet: it's a preview of what Pro gets you.
 *
 * `onGetPro` is a callback rather than a router push on purpose — router
 * navigation from inside a React Native Modal silently no-ops.
 */
export function ProAttributionSheet(props: Props) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {/* Its own provider: a Modal is a separate view tree, so insets are 0 without one */}
      <SafeAreaProvider>
        <Sheet {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({ onClose, onGetPro, name, avatarUrl, theme, covers, colors: c }: Props) {
  const insets = useSafeAreaInsets();
  const top = accentHero(c);
  const onTint = textOn(c.tint);

  return (
    <View style={s.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: c.background, paddingBottom: insets.bottom + 16 }]}>
        <View style={[s.top, { backgroundColor: top.bg }]}>
          <View style={s.topRow}>
            <Ionicons name="checkmark-circle" size={20} color={top.text} />
            <Text style={[s.label, { color: top.text }]} numberOfLines={1}>Listend Pro</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
              style={({ pressed }) => [s.close, { backgroundColor: top.text, opacity: pressed ? 0.7 : 1 }]}>
              <FontAwesome name="times" size={14} color={top.bg} />
            </Pressable>
          </View>
          <View style={s.hero}>
            <ProRing theme={theme} size={PHOTO} on={top.bg} style={s.photo}>
              {avatarUrl
                ? <ExpoImage source={{ uri: avatarUrl }} style={s.photoImg} contentFit="cover" cachePolicy="disk" />
                : <View style={[s.photoImg, s.center, { backgroundColor: c.surface }]}>
                    <Text style={[s.initial, { color: c.text }]}>{name.charAt(0).toUpperCase()}</Text>
                  </View>}
            </ProRing>
            <CoverFan covers={covers} size={80} ring={top.bg} style={s.fan} />
          </View>
          <Text style={[s.title, { color: top.text }]} numberOfLines={2}>{name} has Pro</Text>
          <Text style={[s.sub, { color: top.subtext }]}>Here’s what you’d get too</Text>
        </View>

        <View style={s.body}>
          <View style={[s.card, { backgroundColor: c.surface }]}>
            {PERKS.map(p => (
              <View key={p.label} style={s.perkRow}>
                <View style={[s.perkIcon, s.center, { backgroundColor: c.tint }]}>
                  <FontAwesome name={p.icon} size={15} color={onTint} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.perkLabel, { color: c.text }]}>{p.label}</Text>
                  <Text style={[s.perkSub, { color: c.subtext }]}>{p.sub}</Text>
                </View>
              </View>
            ))}
          </View>

          <Pressable
            onPress={onGetPro}
            accessibilityRole="button"
            style={({ pressed }) => [s.cta, { backgroundColor: c.tint, opacity: pressed ? 0.85 : 1 }]}>
            <Text style={[s.ctaText, { color: onTint }]}>See Listend Pro</Text>
          </Pressable>
          <Pressable
            onPress={onClose}
            hitSlop={6}
            accessibilityRole="button"
            style={({ pressed }) => [s.second, { opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[s.secondText, { color: c.text }]}>Not now</Text>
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
  topRow:   { flexDirection: 'row', alignItems: 'center', gap: 7 },
  label:    { flex: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  close:    { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  hero:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 },
  photo:    { marginLeft: 7 },
  photoImg: { width: PHOTO, height: PHOTO, borderRadius: PHOTO / 2 },
  center:   { alignItems: 'center', justifyContent: 'center' },
  initial:  { fontSize: 34, fontWeight: '800' },
  fan:      { marginRight: 6 },
  title:    { fontSize: 24, fontWeight: '800', letterSpacing: -0.7, marginTop: 16 },
  sub:      { fontSize: 14, fontWeight: '600', marginTop: 2 },

  body:      { paddingHorizontal: 20, paddingTop: 18 },
  card:      { borderRadius: 18, padding: 16, gap: 16 },
  perkRow:   { flexDirection: 'row', alignItems: 'center', gap: 12 },
  perkIcon:  { width: 36, height: 36, borderRadius: 18 },
  perkLabel: { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  perkSub:   { fontSize: 13, lineHeight: 18, marginTop: 1 },
  cta:       { borderRadius: 26, paddingVertical: 16, paddingHorizontal: 20, alignItems: 'center', marginTop: 18 },
  ctaText:   { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  second:    { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12, marginTop: 8 },
  secondText: { fontSize: 15, fontWeight: '700' },
});
