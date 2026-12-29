import { memo } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { PickMark } from '@/components/SelectToRemove';
import { useCoverCard } from '@/hooks/useCoverColors';
import type { SongReview } from '@/lib/songReviews';

/** Fixed, so My Songs can place a long library without measuring it. */
export const SONG_CARD_H = Math.max(70, Math.ceil(64 * PixelRatio.getFontScale()));
export const SONG_CARD_GAP = 8;
const BARS = [4, 5, 6, 8, 9, 11, 12, 14, 16, 18];

/** A song in its cover's colour, like the cards on Re-listend. */
export const SongCard = memo(function SongCard({ song, line = 'artist', isDark, onPress, onHold, picked, tint }: {
  song: SongReview;
  /** What goes under the title. */
  line?: 'artist' | 'album';
  isDark: boolean;
  onPress: (song: SongReview) => void;
  onHold?: (song: SongReview) => void;
  /** Set while several are being picked: whether this one is. */
  picked?: boolean;
  tint?: string;
}) {
  const c = useCoverCard(song.artworkUrl, isDark);
  return (
    <Pressable
      onPress={() => onPress(song)}
      onLongPress={onHold && (() => onHold(song))}
      accessibilityRole="button"
      accessibilityState={picked === undefined ? undefined : { selected: picked }}
      accessibilityLabel={`${song.title} by ${song.artist}, ${song.rating > 0 ? `rated ${song.rating} out of 10` : 'not rated'}`}
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.8 : 1 }]}>
      {song.artworkUrl ? (
        <ExpoImage source={{ uri: song.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" transition={200} />
      ) : (
        <View style={[s.art, { backgroundColor: c.chip, alignItems: 'center', justifyContent: 'center' }]}>
          <FontAwesome name="music" size={16} color={c.subtext} />
        </View>
      )}
      {picked !== undefined && <View style={s.pick}><PickMark middle on={picked} colors={{ tint: tint ?? c.text }} /></View>}
      <View style={s.text}>
        <View style={s.titleRow}>
          <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{song.title}</Text>
          {song.isFavorite && <Ionicons name="trophy" size={12} color={c.text} />}
        </View>
        <View style={s.titleRow}>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{line === 'album' ? (song.albumTitle || song.artist) : song.artist}</Text>
          {!!song.review && <FontAwesome name="quote-left" size={9} color={c.subtext} />}
        </View>
      </View>
      {song.rating > 0 ? (
        <View style={s.rating}>
          <SpeakerIcon rating={song.rating} offColor={c.off} size={12} color={c.text} />
          <VolumeBars rating={song.rating} activeColor={c.text} inactiveColor={c.off} heights={BARS} barWidth={3} gap={1.5} />
          <Text style={[s.score, { color: c.text }]}>{song.rating}</Text>
        </View>
      ) : (
        <Text style={[s.listened, { color: c.subtext }]}>Listened</Text>
      )}
    </Pressable>
  );
});

const s = StyleSheet.create({
  card: { height: SONG_CARD_H, marginBottom: SONG_CARD_GAP, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 9, paddingRight: 13, borderRadius: 18 },
  art: { width: 52, height: 52, borderRadius: 10 },
  pick: { position: 'absolute', left: 9, top: (SONG_CARD_H - 52) / 2, width: 52, height: 52 },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 },
  sub: { fontSize: 13, fontWeight: '500', flexShrink: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  score: { fontSize: 15, fontWeight: '800', minWidth: 27, textAlign: 'right' },
  listened: { fontSize: 13 },
});
