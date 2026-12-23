import { useEffect, useRef, useState } from 'react';
import {
  StyleSheet, View, Text, TextInput, Pressable, FlatList, ActivityIndicator, Alert, useWindowDimensions,
} from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useAlbums } from '@/context/AlbumsContext';
import type { CatalogAlbum } from '@/context/CatalogService';
import { CompactVolumePicker } from '@/components/VolumeRatingPicker';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';
import { effectiveRating } from '@/lib/effectiveRating';
import { capture } from '@/lib/analytics';

// "Tap the albums you've heard": an onboarding step (after edit-profile,
// before Find People) and the screen behind Home's "Log your first album"
// card. Half of sign-ups never log on day one, and almost nobody starts later,
// so this asks for a few logs while people are still keen. One tap logs an
// album (today's date, no rating), the normal volume bar rates it, and a
// second tap removes the log. Skippable.

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const ACCENT = '#D4A017';
const COLS = 3;
const GAP = 12;
const SIDE = 16;

type Source = 'onboarding' | 'home_card' | 'push';

export default function FirstAlbumsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const { isPro, proTheme } = usePro();
  const colors = (isPro && proTheme && proTheme !== 'default')
    ? themeToColors(getProTheme(proTheme))
    : Colors[colorScheme ?? 'dark'];
  const { source: sourceParam } = useLocalSearchParams<{ source?: string }>();
  const source: Source = sourceParam === 'home_card' || sourceParam === 'push' ? sourceParam : 'onboarding';
  const onboarding = source === 'onboarding';

  const { loggedAlbums, quickLogAlbum, removeLoggedAlbum, updateReview, updateReListenReview } = useAlbums();
  const library = useRef(loggedAlbums);
  library.current = loggedAlbums;
  // Logged on this visit, so a second tap can undo without asking.
  const addedHere = useRef(new Set<string>());

  // grid id → id the log was saved under (canonical resolution can remap it)
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const pendingRatings = useRef<Record<string, { timer: ReturnType<typeof setTimeout>; save: () => void }>>({});
  const ratedCount = useRef(0);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CatalogAlbum[] | null>(null);
  const [searching, setSearching] = useState(false);

  useEffect(() => { capture('first_albums_shown', { source }); }, [source]);

  // Albums already in the library show ticked (lets a re-opened screen undo).
  useEffect(() => {
    const ids = new Set(loggedAlbums.map(a => a.id));
    setSaved(prev => {
      const next: Record<string, string> = {};
      for (const [gridId, savedId] of Object.entries(prev)) if (ids.has(savedId)) next[gridId] = savedId;
      for (const a of [...FIRST_ALBUMS, ...(results ?? [])]) if (ids.has(a.id) && !next[a.id]) next[a.id] = a.id;
      return next;
    });
  }, [loggedAlbums, results]);

  // Album search, debounced. Clearing the box brings the grid back.
  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults(null); setSearching(false); return; }
    setSearching(true);
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(q)}&type=album`);
        const data: CatalogAlbum[] = res.ok ? await res.json() : [];
        if (!cancelled) setResults(data.slice(0, 30));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 350);
    return () => { cancelled = true; clearTimeout(t); };
  }, [query]);

  function flushRatings() {
    for (const p of Object.values(pendingRatings.current)) { clearTimeout(p.timer); p.save(); }
  }
  useEffect(() => flushRatings, []);

  function remove(album: CatalogAlbum, savedId: string) {
    cancelRating(album.id);
    removeLoggedAlbum(savedId);
    addedHere.current.delete(savedId);
    setSaved(prev => { const n = { ...prev }; delete n[album.id]; return n; });
    setRatings(prev => { const n = { ...prev }; delete n[album.id]; return n; });
  }

  async function toggle(album: CatalogAlbum) {
    if (busy.has(album.id)) return;
    const loggedId = saved[album.id];
    if (loggedId) {
      if (addedHere.current.has(loggedId)) { remove(album, loggedId); return; }
      // Already in their diary before this visit: a stray tap mustn't delete it.
      Alert.alert(`Remove ${album.title}?`, 'This deletes it from your diary, with its rating and review.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => remove(album, loggedId) },
      ]);
      return;
    }
    setBusy(prev => new Set(prev).add(album.id));
    try {
      const before = new Set(library.current.map(a => a.id));
      const id = await quickLogAlbum({
        spotifyId: album.id, title: album.title, artist: album.artist,
        year: album.year, artworkUrl: album.artworkUrl,
      }, 0);
      if (!id) return;
      // Not if it matched an album they already had under another id.
      if (!before.has(id)) addedHere.current.add(id);
      setSaved(prev => ({ ...prev, [album.id]: id }));
      capture('first_album_logged', { source, album_id: id, from_search: results !== null });
    } finally {
      setBusy(prev => { const n = new Set(prev); n.delete(album.id); return n; });
    }
  }

  // The bar fires on every step of a drag, so save once it settles (or on the
  // way out: pressing Continue straight after rating mustn't drop it).
  function rate(album: CatalogAlbum, value: number) {
    const savedId = saved[album.id];
    if (!savedId) return;
    setRatings(prev => ({ ...prev, [album.id]: value }));
    cancelRating(album.id);
    const save = () => {
      delete pendingRatings.current[album.id];
      const log = library.current.find(a => a.id === savedId);
      if (!log) return;
      // Hand back the review that's already there: both calls overwrite it.
      if (log.isRelistened) updateReListenReview(savedId, value, log.lastReview ?? '');
      else updateReview(savedId, value, log.review ?? '');
      if (value > 0) {
        ratedCount.current += 1;
        capture('first_album_rated', { source, album_id: savedId, rating: value });
      }
    };
    pendingRatings.current[album.id] = { timer: setTimeout(save, 600), save };
  }

  function cancelRating(gridId: string) {
    clearTimeout(pendingRatings.current[gridId]?.timer);
    delete pendingRatings.current[gridId];
  }

  const loggedCount = Object.keys(saved).length;

  function finish() {
    flushRatings();
    if (loggedCount > 0) capture('first_albums_done', { source, logged: loggedCount, rated: ratedCount.current });
    else capture('first_albums_skipped', { source });
    if (onboarding) router.replace('/find-people');
    else router.back();
  }

  const ratingOf = (id: string) => {
    const log = loggedAlbums.find(a => a.id === id);
    return log ? effectiveRating(log) : 0;
  };

  const cell = Math.floor((width - SIDE * 2 - GAP * (COLS - 1)) / COLS);
  const data = results ?? FIRST_ALBUMS;

  const header = (
    <View style={s.header}>
      <Text style={[s.title, { color: colors.text }]}>Albums you've heard</Text>
      <Text style={[s.lead, { color: colors.subtext }]}>
        Tap any you've listened to and they go in your diary. Rate them if you like, or leave that for later.
      </Text>
      <View style={[s.searchBox, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <FontAwesome name="search" size={14} color={colors.subtext} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search for an album"
          placeholderTextColor={colors.subtext}
          style={[s.searchInput, { color: colors.text }]}
          autoCorrect={false}
          returnKeyType="search"
        />
        {query.length > 0 && (
          <Pressable onPress={() => setQuery('')} hitSlop={10}>
            <FontAwesome name="times-circle" size={15} color={colors.subtext} />
          </Pressable>
        )}
      </View>
      <Text style={[s.sectionLabel, { color: colors.subtext }]}>
        {results ? 'RESULTS' : 'MOST LISTEND'}
      </Text>
    </View>
  );

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: 'Log Albums',
        // Onboarding: no back; Skip/Continue is the way out. From Home or a notification: normal back.
        ...(onboarding
          ? { headerBackVisible: false, headerLeft: () => null, gestureEnabled: false }
          : { gestureEnabled: true }),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />

      <FlatList
        data={data}
        key={COLS}
        numColumns={COLS}
        keyExtractor={a => a.id}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        columnWrapperStyle={{ gap: GAP, paddingHorizontal: SIDE }}
        contentContainerStyle={{ paddingBottom: 24, gap: 18 }}
        renderItem={({ item }) => {
          const isLogged = !!saved[item.id];
          return (
            <View style={{ width: cell }}>
              <Pressable
                onPress={() => toggle(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title} by ${item.artist}${isLogged ? ', logged' : ''}`}
                style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}>
                <View>
                  <ExpoImage
                    source={{ uri: item.artworkUrl }}
                    style={[s.cover, { width: cell, height: cell, borderColor: isLogged ? ACCENT : 'transparent' }]}
                    contentFit="cover"
                    transition={150}
                  />
                  {isLogged && (
                    <View style={s.tick}>
                      <FontAwesome name="check" size={13} color="#1A0F0A" />
                    </View>
                  )}
                  {busy.has(item.id) && (
                    <View style={s.busy}><ActivityIndicator color="#fff" /></View>
                  )}
                </View>
                <Text style={[s.albumTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
                <Text style={[s.albumArtist, { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
              </Pressable>
              {isLogged && (
                <View style={{ marginTop: 6 }}>
                  <CompactVolumePicker
                    rating={ratings[item.id] ?? ratingOf(saved[item.id])}
                    onChange={v => rate(item, v)}
                    isDark={isDark}
                    width={cell - 40}
                  />
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          searching
            ? <ActivityIndicator color={colors.tint} style={{ marginTop: 32 }} />
            : <Text style={[s.empty, { color: colors.subtext }]}>No albums found. Try another name.</Text>
        }
      />

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16), borderTopColor: colors.border, backgroundColor: colors.background }]}>
        <Pressable
          onPress={finish}
          style={({ pressed }) => [
            s.doneBtn,
            loggedCount > 0
              ? { backgroundColor: colors.tint }
              : { borderWidth: 1, borderColor: colors.border },
            { opacity: pressed ? 0.8 : 1 },
          ]}>
          <Text style={[s.doneText, { color: loggedCount > 0 ? '#fff' : colors.text }]}>
            {loggedCount > 0
              ? `${onboarding ? 'Continue' : 'Done'} (${loggedCount} logged)`
              : onboarding ? 'Skip for now' : 'Not now'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container:    { flex: 1 },
  header:       { paddingHorizontal: SIDE, paddingTop: 8 },
  title:        { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  lead:         { fontSize: 14, lineHeight: 20, marginTop: 6 },
  searchBox:    { flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, marginTop: 16 },
  searchInput:  { flex: 1, fontSize: 15, height: 42 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.8, marginTop: 20, marginBottom: 2 },
  cover:        { borderRadius: 6, borderWidth: 2 },
  tick:         { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  busy:         { ...StyleSheet.absoluteFillObject, borderRadius: 6, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
  albumTitle:   { fontSize: 12.5, fontWeight: '600', marginTop: 6 },
  albumArtist:  { fontSize: 11.5, marginTop: 1 },
  empty:        { textAlign: 'center', marginTop: 32, paddingHorizontal: 32, fontSize: 14, lineHeight: 20 },
  footer:       { paddingHorizontal: SIDE, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  doneBtn:      { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  doneText:     { fontSize: 16, fontWeight: '700' },
});
