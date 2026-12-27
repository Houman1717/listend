import { Modal, View, Text, Pressable, StyleSheet } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { accentHero } from '@/lib/coverColor';
import { RatingChart, type RatedAlbum } from '@/components/RatingChart';

export type { RatedAlbum };

// The sheet behind a profile's "Avg rating": the average with its volume
// meter on the profile's own solid colour, over the shared Rating Breakdown
// chart (also on My Stats and the month / year recaps).
//
// Replaced a full-width list of thin bars inside a SafeAreaView — in a Modal
// that SafeAreaView overrode the sheet's padding, so the close button and the
// bottom row ran into the screen edges.

type SheetColors = { background: string; text: string; subtext: string; tint: string; border: string; hero?: string };

export function RatingBreakdownSheet(props: {
  visible: boolean;
  onClose: () => void;
  avgRating: string;
  /** Rated albums only. */
  albums: RatedAlbum[];
  /** Whose: "your" on your own profile, "their" on someone else's. */
  whose: 'your' | 'their';
  /** Parent closes the sheet and navigates (no router inside a Modal). */
  onAlbumPress: (album: RatedAlbum) => void;
  colors: SheetColors;
}) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose}>
      {/* Its own provider: a Modal is a separate view tree, so insets are 0 without one */}
      <SafeAreaProvider>
        <Sheet {...props} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({ onClose, avgRating, albums, whose, onAlbumPress, colors }: Parameters<typeof RatingBreakdownSheet>[0]) {
  const insets = useSafeAreaInsets();
  // The same solid top as the profile it opens from, Pro theme included.
  const top = accentHero(colors);

  const avgNum = Number(avgRating);

  return (
    <View style={s.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom + 20 }]}>
        <View style={[s.top, { backgroundColor: top.bg }]}>
          <View style={s.topInfo}>
            <Text style={[s.label, { color: top.text }]}>{whose === 'your' ? 'Your' : 'Their'} average rating</Text>
            <View style={s.avgRow}>
              <Text style={[s.avgValue, { color: top.text }]}>{avgRating}</Text>
              {Number.isFinite(avgNum) && (
                <View style={s.meter}>
                  <SpeakerIcon rating={avgNum} offColor={`${top.text}40`} size={20} color={top.text} />
                  <VolumeBars rating={Math.round(avgNum)} activeColor={top.text} inactiveColor={`${top.text}40`}
                    heights={[6, 8, 11, 13, 16, 18, 21, 23, 26, 28]} barWidth={5} gap={3} />
                </View>
              )}
            </View>
            <Text style={[s.sub, { color: top.subtext }]}>
              {albums.length} rated album{albums.length !== 1 ? 's' : ''}
            </Text>
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
            style={({ pressed }) => [s.close, { backgroundColor: top.text, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name="times" size={14} color={top.bg} />
          </Pressable>
        </View>

        <View style={s.body}>
          {albums.length > 0
            ? <RatingChart albums={albums} whose={whose} onAlbumPress={onAlbumPress} colors={colors} />
            : <Text style={[s.none, { color: colors.subtext }]}>No rated albums yet.</Text>}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:    { borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  top:      { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  topInfo:  { flex: 1 },
  label:    { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  avgRow:   { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 2 },
  avgValue: { fontSize: 60, lineHeight: 68, fontWeight: '800', letterSpacing: -2.5 },
  meter:    { flexDirection: 'row', alignItems: 'flex-end', gap: 9 },
  sub:      { fontSize: 13, fontWeight: '600' },
  close:    { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  body:     { paddingHorizontal: 20, paddingTop: 22 },
  none:     { fontSize: 15, textAlign: 'center', paddingVertical: 32 },
});
