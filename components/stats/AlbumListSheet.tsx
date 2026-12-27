import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { Cover, plural, type StatsColors } from '@/components/stats/StatsKit';

const COLS = 3;
const GAP = 10;
const PAD = 16;

/** The albums behind a stat, for My Stats and Month / Year in Review. */
export function AlbumListSheet({ title, albums, onClose, onAlbumPress, reviews = false, onTitlePress, colors }: {
  /** Null hides it. */
  title: string | null;
  albums: LoggedAlbum[];
  onClose: () => void;
  onAlbumPress: (album: LoggedAlbum) => void;
  /** The list is of reviews: marks each with a quote. */
  reviews?: boolean;
  /** Set when the title is an artist with a page. */
  onTitlePress?: () => void;
  colors: StatsColors;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const size = (width - PAD * 2 - GAP * (COLS - 1)) / COLS;
  return (
    <Modal visible={title !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[s.sheet, { backgroundColor: colors.background, paddingBottom: Math.max(insets.bottom + 16, 32) }]}>
          <View style={[s.handle, { backgroundColor: colors.border }]} />
          <View style={s.header}>
            <Pressable onPress={onTitlePress} disabled={!onTitlePress} style={{ flex: 1 }}>
              <Text style={[s.title, { color: colors.text }]}>{title}</Text>
              <Text style={[s.sub, { color: colors.subtext }]}>{plural(albums.length, 'album')}</Text>
              {onTitlePress && <Text style={[s.link, { color: colors.tint }]}>See their artist page</Text>}
            </Pressable>
            <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <FontAwesome name="times" size={18} color={colors.subtext} />
            </Pressable>
          </View>
          <FlatList
            data={albums}
            keyExtractor={a => a.id + a.dateLogged}
            numColumns={COLS}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: PAD, paddingBottom: 8 }}
            columnWrapperStyle={{ gap: GAP, marginBottom: 14 }}
            renderItem={({ item }) => (
              <Pressable
                style={({ pressed }) => ({ width: size, opacity: pressed ? 0.7 : 1 })}
                onPress={() => {
                  onClose();
                  // Two modals can't swap in one go: let this one leave first.
                  setTimeout(() => onAlbumPress(item), 300);
                }}>
                <Cover uri={item.artworkUrl} colors={colors} style={{ width: size, height: size, borderRadius: 12 }} />
                <Text style={[s.album, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
                <Text style={[s.artist, { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
                <View style={s.rating}>
                  {effectiveRating(item) > 0 && (
                    <>
                      <SpeakerIcon rating={effectiveRating(item)} offColor={colors.border} size={10} color={colors.tint} />
                      <VolumeBars rating={effectiveRating(item)} activeColor={colors.tint} inactiveColor={colors.border} />
                      <Text style={[s.score, { color: colors.text }]}>{effectiveRating(item)}</Text>
                    </>
                  )}
                  {reviews && <FontAwesome name="quote-left" size={10} color={colors.tint} />}
                </View>
              </Pressable>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:   { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%' },
  handle:  { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  header:  { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: PAD, paddingVertical: 14 },
  title:   { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.7 },
  sub:     { fontSize: 13.5, lineHeight: 18, fontWeight: '500', marginTop: 1 },
  link:    { fontSize: 14, fontWeight: '700', marginTop: 5 },
  album:   { fontSize: 13, fontWeight: '700', marginTop: 5 },
  artist:  { fontSize: 12.5, marginTop: 1 },
  rating:  { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, minHeight: 15 },
  score:   { fontSize: 12, fontWeight: '800' },
});
