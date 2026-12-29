import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  TextInput,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useLikedArtists, LikedArtist } from '@/context/LikedArtistsContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { EmptyList, SearchToggle } from '@/components/ListChrome';
import { EmptyCard } from '@/components/EmptyCard';
import { useAlbums } from '@/context/AlbumsContext';
import { useCoverCard } from '@/hooks/useCoverColors';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { supabase } from '@/lib/supabase';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

const COLS = 3;
const GAP = 12;

const albumsText = (n: number) => `${n} album${n === 1 ? '' : 's'}`;

/** True for their own albums and joint ones ("JAY-Z & Kanye West"). */
function isBy(albumArtist: string, name: string): boolean {
  const a = albumArtist.trim().toLowerCase(), n = name.trim().toLowerCase();
  return a === n || a.startsWith(`${n} & `) || a.endsWith(` & ${n}`) || a.startsWith(`${n}, `) || a.includes(`, ${n} & `);
}

function ArtistPhoto({ artist, size, fill, ink }: { artist: LikedArtist; size: number; fill: string; ink: string }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  return artist.artworkUrl
    ? <ExpoImage source={{ uri: artist.artworkUrl }} style={box} contentFit="cover" cachePolicy="disk" />
    : <View style={[box, s.noPhoto, { backgroundColor: fill }]}><Text style={[s.initial, { color: ink }]}>{artist.name.charAt(0).toUpperCase()}</Text></View>;
}

/** The latest artist liked — for Pro, the one listend to most — in their photo's colour. */
function TopArtist({ artist, albums, label, isDark, onPress }: { artist: LikedArtist; albums: number; label: string; isDark: boolean; onPress: () => void }) {
  const c = useCoverCard(artist.artworkUrl, isDark);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.hero, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <ArtistPhoto artist={artist} size={96} fill={c.chip} ink={c.subtext} />
      <View style={s.heroInfo}>
        <Text style={[s.heroLabel, { color: c.subtext }]}>{label}</Text>
        <Text style={[s.heroName, { color: c.text }]} numberOfLines={2}>{artist.name}</Text>
        {albums > 0 && <Text style={[s.heroCount, { color: c.text }]}>{albumsText(albums)} listend</Text>}
      </View>
    </Pressable>
  );
}

