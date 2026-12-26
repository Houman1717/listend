import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import type { CatalogTrack } from '@/context/CatalogService';
import { useAppStyles, useAppColors } from '@/hooks/useAppColors';

const TOP = 5;

/** The first five songs of a chart as a numbered list, on Home and Discover. */
export function SongChartList({ songs, onPress }: { songs: CatalogTrack[]; onPress: (song: CatalogTrack) => void }) {
  const s = useAppStyles(sBase);
  const colors = useAppColors();
  const text = colors.text;
  const subtext = colors.subtext;
  return (
    <View style={[s.list, { backgroundColor: colors.surface }]}>
      {songs.slice(0, TOP).map((song, i) => (
        <Pressable key={song.id} onPress={() => onPress(song)} style={({ pressed }) => [s.row, { opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[s.rank, { color: i === 0 ? colors.tint : subtext }]}>{i + 1}</Text>
          {song.artworkUrl ? (
            <ExpoImage source={{ uri: song.artworkUrl }} style={s.cover} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={[s.cover, s.fallback]}>
              <Text style={s.fallbackText}>{song.title?.[0]?.toUpperCase()}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: text }]} numberOfLines={1}>{song.title}</Text>
            <Text style={[s.artist, { color: subtext }]} numberOfLines={1}>{song.artist}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  );
}

const sBase = StyleSheet.create({
  list:   { marginHorizontal: 16, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6 },
  row:    { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  rank:   { width: 18, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  cover:  { width: 48, height: 48, borderRadius: 9 },
  title:  { fontSize: 15, fontWeight: '700' },
  artist: { fontSize: 13, marginTop: 1 },
  fallback:     { backgroundColor: '#2e2018', alignItems: 'center', justifyContent: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.4)', fontSize: 16, fontWeight: '700' },
});
