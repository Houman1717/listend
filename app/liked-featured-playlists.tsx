import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { PlaylistRow, handCovers } from '@/components/PlaylistLook';
import { useLikedFeaturedPlaylists } from '@/context/LikedFeaturedPlaylistsContext';

export default function LikedFeaturedPlaylistsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const router = useRouter();
  const { likedPlaylists } = useLikedFeaturedPlaylists();

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.wrap}>
      {likedPlaylists.length === 0 ? (
        <View style={s.empty}>
          <FontAwesome name="heart-o" size={40} color={colors.subtext} />
          <Text style={[s.emptyText, { color: colors.subtext }]}>
            No liked playlists yet.{'\n'}Heart a playlist to save it here.
          </Text>
        </View>
      ) : (
        <View style={s.list}>
          {likedPlaylists.map(pl => (
            <PlaylistRow
              key={pl.id}
              name={pl.name}
              covers={handCovers(pl.artworkUrls)}
              by="Listend"
              description={pl.description}
              colors={colors}
              onPress={() =>
                router.push({
                  pathname: '/discover-featured-playlist',
                  params: { id: pl.id, name: pl.name, emoji: pl.emoji, description: pl.description, artworkUrlsJson: JSON.stringify(pl.artworkUrls) },
                } as any)
              }
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap:      { padding: 16, paddingBottom: 48 },
  list:      { gap: 12 },
  empty:     { alignItems: 'center', marginTop: 80, gap: 16 },
  emptyText: { fontSize: 15, textAlign: 'center', lineHeight: 22 },
});
