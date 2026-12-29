import { useCallback, useEffect, useState } from 'react';
import { Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { textOn } from '@/lib/coverColor';
import type { ColorsShape } from '@/constants/Colors';

// Removing several albums, songs or playlists at once from My Listend, My Songs
// and My Playlists: hold one (or tap Select at the top), tap the rest, remove them
// together.

/** What's picked. `picked` is null while the page isn't selecting. */
export function useSelection() {
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const start  = useCallback((id?: string) => setPicked(new Set(id ? [id] : [])), []);
  const stop   = useCallback(() => setPicked(null), []);
  const toggle = useCallback((id: string) => setPicked(prev => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);

  // Android's back button stops selecting instead of leaving the page.
  const on = picked !== null;
  useEffect(() => {
    if (!on) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { stop(); return true; });
    return () => sub.remove();
  }, [on, stop]);

  return { picked, start, stop, toggle };
}

/** The page's top-right button. */
export function SelectButton({ colors, onPress }: { colors: ColorsShape; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button" style={({ pressed }) => [s.top, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[s.topText, { color: colors.text }]}>Select</Text>
    </Pressable>
  );
}

/** The tick on a cover. */
export function PickMark({ on, colors, middle }: {
  on: boolean;
  colors: { tint: string };
  /** In the middle of a small cover, rather than its corner. */
  middle?: boolean;
}) {
  return (
    <View
      pointerEvents="none"
      style={[s.mark, middle ? s.middle : s.corner, on
        ? { backgroundColor: colors.tint, borderColor: colors.tint }
        : { backgroundColor: 'rgba(0,0,0,0.35)', borderColor: '#FFFFFF' }]}>
      {on && <Ionicons name="checkmark" size={16} color={textOn(colors.tint)} />}
    </View>
  );
}

/** Along the bottom while selecting. */
export function SelectBar({ count, noun, only, verb = 'Remove', warning, colors, onCancel, onRemove }: {
  count: number;
  noun: 'album' | 'song' | 'playlist';
  /** The title, when just one is picked. */
  only?: string;
  verb?: 'Remove' | 'Delete';
  /** What the confirmation says will happen, when it isn't ratings and reviews going. */
  warning?: string;
  colors: ColorsShape;
  onCancel: () => void;
  onRemove: () => void;
}) {
  const insets = useSafeAreaInsets();
  const what = `${count} ${noun}${count === 1 ? '' : 's'}`;
  const red = colors.isDark ? '#C0392B' : '#8B1A1A';

  function confirm() {
    Alert.alert(
      only ? `${verb} "${only}"?` : `${verb} ${what}?`,
      warning ?? `Your ratings and reviews for ${count === 1 ? 'it' : 'them'} will be deleted, including any re-listens. This can't be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: verb, style: 'destructive', onPress: onRemove },
      ],
    );
  }

  return (
    <View style={[s.bar, { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: insets.bottom + 10 }]}>
      <Pressable
        onPress={onCancel}
        accessibilityRole="button"
        style={({ pressed }) => [s.btn, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
        <Text style={[s.btnText, { color: colors.text }]}>Cancel</Text>
      </Pressable>
      <Pressable
        onPress={confirm}
        disabled={count === 0}
        accessibilityRole="button"
        accessibilityState={{ disabled: count === 0 }}
        style={({ pressed }) => [s.btn, s.remove, { backgroundColor: count === 0 ? colors.surface : red, opacity: pressed ? 0.8 : 1 }]}>
        <Text style={[s.btnText, { color: count === 0 ? colors.subtext : '#FFFFFF' }]} numberOfLines={1}>
          {count === 0 ? `Tap ${noun}s to select` : `${verb} ${what}`}
        </Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  top:     { height: 36, paddingHorizontal: 8, justifyContent: 'center' },
  topText: { fontSize: 16, fontWeight: '600' },
  mark:    { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  corner:  { top: 6, right: 6 },
  middle:  { top: '50%', left: '50%', marginTop: -12, marginLeft: -12 },
  bar:     { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  btn:     { height: 48, borderRadius: 24, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  remove:  { flex: 1 },
  btnText: { fontSize: 16, fontWeight: '700' },
});
