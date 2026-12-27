import { StyleSheet, View, Text, Pressable } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { useCoverCard } from '@/hooks/useCoverColors';
import { effectiveRating } from '@/lib/effectiveRating';

/** One album that marks a moment ("First album this month"), in its cover's colour. */
export function PeriodAlbumCard({ album, label, date, isDark, onPress }: {
  album: LoggedAlbum;
  label: string;
  date?: string;
  isDark: boolean;
  onPress: () => void;
}) {
  const c = useCoverCard(album.artworkUrl, isDark);
  const rating = effectiveRating(album);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {album.artworkUrl
        ? <ExpoImage source={{ uri: album.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
        : <View style={[s.art, s.noArt, { backgroundColor: c.chip }]}><FontAwesome name="music" size={22} color={c.text} /></View>}
      <View style={{ flex: 1 }}>
        <Text style={[s.label, { color: c.subtext }]} numberOfLines={1}>{label}{date ? ` · ${date}` : ''}</Text>
        <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{album.title}</Text>
        <Text style={[s.artist, { color: c.subtext }]} numberOfLines={1}>{album.artist}</Text>
      </View>
      {rating > 0 && (
        <View style={s.rating}>
          <SpeakerIcon rating={rating} size={14} color={c.text} />
          <Text style={[s.ratingText, { color: c.text }]}>{rating}</Text>
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card:   { flexDirection: 'row', alignItems: 'center', gap: 13, borderRadius: 18, padding: 11, paddingRight: 16 },
  art:    { width: 72, height: 72, borderRadius: 10 },
  noArt:  { alignItems: 'center', justifyContent: 'center' },
  label:  { fontSize: 13, fontWeight: '600' },
  title:  { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, marginTop: 2 },
  artist: { fontSize: 14, marginTop: 1 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  ratingText: { fontSize: 18, fontWeight: '800' },
});
