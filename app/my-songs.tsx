import {
  StyleSheet,
  View,
  Text,
  FlatList,
  TextInput,
  PixelRatio,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useSongReviews } from '@/context/SongReviewsContext';
import { SongReviewCard } from '@/components/SongReviewCard';
import { SortBar, SortSheet, applySort, SortKey, COMMUNITY_SORTS } from '@/components/SortSheet';
import { useAuth } from '@/context/AuthContext';
import { EmptyCard } from '@/components/EmptyCard';
import { SelectBar, SelectButton, useSelection } from '@/components/SelectToRemove';
import { SongCard, SONG_CARD_GAP, SONG_CARD_H } from '@/components/SongCard';
import { ratingLabel, wholeRating } from '@/lib/volume';
import { SONG_MIN_RATINGS, fetchSongCommunityRatings, fetchUserSongReviews, type SongReview, type SongRatingStats } from '@/lib/songReviews';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// My Songs — every song the user has logged (rated, reviewed or just marked
// listened), newest first. There's no
// view by album or artist: that's My Listend and the album pages, and My Stats.
// With ?userId= it shows another user's songs read-only; tapping a song still
// opens the rate/review sheet for *your* rating of it.

// Songs have no release year here, so the release sorts don't apply.
const EXCLUDED_SORTS: SortKey[] = ['release_new', 'release_old'];

// Fixed heights so the list can lay out a big library arithmetically.
const HEAD_H = Math.ceil(46 * PixelRatio.getFontScale());
const LIST_TOP = 4;

type Row =
  | { kind: 'head'; key: string; title: string; count: number }
  | { kind: 'song'; key: string; song: SongReview };

const songRow = (song: SongReview): Row => ({ kind: 'song', key: song.songId, song });
const rowHeight = (row: Row): number => {
  switch (row.kind) {
    case 'head':  return HEAD_H;
    case 'song':  return SONG_CARD_H + SONG_CARD_GAP;
  }
};

/** All songs: "My Rating" is a section per rating, anything else a plain list.
 * `songs` arrive already sorted. */
function buildRows(songs: SongReview[], sortKey: SortKey): Row[] {
  if (sortKey !== 'my_rating_high' && sortKey !== 'my_rating_low') return songs.map(songRow);

  const groups = new Map<number, SongReview[]>();
  for (const x of songs) {
    const group = groups.get(wholeRating(x.rating));
    if (group) group.push(x); else groups.set(wholeRating(x.rating), [x]);
  }
  return [...groups].flatMap(([rating, group]) => [
    { kind: 'head' as const, key: `head-${rating}`, title: rating > 0 ? `${rating} · ${ratingLabel(rating)}` : 'Not rated', count: group.length },
    ...group.map(songRow),
  ]);
}

type SortableSong = SongReview & {
  year: number;
  dateLogged: string;
  communityAvgRating?: number;
  communityRatingCount?: number;
};

