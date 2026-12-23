import { useState, useEffect } from 'react';
import { StyleSheet, FlatList, useWindowDimensions } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { ChartHero } from '@/components/ListChrome';
import { AlbumGridCard, AlbumGridCardPlaceholder, cardWidth, COLS, GAP, PADDING } from '@/components/AlbumGridCard';
import { CatalogAlbum } from '@/context/CatalogService';
import { discoverSections } from '@/context/discoverSections';
import { useAlbums } from '@/context/AlbumsContext';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const PLACEHOLDER_COUNT = 20;

export default function DiscoverTopRatedScreen() {
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const cw = cardWidth(width);

  const { loggedAlbums } = useAlbums();
  const loggedIds = new Set(loggedAlbums.map((a) => a.id));

  const [albums, setAlbums] = useState<CatalogAlbum[]>(() => discoverSections.topRated);

  useEffect(() => {
    if (albums.length > 0) return;
    fetch(`${API_URL}/api/discover/community-top-rated`)
      .then(r => r.json())
      .then((data: CatalogAlbum[]) => { discoverSections.topRated = data; setAlbums(data); })
      .catch(console.error);
  }, []);

  // The list runs to 201 albums, so it renders through a virtualized FlatList —
  // a plain mapped ScrollView would mount every artwork Image at once.
  const loading = albums.length === 0;
  const data: CatalogAlbum[] = loading
    ? Array.from({ length: PLACEHOLDER_COUNT }, (_, i) => ({ id: `placeholder-${i}` } as CatalogAlbum))
    : albums.slice(1);

  return (
    <>
      <Stack.Screen options={{ title: 'Highest Rated Albums', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <FlatList
        data={data}
        keyExtractor={(item) => item.id}
        numColumns={COLS}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={s.gridWrap}
        columnWrapperStyle={s.row}
        showsVerticalScrollIndicator={false}
        initialNumToRender={18}
        maxToRenderPerBatch={12}
        windowSize={7}
        removeClippedSubviews
        ListHeaderComponent={!loading && albums[0] ? (
          <ChartHero
            title={albums[0].title}
            subtitle={albums[0].artist}
            artworkUrl={albums[0].artworkUrl}
            isDark={isDark}
            onPress={() => router.push({ pathname: '/album-detail', params: { id: albums[0].id, title: albums[0].title, artist: albums[0].artist, year: String(albums[0].year), artworkUrl: albums[0].artworkUrl } } as any)}
          />
        ) : null}
        renderItem={({ item, index }) => (
          loading ? (
            <AlbumGridCardPlaceholder width={cw} isDark={isDark} />
          ) : (
            <AlbumGridCard
              album={item}
              width={cw}
              rank={index + 2}
              isDark={isDark}
              isLogged={loggedIds.has(item.id)}
              textColor={colors.text}
              subColor={colors.subtext}
              onPress={() => router.push({ pathname: '/album-detail', params: { id: item.id, title: item.title, artist: item.artist, year: String(item.year), artworkUrl: item.artworkUrl } } as any)}
            />
          )
        )}
      />
    </>
  );
}

const s = StyleSheet.create({
  gridWrap: { padding: PADDING, paddingBottom: 48, rowGap: GAP },
  row:      { gap: GAP },
});
