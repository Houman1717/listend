import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ItemSheet, type SheetColors } from '@/components/ItemSheet';
import { PlaylistThumb } from '@/components/PlaylistLook';
import { textOn } from '@/lib/coverColor';
import { useAppColors } from '@/hooks/useAppColors';

export type PlaylistChoice = {
  id: string;
  name: string;
  /** "18 albums", or what went wrong. */
  note: string;
  covers: string[];
  added: boolean;
  busy?: boolean;
};

/** Your playlists, to put one album or song in: tap to add it, tap again to take it out. */
export function PlaylistPickSheet({ visible, item, playlists, empty, colors, sheetBg, onToggle, onClose }: {
  visible: boolean;
  item: { title: string; artist: string; artworkUrl?: string | null };
  playlists: PlaylistChoice[];
  /** Said when there are none. */
  empty: string;
  colors: SheetColors;
  /** The sheet's own colour, on a page painted in a cover's colour. */
  sheetBg?: string;
  onToggle: (choice: PlaylistChoice) => void;
  onClose: () => void;
}) {
  const app = useAppColors();
  const insets = useSafeAreaInsets();
  const bg = sheetBg ?? app.sheet;
  return (
    <ItemSheet visible={visible} title="Add to playlist" item={item} colors={colors} bg={bg} onClose={onClose}>
      <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={[s.list, { paddingBottom: insets.bottom + 16 }]} showsVerticalScrollIndicator={false}>
        {playlists.length === 0 && (
          <View style={[s.empty, { backgroundColor: colors.surface }]}>
            <FontAwesome name="list" size={22} color={colors.subtext} />
            <Text style={[s.emptyText, { color: colors.subtext }]}>{empty}</Text>
          </View>
        )}
        {playlists.map(p => (
          <Pressable
            key={p.id}
            onPress={() => onToggle(p)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: p.added, busy: p.busy }}
            accessibilityLabel={`${p.name}, ${p.note}`}
            style={({ pressed }) => [s.row, { backgroundColor: colors.surface, opacity: pressed || p.busy ? 0.6 : 1 }]}>
            <PlaylistThumb urls={p.covers} size={56} colors={{ fill: bg, ink: colors.subtext }} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{p.name}</Text>
              <Text style={[s.note, { color: colors.subtext }]} numberOfLines={1}>{p.note}</Text>
            </View>
            <View style={[s.mark, { backgroundColor: p.added ? colors.tint : bg }]}>
              <FontAwesome name={p.added ? 'check' : 'plus'} size={14} color={p.added ? textOn(colors.tint) : colors.text} />
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </ItemSheet>
  );
}

const s = StyleSheet.create({
  list:      { paddingHorizontal: 16, gap: 8 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, borderRadius: 18, paddingVertical: 8, paddingLeft: 8, paddingRight: 14 },
  name:      { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  note:      { fontSize: 13.5, fontWeight: '500' },
  mark:      { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  empty:     { alignItems: 'center', gap: 10, borderRadius: 18, paddingVertical: 28, paddingHorizontal: 24 },
  emptyText: { fontSize: 15, lineHeight: 21, textAlign: 'center' },
});