export default function LikedArtistsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proLoaded, proTheme: ownProTheme } = usePro();
  const params   = useLocalSearchParams<{ readOnly?: string; userId?: string; proTheme?: string }>();
  const readOnly = params.readOnly === '1';
  const userId   = params.userId ?? null;
  const _themeKey = !readOnly ? ownProTheme : (params.proTheme ?? 'default');
  const colors = ((!readOnly ? isPro : !!params.proTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];

  const { likedArtists: ownLikedArtists } = useLikedArtists();
  const { loggedAlbums } = useAlbums();
  const { width } = useWindowDimensions();
  const router = useRouter();

  // When viewing another user's profile, fetch their liked artists from Supabase
  const [otherArtists, setOtherArtists] = useState<LikedArtist[]>([]);
  const [loading,       setLoading]      = useState(!!userId);

  // Who someone listens to most is a Pro stat (My Stats), so the ranking and
  // album counts only show for Pro members — here, whoever's page this is.
  const [otherIsPro, setOtherIsPro] = useState(false);
  const [otherAlbumArtists, setOtherAlbumArtists] = useState<string[]>([]);
  const showStats = userId ? otherIsPro : isPro;

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    (async () => {
      const [liked, profile] = await Promise.all([
        supabase
          .from('liked_artists')
          .select('artist_id, name, artwork_url')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase.from('profiles').select('is_pro').eq('id', userId).maybeSingle(),
      ]);
      const pro = !!profile.data?.is_pro;
      const rows = pro
        ? await fetchAllRows<any>((from, to) => supabase
          .from('user_albums')
          .select('artist')
          .eq('user_id', userId)
          .not('listened_at', 'is', null)
          .order('spotify_id')
          .range(from, to), 5)
        : null;
      if (cancelled) return;
      setOtherArtists(
        (liked.data ?? []).map((r: any) => ({
          id:         r.artist_id,
          name:       r.name,
          artworkUrl: r.artwork_url ?? null,
        }))
      );
      setOtherIsPro(pro);
      setOtherAlbumArtists((rows ?? []).map(r => r.artist ?? ''));
      setLoading(false);
    })().catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId]);

  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<import('react-native').TextInput>(null);

  const artists = userId ? otherArtists : ownLikedArtists;
  // Newest like first. Pro: most listend first, ties staying newest first.
  const ranked = useMemo(() => {
    const names = !showStats ? [] : userId ? otherAlbumArtists : loggedAlbums.map(a => a.artist);
    return artists
      .map(a => ({ ...a, albums: names.filter(n => isBy(n, a.name)).length }))
      .sort((a, b) => b.albums - a.albums);
  }, [artists, userId, showStats, otherAlbumArtists, loggedAlbums]);

  const searching = !!query.trim();
  const filtered = searching
    ? ranked.filter(a => a.name.toLowerCase().includes(query.trim().toLowerCase()))
    : ranked;
  const hero = !searching && ranked.length > 0 ? ranked[0] : null;
  const grid = hero ? filtered.slice(1) : filtered;
  const cell = Math.floor((width - 32 - GAP * (COLS - 1)) / COLS);

  const open = (a: LikedArtist) => router.push({ pathname: '/artist-detail', params: { id: a.id, name: a.name, artworkUrl: a.artworkUrl ?? '' } });

  // Your own Pro status loads a moment after launch; don't show one view then swap.
  if (loading || (!userId && !proLoaded)) {
    return (
      <View style={[s.container, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.tint} size="large" />
      </View>
    );
  }

  return (
    <View {...closeKeyboardOnTap} style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      {/* Count row with search toggle */}
      {artists.length > 0 && (
        <View style={s.countRow}>
          <Text style={[s.countText, { color: colors.text }]}>{artists.length} {artists.length === 1 ? 'artist' : 'artists'}</Text>
          <SearchToggle
            active={searchOpen}
            colors={colors}
            onPress={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) setQuery('');
              else setTimeout(() => searchInputRef.current?.focus(), 50);
            }}
          />
        </View>
      )}
      {artists.length > 0 && searchOpen && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search artists…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}

      {filtered.length === 0 ? (
        query.trim() ? <EmptyList icon="heart" title={`No artists matching "${query}"`} colors={colors} />
        : <EmptyCard
            art="artists"
            title="No liked artists yet"
            sub={userId ? 'Artists they like show up here.' : 'Tap the heart on any artist page.'}
            action={userId ? undefined : 'Find an artist'}
            onAction={() => router.navigate('/(tabs)/search')}
            colors={colors}
          />
      ) : (
        <FlatList
          data={grid}
          numColumns={COLS}
          keyExtractor={item => item.id}
          renderItem={({ item }) => (
            <Pressable onPress={() => open(item)} style={({ pressed }) => [s.cell, { width: cell, opacity: pressed ? 0.7 : 1 }]}>
              <ArtistPhoto artist={item} size={cell - 8} fill={colors.surface} ink={colors.subtext} />
              <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
              {item.albums > 0 && <Text style={[s.count, { color: colors.subtext }]}>{albumsText(item.albums)}</Text>}
            </Pressable>
          )}
          ListHeaderComponent={hero ? <TopArtist artist={hero} albums={hero.albums} isDark={colors.isDark} label={hero.albums === 0 ? 'Latest liked' : userId ? 'Most listend' : 'Your most listend'} onPress={() => open(hero)} /> : null}
          columnWrapperStyle={s.columns}
          contentContainerStyle={s.list}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps={listTaps(query)}
          keyboardDismissMode="on-drag"
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  list: { paddingTop: 4, paddingHorizontal: 16, paddingBottom: 40 },
  columns: { gap: GAP, marginBottom: 20 },

  countRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  countText: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },

  hero:      { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, marginBottom: 18 },
  heroInfo:  { flex: 1, gap: 3 },
  heroLabel: { fontSize: 12, fontWeight: '600' },
  heroName:  { fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.5 },
  heroCount: { fontSize: 13, fontWeight: '600' },

  cell:    { alignItems: 'center' },
  noPhoto: { alignItems: 'center', justifyContent: 'center' },
  initial: { fontSize: 24, fontWeight: '700' },
  name:    { fontSize: 13, fontWeight: '700', marginTop: 7, textAlign: 'center' },
  count:   { fontSize: 12, marginTop: 1 },

});
