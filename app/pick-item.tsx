import {
  StyleSheet,
  View,
  Text,
  TextInput,
  FlatList,
  Pressable,
  ActivityIndicator,
  Platform,
} from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState, useRef, useCallback, useMemo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import { useAlbums, TopAlbum, TopSong, TopArtist } from '@/context/AlbumsContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { useLikedArtists } from '@/context/LikedArtistsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { songKey } from '@/lib/songReviews';
import { CatalogAlbum, CatalogTrack, CatalogArtist } from '@/context/CatalogService';
import { useAppColors, type AppColors } from '@/hooks/useAppColors';
import { AddMark, ResultCard, useSearchCard } from '@/components/SearchCards';
import { SearchBackButton } from '@/components/SearchBackButton';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// ─── Backend URL ──────────────────────────────────────────────────────────────

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

type ResultItem = CatalogAlbum | CatalogTrack | CatalogArtist;

const MAX_SUGGESTIONS = 50;

export default function PickItemScreen() {
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { type, replaceId, slotIndex } = useLocalSearchParams<{ type: 'album' | 'song' | 'artist'; replaceId?: string; slotIndex?: string }>();
  const { loggedAlbums, topAlbums, topSongs, topArtists, addTopAlbum, addTopAlbumAtSlot, addTopSong, addTopSongAtSlot, addTopArtist, addTopArtistAtSlot, removeTopAlbum, removeTopSong, removeTopArtist } = useAlbums();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ResultItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isAlbum = type === 'album';
  const isArtist = type === 'artist';

  // Before anything is typed: the user's own albums and songs (best rated first)
  // or liked artists, minus whatever is already in their Top 5.
  const { songReviews } = useSongReviews();
  const { likedArtists } = useLikedArtists();
  const suggestions = useMemo<ResultItem[]>(() => {
    if (isAlbum) {
      const taken = new Set(topAlbums.map(a => a?.id));
      return loggedAlbums
        .filter(a => !taken.has(a.id))
        .sort((a, b) => effectiveRating(b) - effectiveRating(a))
        .slice(0, MAX_SUGGESTIONS)
        .map(a => ({ id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl ?? '' }));
    }
    if (isArtist) {
      const taken = new Set(topArtists.map(a => a?.id));
      return likedArtists
        .filter(a => !taken.has(a.id))
        .slice(0, MAX_SUGGESTIONS)
        .map(a => ({ id: a.id, name: a.name, genre: '', artworkUrl: a.artworkUrl ?? '' }));
    }
    // By title + artist: the single and the album track have different ids.
    const taken = new Set(topSongs.map(t => t && songKey(t.title, t.artist)));
    return songReviews
      .filter(t => !taken.has(songKey(t.title, t.artist)))
      .sort((a, b) => b.rating - a.rating || Number(b.isFavorite) - Number(a.isFavorite))
      .slice(0, MAX_SUGGESTIONS)
      .map(t => ({ id: t.songId, title: t.title, artist: t.artist, artworkUrl: t.artworkUrl ?? '' }));
  }, [isAlbum, isArtist, loggedAlbums, topAlbums, songReviews, topSongs, likedArtists, topArtists]);

  const latest = useRef(0);
  const search = useCallback(async (text: string) => {
    const mine = ++latest.current; // answers to an older search are dropped
    if (!text.trim()) { setResults([]); setSearched(false); setLoading(false); return; }
    setLoading(true);
    setSearched(true);
    try {
      const q = encodeURIComponent(text.trim());
      const spotifyType = isAlbum ? 'album' : isArtist ? 'artist' : 'track';
      const res = await fetch(`${API_URL}/search?q=${q}&type=${spotifyType}&typing=1`);
      if (!res.ok) throw new Error(`/search → ${res.status}`);
      const found = await res.json();
      if (mine === latest.current) setResults(found);
    } catch {
      if (mine === latest.current) setResults([]);
    } finally {
      if (mine === latest.current) setLoading(false);
    }
  }, [isAlbum, isArtist]);

  function handleChangeText(text: string) {
    setQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => search(text), 400);
  }

  function handleSelect(item: ResultItem) {
    const slot = slotIndex !== undefined ? parseInt(slotIndex, 10) : -1;
    if (isAlbum) {
      const a = item as CatalogAlbum;
      const album: TopAlbum = { id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl };
      if (replaceId) removeTopAlbum(replaceId);
      if (slot >= 0) addTopAlbumAtSlot(slot, album); else addTopAlbum(album);
    } else if (isArtist) {
      const a = item as CatalogArtist;
      const artist: TopArtist = { id: a.id, name: a.name, artworkUrl: a.artworkUrl };
      if (replaceId) removeTopArtist(replaceId);
      if (slot >= 0) addTopArtistAtSlot(slot, artist); else addTopArtist(artist);
    } else {
      const t = item as CatalogTrack;
      const song: TopSong = { id: t.id, title: t.title, artist: t.artist, artworkUrl: t.artworkUrl, releaseDate: t.releaseDate };
      if (replaceId) removeTopSong(replaceId);
      if (slot >= 0) addTopSongAtSlot(slot, song); else addTopSong(song);
    }
    router.back();
  }

  const placeholder = isAlbum ? 'Search albums…' : isArtist ? 'Search artists…' : 'Search songs…';
  const emptyPrompt = isAlbum ? 'Search for an album to add.' : isArtist ? 'Search for an artist to add.' : 'Search for a song to add.';

  const suggestionsTitle = isAlbum ? "Albums you've logged" : isArtist ? 'Artists you like' : "Songs you've logged";
  const showSuggestions = !loading && !searched && suggestions.length > 0;

  return (
    <View {...closeKeyboardOnTap} style={[styles.container, { backgroundColor: colors.background }]}>
      {/* A sheet on iPhone, so there's no status bar to clear; the whole screen on Android. */}
      <View style={[styles.searchRow, { paddingTop: Platform.OS === 'ios' ? 20 : insets.top + 4 }]}>
      <SearchBackButton colors={colors} onPress={() => router.back()} />
      <View style={[styles.searchBar, { backgroundColor: colors.surface }]}>
        <FontAwesome name="search" size={15} color={colors.subtext} />
        <TextInput
          style={[styles.input, { color: colors.text }]}
          placeholder={placeholder}
          placeholderTextColor={colors.subtext}
          value={query}
          onChangeText={handleChangeText}
          returnKeyType="search"
          onSubmitEditing={() => { if (debounceTimer.current) clearTimeout(debounceTimer.current); search(query); }}
          // With suggestions on screen the keyboard would only cover them.
          autoFocus={suggestions.length === 0}
          autoCorrect={false}
          autoCapitalize="none"
        />
        {query.length > 0 && (
          <Pressable onPress={() => { latest.current++; setQuery(''); setResults([]); setSearched(false); setLoading(false); }} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <FontAwesome name="times-circle" size={15} color={colors.subtext} />
          </Pressable>
        )}
      </View>
      </View>

      {loading && <ActivityIndicator style={styles.spinner} color={colors.tint} />}

      {!loading && searched && results.length === 0 && (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.subtext }]}>No results found.</Text>
        </View>
      )}

      {!loading && !searched && !showSuggestions && (
        <View style={styles.empty}>
          <Text style={[styles.emptyText, { color: colors.subtext }]}>{emptyPrompt}</Text>
        </View>
      )}

      <FlatList
        data={showSuggestions ? suggestions : results}
        keyboardDismissMode="on-drag"
        ListHeaderComponent={showSuggestions ? (
          <Text style={[styles.listTitle, { color: colors.text }]}>{suggestionsTitle}</Text>
        ) : null}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps={listTaps(query)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <PickRow item={item} round={isArtist} colors={colors} onPress={() => handleSelect(item)} />}
      />
    </View>
  );
}

function PickRow({ item, round, colors, onPress }: { item: ResultItem; round: boolean; colors: AppColors; onPress: () => void }) {
  const c = useSearchCard(item.artworkUrl, colors);
  const title = 'name' in item ? item.name : item.title;
  const sub = 'name' in item ? item.genre : item.artist + ('year' in item && item.year ? ` · ${item.year}` : '');
  return <ResultCard c={c} url={item.artworkUrl} round={round} title={title} sub={sub} right={<AddMark c={c} />} onPress={onPress} />;
}

const styles = StyleSheet.create({
  list: { paddingBottom: 40 },
  container: { flex: 1 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, marginBottom: 10 },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
  },
  input: { flex: 1, fontSize: 16, height: '100%' },
  spinner: { marginTop: 40 },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { fontSize: 15 },
  listTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 10 },
});
