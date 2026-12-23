import {
  StyleSheet,
  View,
  Text,
  TextInput,
  FlatList,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useState, useRef, useCallback, useMemo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useAlbums, TopAlbum, TopSong, TopArtist } from '@/context/AlbumsContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { useLikedArtists } from '@/context/LikedArtistsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { songKey } from '@/lib/songReviews';
import { CatalogAlbum, CatalogTrack, CatalogArtist } from '@/context/CatalogService';

// ─── Backend URL ──────────────────────────────────────────────────────────────

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

type ResultItem = CatalogAlbum | CatalogTrack | CatalogArtist;

const MAX_SUGGESTIONS = 50;

export default function PickItemScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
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

  const search = useCallback(async (text: string) => {
    if (!text.trim()) { setResults([]); setSearched(false); return; }
    setLoading(true);
    setSearched(true);
    try {
      const q = encodeURIComponent(text.trim());
      const spotifyType = isAlbum ? 'album' : isArtist ? 'artist' : 'track';
      const res = await fetch(`${API_URL}/search?q=${q}&type=${spotifyType}`);
      if (!res.ok) throw new Error(`/search → ${res.status}`);
      setResults(await res.json());
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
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

  const suggestionsTitle = isAlbum ? "ALBUMS YOU'VE LOGGED" : isArtist ? 'ARTISTS YOU LIKE' : "SONGS YOU'VE LOGGED";
  const showSuggestions = !loading && !searched && suggestions.length > 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.searchBar, { backgroundColor: isDark ? '#2e2018' : '#efefef' }]}>
        <Text style={[styles.searchIcon, { color: colors.subtext }]}>⌕</Text>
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
          <Pressable onPress={() => { setQuery(''); setResults([]); setSearched(false); }}>
            <Text style={[styles.clearButton, { color: colors.subtext }]}>✕</Text>
          </Pressable>
        )}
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
          <Text style={[styles.listTitle, { color: colors.subtext }]}>{suggestionsTitle}</Text>
        ) : null}
        keyExtractor={(item) => item.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          const isArtistItem = isArtist;
          const title = isArtistItem
            ? (item as CatalogArtist).name
            : isAlbum
            ? (item as CatalogAlbum).title
            : (item as CatalogTrack).title;
          const sub = isArtistItem
            ? (item as CatalogArtist).genre
            : isAlbum
            ? `${(item as CatalogAlbum).artist} · ${(item as CatalogAlbum).year || ''}`
            : (item as CatalogTrack).artist;
          const artworkRadius = isArtistItem ? 26 : 4;
          return (
            <Pressable
              style={({ pressed }) => [
                styles.resultRow,
                { backgroundColor: pressed ? (isDark ? '#2a1e14' : '#f5e6c8') : 'transparent' },
              ]}
              onPress={() => handleSelect(item)}>
              {item.artworkUrl ? (
                <ExpoImage source={{ uri: item.artworkUrl }} style={[styles.artwork, { borderRadius: artworkRadius }]} 
            contentFit="cover" cachePolicy="disk"
          />
              ) : (
                <View style={[styles.artwork, { borderRadius: artworkRadius, backgroundColor: isDark ? '#2a1e14' : '#e0e0e0' }]} />
              )}
              <View style={styles.resultText}>
                <Text style={[styles.resultTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
                {sub ? <Text style={[styles.resultArtist, { color: colors.subtext }]} numberOfLines={1}>{sub}</Text> : null}
              </View>
              <Text style={[styles.addIcon, { color: colors.tint }]}>+</Text>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => (
          <View style={[styles.separator, { backgroundColor: isDark ? '#2a1e14' : '#eee' }]} />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    margin: 12,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  searchIcon: { fontSize: 22, marginRight: 6, marginTop: -2 },
  input: { flex: 1, fontSize: 16, height: '100%' },
  clearButton: { fontSize: 14, paddingLeft: 8 },
  spinner: { marginTop: 40 },
  empty: { alignItems: 'center', marginTop: 60 },
  emptyText: { fontSize: 15 },
  listTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 1.4, paddingHorizontal: 16, paddingTop: 6, paddingBottom: 6 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  artwork: { width: 52, height: 52 },
  resultText: { flex: 1, marginLeft: 12, gap: 3 },
  resultTitle: { fontSize: 15, fontWeight: '600' },
  resultArtist: { fontSize: 13 },
  addIcon: { fontSize: 24, fontWeight: '300', marginLeft: 8 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 80 },
});
