import { ReactNode, memo } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { PickMark } from '@/components/SelectToRemove';
import { useCoverCard } from '@/hooks/useCoverColors';
import type { CoverColors } from '@/lib/coverColor';

/** Fixed, so the library lists can place their rows without measuring. */
export const LIBRARY_HERO_H = Math.max(128, Math.ceil(126 * PixelRatio.getFontScale()));
export const LIBRARY_HERO_GAP = 12;

/**
 * The wide card at the top of My Listend, My Songs and Want to Listen, in the
 * colour of its own cover. `footer` gets those colours for whatever sits under
 * the title (a rating, a button).
 */
export const LibraryHero = memo(function LibraryHero({ artworkUrl, label, title, subtitle, isDark, onPress, onHold, picked, tint, footer }: {
  artworkUrl?: string | null;
  label: string;
  title: string;
  subtitle: string;
  isDark: boolean;
  onPress: () => void;
  onHold?: () => void;
  /** Set while several are being picked: whether this one is. */
  picked?: boolean;
  tint?: string;
  footer?: (c: CoverColors) => ReactNode;
}) {
  const c = useCoverCard(artworkUrl, isDark);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onHold}
      style={({ pressed }) => [s.hero, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {artworkUrl
        ? <ExpoImage source={{ uri: artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" transition={200} />
        : <View style={[s.art, { backgroundColor: c.chip }]} />}
      {picked !== undefined && <View style={s.pick}><PickMark on={picked} colors={{ tint: tint ?? c.text }} /></View>}
      <View style={s.info}>
        <Text style={[s.label, { color: c.subtext }]} numberOfLines={1}>{label}</Text>
        <Text style={[s.title, { color: c.text }]} numberOfLines={footer ? 1 : 2}>{title}</Text>
        <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{subtitle}</Text>
        {footer?.(c)}
      </View>
    </Pressable>
  );
});

const s = StyleSheet.create({
  hero:  { height: LIBRARY_HERO_H, flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, borderRadius: 18, marginBottom: LIBRARY_HERO_GAP },
  art:   { width: 104, height: 104, borderRadius: 10 },
  pick:  { position: 'absolute', left: 12, top: (LIBRARY_HERO_H - 104) / 2, width: 104, height: 104 },
  info:  { flex: 1, gap: 3 },
  label: { fontSize: 12, fontWeight: '600' },
  title: { fontSize: 18, lineHeight: 22, fontWeight: '800', letterSpacing: -0.4 },
  sub:   { fontSize: 13, fontWeight: '500' },
});
