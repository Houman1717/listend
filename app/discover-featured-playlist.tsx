import { useState, useEffect, useCallback } from 'react';
import { StyleSheet, View, ScrollView, useWindowDimensions } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { ListendProgress } from '@/components/ListChrome';
import { PlaylistBar, PlaylistHero, usePlaylistTop, handCovers, playlistPanel } from '@/components/PlaylistLook';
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
  const { page, top } = usePlaylistTop(covers[0], colors);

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
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <PlaylistBar page={page} top={top} />
      <ScrollView showsVerticalScrollIndicator={false}>
        <PlaylistHero
          name={name ?? 'Playlist'}
          covers={handCovers(covers)}
          description={description}
          like={{ liked, count: playlistLikeCount, onPress: handleHeart }}
          top={top}
        />

        <View style={[playlistPanel, s.panel, { backgroundColor: colors.background }]}>
        {!loading && albums.length > 0 && (
          <View style={s.progress}>
            <ListendProgress done={loggedInPlaylist} total={albums.length} text={colors.text} subtext={colors.subtext} fill={colors.text} track={colors.border} />
          </View>
        )}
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
        </View>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  panel:    { paddingHorizontal: PADDING, paddingBottom: 48 },
  progress: { marginBottom: 20 },
  grid:     { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
});