export default function MySongsScreen() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const { isPro, proTheme: ownProTheme } = usePro();
  const { userId: paramUserId, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; proTheme?: string }>();
  const viewingOther = paramUserId || null;
  const themeKey = !viewingOther ? ownProTheme : (paramProTheme ?? 'default');
  const colors = useMemo(
    () => (((!viewingOther ? isPro : !!paramProTheme) && themeKey !== 'default')
      ? themeToColors(getProTheme(themeKey))
      : Colors[colorScheme ?? 'dark']),
    [viewingOther, paramProTheme, isPro, themeKey, colorScheme],
  );
  const isDark = colors.isDark;

  const { songReviews, songsLoaded, removeSongReviews } = useSongReviews();
  const [otherSongs, setOtherSongs] = useState<SongReview[] | null>(null);
  const [otherFailed, setOtherFailed] = useState(false);
  const [sortKey, setSortKey]       = useState<SortKey>('date_new');
  const [shuffled, setShuffled]     = useState<SongReview[] | null>(null);
  const [sheetOpen, setSheetOpen]   = useState(false);
  const [query, setQuery]           = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [stats, setStats]           = useState<Map<string, SongRatingStats>>(new Map());
  const [cardSong, setCardSong]     = useState<SongReview | null>(null);
  const { user } = useAuth();
  const { picked, start: startPicking, stop: stopPicking, toggle: togglePicked } = useSelection();
  const searchInputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!viewingOther) return;
    let cancelled = false;
    setOtherFailed(false);
    fetchUserSongReviews(viewingOther).then(list => {
      if (cancelled) return;
      if (list) setOtherSongs(list);
      else setOtherFailed(true);
    });
    return () => { cancelled = true; };
  }, [viewingOther]);

  const source: SongReview[] = viewingOther ? (otherSongs ?? []) : songReviews;
  const loaded = viewingOther ? otherSongs !== null : songsLoaded;

  // Community averages only matter for the community sorts — fetch lazily.
  const statsForCount = useRef(-1);
  useEffect(() => {
    if (!COMMUNITY_SORTS.has(sortKey)) return;
    if (source.length === 0 || statsForCount.current === source.length) return;
    statsForCount.current = source.length;
    fetchSongCommunityRatings(source.map(x => ({ id: x.songId, title: x.title, artist: x.artist }))).then(m => {
      if (m) setStats(m); else statsForCount.current = -1;
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, source.length]);

  const sorted = useMemo(() => {
    if (shuffled) return shuffled;
    const sortable: SortableSong[] = source.map(x => {
      const st = stats.get(x.songId);
      return {
        ...x,
        year: 0,
        dateLogged: x.listenedAt,
        // Hidden averages (under SONG_MIN_RATINGS) sort as "no rating", like albums.
        communityAvgRating:   st && st.count >= SONG_MIN_RATINGS ? st.sum / st.count : undefined,
        communityRatingCount: st?.count ?? 0,
      };
    });
    return applySort(sortable, sortKey);
  }, [source, sortKey, shuffled, stats]);

  const display = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(x =>
      x.title.toLowerCase().includes(q) ||
      x.artist.toLowerCase().includes(q) ||
      (x.albumTitle ?? '').toLowerCase().includes(q));
  }, [sorted, query]);

  const searching = !!query.trim();
  const rows = useMemo<Row[]>(
    () => (searching ? display.map(songRow) : buildRows(display, sortKey)),
    [display, sortKey, searching],
  );
  const layout = useMemo(() => {
    let offset = LIST_TOP;
    return rows.map((r, index) => {
      const length = rowHeight(r);
      const at = { length, offset, index };
      offset += length;
      return at;
    });
  }, [rows]);

  function handleSelectSort(key: SortKey) {
    setShuffled(key === 'shuffle' ? [...source].sort(() => Math.random() - 0.5) : null);
    setSortKey(key);
  }

  // Like My Listend: a song opens its review card; the card links to the Song page.
  const picking = picked !== null;
  const handlePress = useCallback((song: SongReview) => {
    if (picking) togglePicked(song.songId); else setCardSong(song);
  }, [picking, togglePicked]);
  const handleHold = useCallback((song: SongReview) => {
    if (picking) togglePicked(song.songId); else startPicking(song.songId);
  }, [picking, togglePicked, startPicking]);

  function removePicked() {
    const songs = source.filter(x => picked?.has(x.songId));
    stopPicking();
    setShuffled(prev => prev && prev.filter(x => !picked?.has(x.songId)));
    removeSongReviews(songs.map(x => ({ id: x.songId, title: x.title, artist: x.artist }))).then(ok => {
      if (!ok) Alert.alert("Couldn't remove them all", 'Check your connection and try again.');
    });
  }

  const renderItem = useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'head') return (
      <View style={[s.head, { height: HEAD_H }]}>
        <Text style={[s.headTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
        <Text style={[s.headCount, { color: colors.subtext }]}>{item.count}</Text>
      </View>
    );
    return (
      <SongCard
        song={item.song}
        isDark={isDark}
        onPress={handlePress}
        onHold={viewingOther ? undefined : handleHold}
        picked={picked ? picked.has(item.song.songId) : undefined}
        tint={colors.tint}
      />
    );
  }, [colors, isDark, handlePress, handleHold, viewingOther, picked]);

  let empty: string;
  if (!loaded) empty = otherFailed ? "Couldn't load songs. Try again in a moment." : 'Loading…';
  else if (query.trim()) empty = `No songs matching "${query.trim()}"`;
  else empty = 'No songs';
  const nothing = loaded && source.length === 0;
  const emptyView = !nothing ? (
      <Text style={[s.emptyText, { color: colors.subtext }]}>{empty}</Text>
    ) : viewingOther ? (
      <EmptyCard art="song" title="No songs yet" sub="Songs they rate show up here." colors={colors} style={s.emptyCard} />
    ) : (
      <EmptyCard
        art="song"
        style={s.emptyCard}
        title="Rate your first song"
        sub="Tap any song on an album page to rate it."
        action="Search songs"
        onAction={() => router.navigate('/(tabs)/search')}
        colors={colors}
      />
    );

  return (
    <View {...closeKeyboardOnTap} style={[s.root, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: viewingOther ? 'Songs' : 'My Songs',
        headerRight: !viewingOther && !picking && source.length > 0
          ? () => <SelectButton colors={colors} onPress={() => startPicking()} />
          : undefined,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      {!nothing && (
        <SortBar
          sortKey={sortKey}
          count={display.length}
          noun={display.length === 1 ? 'song' : 'songs'}
          isDark={isDark}
          onPress={() => setSheetOpen(true)}
          onSearchPress={() => {
            const next = !searchOpen;
            setSearchOpen(next);
            if (!next) setQuery('');
            else setTimeout(() => searchInputRef.current?.focus(), 50);
          }}
          searchActive={searchOpen}
          tint={colors.tint}
          bg={colors.background}
          surface={colors.surface}
          subtext={colors.subtext}
          labelColor={colors.text}
        />
      )}
      {searchOpen && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search songs…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      <FlatList
        data={rows}
        renderItem={renderItem}
        keyExtractor={item => item.key}
        getItemLayout={(_, index) => layout[index]}
        contentContainerStyle={s.list}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps={listTaps(query)}
        keyboardDismissMode="on-drag"
        ListEmptyComponent={emptyView}
      />

      {picked && (
        <SelectBar
          count={picked.size}
          noun="song"
          only={picked.size === 1 ? source.find(x => picked.has(x.songId))?.title : undefined}
          colors={colors}
          onCancel={stopPicking}
          onRemove={removePicked}
        />
      )}

      <SortSheet
        colors={colors}
        visible={sheetOpen}
        activeKey={sortKey}
        onSelect={handleSelectSort}
        onClose={() => setSheetOpen(false)}
        isDark={isDark}
        tint={colors.tint}
        excludeKeys={EXCLUDED_SORTS}
      />

      <SongReviewCard
        userId={viewingOther ?? user?.id}
        review={cardSong}
        onClose={() => setCardSong(null)}
        isDark={isDark}
        colors={colors}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  list: { paddingHorizontal: 16, paddingTop: LIST_TOP, paddingBottom: 48 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, flexShrink: 1 },
  headCount: { fontSize: 14, fontWeight: '600' },
  emptyCard: { marginHorizontal: 0, marginTop: 6 },
  emptyText: { textAlign: 'center', marginTop: 80, fontSize: 15, paddingHorizontal: 32, lineHeight: 21 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },
});
