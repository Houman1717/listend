import { useState, useEffect } from 'react';
import { StyleSheet, View, ScrollView, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { AlbumGridCard, AlbumGridCardPlaceholder, cardWidth, GAP, PADDING } from '@/components/AlbumGridCard';
import { PlaylistBar, PlaylistHero, usePlaylistTop, handCovers, playlistPanel } from '@/components/PlaylistLook';
import { CatalogAlbum } from '@/context/CatalogService';
import { discoverSections } from '@/context/discoverSections';
import { useAlbums } from '@/context/AlbumsContext';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const PLACEHOLDER_COUNT = 20;

export default function DiscoverNewReleasesScreen() {
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const cw = cardWidth(width);

  const { loggedAlbums } = useAlbums();
  const loggedIds = new Set(loggedAlbums.map((a) => a.id));

  const [albums, setAlbums] = useState<CatalogAlbum[]>(() => discoverSections.newReleases);

  useEffect(() => {
    if (albums.length > 0) return;
    fetch(`${API_URL}/discover/new-releases`)
      .then(r => r.json())
      .then((data: CatalogAlbum[]) => { discoverSections.newReleases = data; setAlbums(data); })
      .catch(console.error);
  }, []);

  const covers = handCovers(albums.map(a => a.artworkUrl));
  const { page, top } = usePlaylistTop(covers[0], colors);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <PlaylistBar page={page} top={top} />
      <ScrollView showsVerticalScrollIndicator={false}>
        <PlaylistHero name="New Releases" covers={covers} icon="music" top={top} />
        <View style={[playlistPanel, s.panel, { backgroundColor: colors.background }]}>
          {albums.length === 0
            ? Array.from({ length: PLACEHOLDER_COUNT }).map((_, i) => (
                <AlbumGridCardPlaceholder key={i} width={cw} isDark={isDark} />
              ))
            : albums.map(album => (
                <AlbumGridCard
                  key={album.id}
                  album={album}
                  width={cw}
                  isDark={isDark}
                  isLogged={loggedIds.has(album.id)}
                  textColor={colors.text}
                  subColor={colors.subtext}
                  onPress={() => router.push({ pathname: '/album-detail', params: { id: album.id, title: album.title, artist: album.artist, year: String(album.year), artworkUrl: album.artworkUrl } } as any)}
                />
              ))
          }
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  panel: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, paddingHorizontal: PADDING, paddingBottom: 48 },
});
