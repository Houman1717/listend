import { useState, useEffect } from 'react';
import { StyleSheet, View, Text, Pressable, FlatList, useWindowDimensions, ActivityIndicator } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { ChartHero, RankCorner } from '@/components/ListChrome';
import { CatalogArtist } from '@/context/CatalogService';
import { discoverSections } from '@/context/discoverSections';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const GAP = 12;
const COLS = 3;

export default function DiscoverTopArtistsScreen() {
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();

  const cardSize = (width - 32 - GAP * (COLS - 1)) / COLS;

  const [artists, setArtists] = useState<CatalogArtist[]>(() => discoverSections.topArtists);
  const [loading, setLoading] = useState(discoverSections.topArtists.length === 0);

  useEffect(() => {
    if (artists.length > 0) return;
    fetch(`${API_URL}/api/discover/community-top-artists`)
      .then(r => r.json())
      .then((data: CatalogArtist[]) => {
        discoverSections.topArtists = data;
        setArtists(data);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  return (
    <>
      <Stack.Screen options={{ title: 'Top Artists', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      {loading ? (
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <ActivityIndicator color="#D4A017" style={{ marginTop: 48 }} />
        </View>
      ) : (
        <FlatList
          data={artists.slice(1)}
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
          ListHeaderComponent={artists[0] ? (
            <ChartHero
              circle
              title={artists[0].name}
              artworkUrl={artists[0].artworkUrl}
              isDark={isDark}
              onPress={() => router.push({ pathname: '/artist-detail', params: { id: artists[0].id, name: artists[0].name, artworkUrl: artists[0].artworkUrl } } as any)}
            />
          ) : null}
          renderItem={({ item: artist, index }) => (
            <Pressable
              style={({ pressed }) => [{ width: cardSize, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}
              onPress={() => router.push({ pathname: '/artist-detail', params: { id: artist.id, name: artist.name, artworkUrl: artist.artworkUrl } } as any)}>
              <View>
              {artist.artworkUrl ? (
                <ExpoImage
                  source={{ uri: artist.artworkUrl }}
                  style={{ width: cardSize, height: cardSize, borderRadius: cardSize / 2 }}
                  contentFit="cover"
                  cachePolicy="disk"
                  transition={200}
                />
              ) : (
                <View style={[s.fallback, { width: cardSize, height: cardSize, borderRadius: cardSize / 2, backgroundColor: isDark ? '#241811' : '#E6DDCF' }]}>
                  <Text style={[s.fallbackText, { fontSize: cardSize * 0.35, color: colors.subtext }]}>
                    {artist.name[0]?.toUpperCase()}
                  </Text>
                </View>
              )}
              <RankCorner rank={index + 2} round />
              </View>
              <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{artist.name}</Text>
            </Pressable>
          )}
        />
      )}
    </>
  );
}

const s = StyleSheet.create({
  gridWrap:    { padding: 16, paddingBottom: 48, rowGap: GAP },
  row:         { gap: GAP },
  fallback:    { justifyContent: 'center', alignItems: 'center' },
  fallbackText: { fontWeight: '700' },
  name:        { fontSize: 13, fontWeight: '700', marginTop: 6, textAlign: 'center' },
});
