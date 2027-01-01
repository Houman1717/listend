import type { ComponentProps, ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SettingsCard, SettingsRow } from '@/components/SettingsLook';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import type { ColorsShape } from '@/constants/Colors';
import { accentHero } from '@/lib/coverColor';
import type { BellPrefs } from '@/lib/friendActivity';

const OPTIONS: {
  key: keyof BellPrefs;
  icon?: ComponentProps<typeof FontAwesome>['name'];
  drawIcon?: (ink: string) => ReactNode;
  label: string;
  sub: string;
}[] = [
  { key: 'reviews', icon: 'pencil', label: 'Reviews', sub: 'When they write a review' },
  { key: 'ratings', drawIcon: ink => <SpeakerIcon size={15} color={ink} />, label: 'Ratings', sub: 'When they rate an album' },
  { key: 'listens', icon: 'headphones', label: 'Every listen', sub: 'Every album they log' },
];

type Props = {
  visible: boolean;
  onClose: () => void;
  name: string;
  avatarUrl?: string | null;
  prefs: BellPrefs;
  saving: boolean;
  onToggle: (key: keyof BellPrefs, value: boolean) => void;
  onManage: () => void;
  colors: ColorsShape;
};

/**
 * Opens from the bell on a friend's profile: one switch per kind of activity,
 * saved as you flip it. Wears their profile's colours, like the flip streak and
 * average rating sheets. No router in here — Modal is its own tree and
 * router.push silently fails from inside it, so "All friend notifications"
 * hands back to the parent.
 */
export function FriendActivityMenu(props: Props) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {/* Its own provider: a Modal is a separate view tree, so insets are 0 without one */}
      <SafeAreaProvider>
        <Sheet {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({ onClose, name, avatarUrl, prefs, saving, onToggle, onManage, colors }: Props) {
  const insets = useSafeAreaInsets();
  const top = accentHero(colors);

  return (
    <View style={s.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 12 }]}>
        <View style={[s.top, { backgroundColor: top.bg }]}>
          <View style={[s.avatar, { backgroundColor: top.text }]}>
            {avatarUrl
              ? <ExpoImage source={{ uri: avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
              : <Text style={[s.initial, { color: top.bg }]}>{name.replace(/^@/, '').charAt(0).toUpperCase()}</Text>}
          </View>
          <View style={s.words}>
            <Text style={[s.title, { color: top.text }]}>Notifications</Text>
            <Text style={[s.sub, { color: top.subtext }]} numberOfLines={1}>From {name}</Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
            style={({ pressed }) => [s.close, { backgroundColor: top.text, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name="times" size={14} color={top.bg} />
          </Pressable>
        </View>

        <SettingsCard colors={colors} style={s.card}>
          {OPTIONS.map(o => (
            <SettingsRow key={o.key} icon={o.icon} drawIcon={o.drawIcon} title={o.label} sub={o.sub} colors={colors}
              value={prefs[o.key]} onChange={v => onToggle(o.key, v)} disabled={saving} />
          ))}
        </SettingsCard>
        <SettingsCard colors={colors} style={s.card}>
          <SettingsRow icon="sliders" title="All friend notifications" colors={colors} onPress={onManage} />
        </SettingsCard>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:    { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  top:      { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, marginBottom: 16 },
  avatar:   { width: 48, height: 48, borderRadius: 24, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initial:  { fontSize: 20, fontWeight: '800' },
  words:    { flex: 1 },
  title:    { fontSize: 24, fontWeight: '800', letterSpacing: -0.7 },
  sub:      { fontSize: 14, fontWeight: '600', marginTop: 1 },
  close:    { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  card:     { marginBottom: 12 },
});
