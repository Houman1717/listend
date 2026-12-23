import { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, ScrollView, useWindowDimensions, TouchableOpacity, Text } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { ListendProgress } from '@/components/ListChrome';
import { useCoverCard } from '@/hooks/useCoverColors';
import { AlbumGridCard, AlbumGridCardPlaceholder, cardWidth, GAP, PADDING } from '@/components/AlbumGridCard';
import { CatalogAlbum } from '@/context/CatalogService';
import { useAlbums } from '@/context/AlbumsContext';
import { useLikedFeaturedPlaylists } from '@/context/LikedFeaturedPlaylistsContext';
import { supabase } from '@/lib/supabase';
import { navigateToAlbum } from '@/lib/navigateToAlbum';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const PLACEHOLDER_COUNT = 12;

export default function FeaturedPlaylistScreen() {
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const cw = cardWidth(width);

  const { id, name, emoji, description, artworkUrlsJson } = useLocalSearchParams<{
    id: string; name: string; emoji: string; description: string; artworkUrlsJson: string;
  }>();
  const { loggedAlbums } = useAlbums();
  const loggedIds   = new Set(loggedAlbums.map(a => a.id));
  const norm        = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const loggedKeys  = new Set(loggedAlbums.map(a => `${norm(a.title)}::${norm(a.artist)}`));
  const isLogged    = (album: CatalogAlbum) =>
    loggedIds.has(album.id) || loggedKeys.has(`${norm(album.title)}::${norm(album.artist)}`);
  const { isLiked, toggleLike } = useLikedFeaturedPlaylists();

  const [albums, setAlbums] = useState<CatalogAlbum[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    fetch(`${API_URL}/api/featured-playlists/${id}`)
      .then(r => r.json())
      .then((data: CatalogAlbum[]) => { setAlbums(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, [id]);

  // The row that opened this passes the four covers it was showing.
  let passedCovers: string[] = [];
  try { passedCovers = JSON.parse(artworkUrlsJson ?? '[]'); } catch {}
  const covers = passedCovers.length ? passedCovers : albums.map(a => a.artworkUrl);
  const c = useCoverCard(covers[0], isDark);

  const liked = isLiked(id ?? '');
  const [playlistLikeCount, setPlaylistLikeCount] = useState<number | null>(null);

  useEffect(() => {
    if (!id) return;
    supabase
      .from('likes')
      .select('*', { count: 'exact', head: true })
      .eq('target_type', 'playlist')
      .eq('target_id', `featured:${id}`)
      .then(({ count }) => { if (count !== null) setPlaylistLikeCount(count); });
  }, [id]);

  const handleHeart = useCallback(() => {
    if (!id) return;
    let artworkUrls: string[] = [];
    try { artworkUrls = JSON.parse(artworkUrlsJson ?? '[]'); } catch {}
    toggleLike({ id, name: name ?? '', emoji: emoji ?? '', description: description ?? '', artworkUrls });
    setPlaylistLikeCount(prev => prev === null ? null : liked ? Math.max(0, prev - 1) : prev + 1);
  }, [id, name, emoji, description, artworkUrlsJson, toggleLike]);

  const loggedInPlaylist = albums.filter(a => isLogged(a)).length;

  return (
    <>
      <Stack.Screen options={{ title: name ?? 'Playlist', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={s.gridWrap}
        showsVerticalScrollIndicator={false}>

        <View style={[s.header, { backgroundColor: c.bg }]}>
          <View style={s.headerTop}>
            <View style={s.mosaic}>
              {[0, 1, 2, 3].map(i => covers[i]
                ? <ExpoImage key={i} source={{ uri: covers[i] }} style={s.mosaicTile} contentFit="cover" cachePolicy="disk" />
                : <View key={i} style={[s.mosaicTile, { backgroundColor: c.chip }]} />)}
            </View>
            <View style={s.headerInfo}>
              <Text style={[s.headerName, { color: c.text }]} numberOfLines={3}>{name}</Text>
              <TouchableOpacity
                onPress={handleHeart}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel={liked ? 'Unlike playlist' : 'Like playlist'}
                style={[s.heartBtn, { backgroundColor: c.chip }]}>
                <FontAwesome name={liked ? 'heart' : 'heart-o'} size={15} color={c.text} />
                {playlistLikeCount !== null && (
                  <Text style={[s.heartCount, { color: c.text }]}>{playlistLikeCount}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
          {!!description && (
            <Text style={[s.description, { color: c.text }]}>{description}</Text>
          )}
          {!loading && albums.length > 0 && (
            <ListendProgress done={loggedInPlaylist} total={albums.length} text={c.text} subtext={c.subtext} fill={c.text} track={c.chip} />
          )}
        </View>

        <View style={s.grid}>
          {loading
            ? Array.from({ length: PLACEHOLDER_COUNT }).map((_, i) => (
                <AlbumGridCardPlaceholder key={i} width={cw} isDark={isDark} />
              ))
            : albums.map(album => (
                <AlbumGridCard
                  key={album.id}
                  album={album}
                  width={cw}
                  isDark={isDark}
                  isLogged={isLogged(album)}
                  textColor={colors.text}
                  subColor={colors.subtext}
                  onPress={() => navigateToAlbum(router, album)}
                />
              ))
          }
        </View>
      </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  gridWrap:    { padding: PADDING, paddingBottom: 48 },
  grid:        { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  header:      { borderRadius: 20, padding: 16, gap: 14, marginBottom: 16 },
  headerTop:   { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerInfo:  { flex: 1, gap: 10, alignItems: 'flex-start' },
  headerName:  { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  mosaic:      { width: 104, height: 104, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap' },
  mosaicTile:  { width: 52, height: 52 },
  heartBtn:    { flexDirection: 'row', alignItems: 'center', gap: 7, height: 34, paddingHorizontal: 14, borderRadius: 17 },
  heartCount:  { fontSize: 14, fontWeight: '700' },
  description: { fontSize: 15, lineHeight: 21, fontWeight: '500' },
});
