import { memo } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { PickMark } from '@/components/SelectToRemove';
import { useCoverCard } from '@/hooks/useCoverColors';
import { formatDuration } from '@/lib/formatDuration';
import type { SongReview } from '@/lib/songReviews';

/** Fixed, so My Songs can place a long library without measuring it. */
export const SONG_CARD_H = Math.max(70, Math.ceil(64 * PixelRatio.getFontScale()));
export const SONG_CARD_GAP = 8;
const BARS = [4, 5, 6, 8, 9, 11, 12, 14, 16, 18];

/** What the card shows; a SongReview has all of it. */
export type SongCardSong = Pick<SongReview, 'songId' | 'title' | 'artist' | 'albumTitle' | 'artworkUrl' | 'durationMs' | 'rating' | 'review' | 'isFavorite'>;

type Props<T extends SongCardSong> = {
  song: T;
  /** What goes under the title. */
  line?: 'artist' | 'album';
  /** Its number in a playlist, which also shows how long the song is. */
  rank?: number;
  /** False for a song that hasn't been logged, so it isn't called listened. */
  logged?: boolean;
  isDark: boolean;
  onPress: (song: T) => void;
  /** Where the finger is comes too, for pages that open something under it. */
  onHold?: (song: T, pageY: number) => void;
  /** Set while several are being picked: whether this one is. */
  picked?: boolean;
  tint?: string;
};

/** A song in its cover's colour, like the cards on Re-listend. */
function Card<T extends SongCardSong>({ song, line = 'artist', rank, logged = true, isDark, onPress, onHold, picked, tint }: Props<T>) {
  const c = useCoverCard(song.artworkUrl, isDark);
  const { width } = useWindowDimensions();
  const ranked = rank !== undefined;
  const under = line === 'album' ? (song.albumTitle || song.artist) : song.artist;
  return (
    <Pressable
      onPress={() => onPress(song)}
      onLongPress={onHold && (e => onHold(song, e.nativeEvent.pageY))}
      accessibilityRole="button"
      accessibilityState={picked === undefined ? undefined : { selected: picked }}
      accessibilityLabel={`${ranked ? `${rank}, ` : ''}${song.title} by ${song.artist}, ${song.rating > 0 ? `rated ${song.rating} out of 10` : 'not rated'}`}
      style={({ pressed }) => [s.card, ranked && s.ranked, { backgroundColor: c.bg, opacity: pressed ? 0.8 : 1 }]}>
      {ranked && <Text style={[s.rank, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>{rank}</Text>}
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
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{under}</Text>
          {ranked && !!song.durationMs && <Text style={[s.sub, s.time, { color: c.subtext }]}>· {formatDuration(song.durationMs)}</Text>}
          {!!song.review && <FontAwesome name="quote-left" size={9} color={c.subtext} />}
        </View>
      </View>
      {song.rating > 0 ? (
        <View style={s.rating}>
          {/* A numbered card on a narrow phone needs the room for the title. */}
          {!(ranked && width < 380) && <SpeakerIcon rating={song.rating} offColor={c.off} size={12} color={c.text} />}
          <VolumeBars rating={song.rating} activeColor={c.text} inactiveColor={c.off} heights={BARS} barWidth={3} gap={1.5} />
          <Text style={[s.score, { color: c.text }]}>{song.rating}</Text>
        </View>
      ) : logged && (
        <Text style={[s.listened, { color: c.subtext }]}>Listened</Text>
      )}
    </Pressable>
  );
}

export const SongCard = memo(Card) as typeof Card;

const s = StyleSheet.create({
  card: { height: SONG_CARD_H, marginBottom: SONG_CARD_GAP, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 9, paddingRight: 13, borderRadius: 18 },
  ranked: { paddingLeft: 6, gap: 11 },
  rank: { width: 24, marginRight: -5, fontSize: 16, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  art: { width: 52, height: 52, borderRadius: 10 },
  pick: { position: 'absolute', left: 9, top: (SONG_CARD_H - 52) / 2, width: 52, height: 52 },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 },
  sub: { fontSize: 13, fontWeight: '500', flexShrink: 1 },
  time: { flexShrink: 0, marginLeft: -2 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  score: { fontSize: 15, fontWeight: '800', minWidth: 27, textAlign: 'right' },
  listened: { fontSize: 13 },
});
