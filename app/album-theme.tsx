import { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet, View, Text, TextInput, Pressable, FlatList, ActivityIndicator, Alert, useWindowDimensions,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { usePro } from '@/context/ProContext';
import { useAlbums } from '@/context/AlbumsContext';
import { loadCoverColors } from '@/hooks/useCoverColors';
import { rememberThemeAlbum, type ThemeAlbum } from '@/hooks/useAlbumThemePick';
import { albumThemeKey, parseAlbumTheme } from '@/lib/albumTheme';
import { textOn, tinyCoverUrl } from '@/lib/coverColor';
import { useAppColors, useProfileColors } from '@/hooks/useAppColors';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// Pick the album your Pro theme takes its colours from: your Top 5 and diary to
// start with, or search for any album.

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const COLS = 3;
const GAP = 12;
const SIDE = 16;

export default function AlbumThemeScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  // for=app: the album colours the app instead of the profile.
  const forApp = useLocalSearchParams<{ for?: string }>().for === 'app';
  const { isPro, proTheme, setProTheme, appTheme, setAppTheme, showPaywall } = usePro();
  const appColors = useAppColors();
  const profileColors = useProfileColors();
  const colors = forApp ? appColors : profileColors;
  const activeId = isPro ? parseAlbumTheme(forApp ? appTheme : proTheme)?.albumId : undefined;
  const { topAlbums, loggedAlbums } = useAlbums();

  const [query, setQuery]         = useState('');
  const [results, setResults]     = useState<ThemeAlbum[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [busyId, setBusyId]       = useState<string | null>(null);

  const own = useMemo(() => {
    const byId = new Map<string, ThemeAlbum>();
    for (const a of [...topAlbums, ...loggedAlbums]) {
      // Only Apple's covers can be read for a colour.
      if (!a?.artworkUrl || byId.has(a.id) || !tinyCoverUrl(a.artworkUrl)) continue;
      byId.set(a.id, { id: a.id, title: a.title, artist: a.artist, artworkUrl: a.artworkUrl });
    }
    return [...byId.values()];
  }, [topAlbums, loggedAlbums]);

  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults(null); setSearching(false); return; }
    setSearching(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(q)}&type=album&typing=1`);
        const data: ThemeAlbum[] = res.ok ? await res.json() : [];
        if (!cancelled) setResults(data.filter(a => tinyCoverUrl(a.artworkUrl)).slice(0, 30));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  async function pick(album: ThemeAlbum) {
    if (busyId) return;
    if (!isPro) { showPaywall('album_theme'); return; }
    const url = tinyCoverUrl(album.artworkUrl);
    setBusyId(album.id);
    const cover = url ? await loadCoverColors(url) : null;
    if (!cover) {
      setBusyId(null);
      Alert.alert("Couldn't read that cover", 'Check your connection and try again, or pick another album.');
      return;
    }
    if (user?.id) await rememberThemeAlbum(user.id, album, forApp);
    // Stays dark or light, whichever they're looking at now.
    const key = albumThemeKey(colors.isDark ? 'dark' : 'light', cover.bg, album.id);
    if (forApp) setAppTheme(key); else setProTheme(key);
    router.back();
  }

  const cell = Math.floor((width - SIDE * 2 - GAP * (COLS - 1)) / COLS);

  return (
    <View {...closeKeyboardOnTap} style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      <FlatList
        data={results ?? own}
        numColumns={COLS}
        keyExtractor={a => a.id}
        keyboardShouldPersistTaps={listTaps(query)}
        keyboardDismissMode="on-drag"
        initialNumToRender={15}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
        contentContainerStyle={{ paddingBottom: 40, gap: 18 }}
        ListHeaderComponent={
          <View style={s.header}>
            <Text style={[s.lead, { color: colors.subtext }]}>{forApp ? 'The app' : 'Your profile'} takes its colours from the cover you pick.</Text>
            <View style={[s.searchBox, { backgroundColor: colors.surface }]}>
              <FontAwesome name="search" size={14} color={colors.subtext} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search any album"
                placeholderTextColor={colors.subtext}
                style={[s.searchInput, { color: colors.text }]}
                autoCorrect={false}
                returnKeyType="search"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel="Clear search">
                  <FontAwesome name="times-circle" size={15} color={colors.subtext} />
                </Pressable>
              )}
            </View>
            {(results || own.length > 0) && (
              <Text style={[s.sectionLabel, { color: colors.text }]}>{results ? 'Results' : 'Your albums'}</Text>
            )}
          </View>
        }
        renderItem={({ item }) => {
          const active = item.id === activeId;
          return (
            <Pressable
              onPress={() => pick(item)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${item.title} by ${item.artist}`}
              style={({ pressed }) => ({ width: cell, opacity: pressed ? 0.75 : 1 })}>
              <View>
                <ExpoImage
                  source={{ uri: item.artworkUrl }}
                  style={[s.cover, { width: cell, height: cell }]}
                  contentFit="cover"
                  transition={150}
                />
                {active && (
                  <View style={[s.tick, { backgroundColor: colors.tint }]}>
                    <FontAwesome name="check" size={13} color={textOn(colors.tint)} />
                  </View>
                )}
                {busyId === item.id && <View style={s.busy}><ActivityIndicator color="#fff" /></View>}
              </View>
              <Text style={[s.albumTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
              <Text style={[s.albumArtist, { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          searching
            ? <ActivityIndicator color={colors.tint} style={{ marginTop: 32 }} />
            : <Text style={[s.empty, { color: colors.subtext }]}>
                {results ? 'No albums found. Try another name.' : 'Search for an album to get started.'}
              </Text>
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  container:    { flex: 1 },
  header:       { paddingHorizontal: SIDE, paddingTop: 8 },
  lead:         { fontSize: 14, lineHeight: 20 },
  searchBox:    { flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 18, paddingHorizontal: 14, marginTop: 14 },
  searchInput:  { flex: 1, fontSize: 15, height: 42 },
  sectionLabel: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, marginTop: 20, marginBottom: -4 },
  cover:        { borderRadius: 10 },
  tick:         { position: 'absolute', top: 6, right: 6, width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  busy:         { ...StyleSheet.absoluteFillObject, borderRadius: 10, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  albumTitle:   { fontSize: 12.5, fontWeight: '600', marginTop: 6 },
  albumArtist:  { fontSize: 11.5, marginTop: 1 },
  empty:        { textAlign: 'center', marginTop: 32, paddingHorizontal: 32, fontSize: 14, lineHeight: 20 },
});
