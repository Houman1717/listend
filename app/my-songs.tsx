import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  TextInput,
  PixelRatio,
  LayoutAnimation,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { CompactRating } from '@/components/CompactRating';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useSongReviews } from '@/context/SongReviewsContext';
import { SongReviewCard } from '@/components/SongReviewCard';
import { SortBar, SortSheet, applySort, SortKey, COMMUNITY_SORTS } from '@/components/SortSheet';
import { useAuth } from '@/context/AuthContext';
import { LibraryHero, LIBRARY_HERO_H, LIBRARY_HERO_GAP } from '@/components/LibraryHero';
import { EmptyList, FilterTabs } from '@/components/ListChrome';
import { SongGroupCard, songGroupHeight } from '@/components/SongGroupCard';
import { groupSongs, type SongGroup } from '@/lib/songGroups';
import { ratingLabel, wholeRating } from '@/lib/volume';
import { SONG_MIN_RATINGS, fetchSongCommunityRatings, fetchUserSongReviews, type SongReview, type SongRatingStats } from '@/lib/songReviews';

// My Songs — every song the user has logged (rated, reviewed or just marked
// listened). Opens on a card per album, since one row per song gets endless;
// Artists groups the same way and All songs is the plain list.
// With ?userId= it shows another user's songs read-only; tapping a song still
// opens the rate/review sheet for *your* rating of it.

// Songs have no release year here, so the release sorts don't apply.
const EXCLUDED_SORTS: SortKey[] = ['release_new', 'release_old'];

// Fixed row height so the list can lay out a big library arithmetically.
const ROW_H = Math.ceil(72 * PixelRatio.getFontScale());
const HEAD_H = Math.ceil(46 * PixelRatio.getFontScale());
const LIST_TOP = 4;

type Tab = 'albums' | 'artists' | 'songs';
const TABS: { key: Tab; label: string }[] = [
  { key: 'albums',  label: 'Albums' },
  { key: 'artists', label: 'Artists' },
  { key: 'songs',   label: 'All songs' },
];

type Row =
  | { kind: 'group'; key: string; group: SongGroup; open: boolean }
  | { kind: 'hero'; key: string; song: SongReview }
  | { kind: 'head'; key: string; title: string; count: number }
  | { kind: 'song'; key: string; song: SongReview };

const songRow = (song: SongReview): Row => ({ kind: 'song', key: song.songId, song });
const rowHeight = (row: Row): number => {
  switch (row.kind) {
    case 'group': return songGroupHeight(row.group, row.open);
    case 'hero':  return LIBRARY_HERO_H + LIBRARY_HERO_GAP;
    case 'head':  return HEAD_H;
    case 'song':  return ROW_H;
  }
};

/** All songs, same shape as My Listend: newest first leads with your latest listen, "My
 * Rating" is a section per rating, anything else a plain list. `songs` arrive
 * already sorted. */
function buildRows(songs: SongReview[], sortKey: SortKey): Row[] {
  if (sortKey === 'date_new' && songs.length > 0) {
    const [latest, ...rest] = songs;
    return [{ kind: 'hero', key: `hero-${latest.songId}`, song: latest }, ...rest.map(songRow)];
  }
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

const SongRow = memo(function SongRow({ song, colors, isDark, onPress }: {
  song: SongReview;
  colors: any;
  isDark: boolean;
  onPress: (song: SongReview) => void;
}) {
  return (
    <Pressable
      onPress={() => onPress(song)}
      style={({ pressed }) => [s.row, { height: ROW_H, opacity: pressed ? 0.7 : 1 }]}>
      {song.artworkUrl ? (
        <ExpoImage source={{ uri: song.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" transition={200} />
      ) : (
        <View style={[s.art, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
          <FontAwesome name="music" size={16} color={colors.subtext} />
        </View>
      )}
      <View style={s.text}>
        <View style={s.titleRow}>
          <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{song.title}</Text>
          {song.isFavorite && <Ionicons name="trophy" size={11} color={colors.tint} />}
        </View>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>
          {song.artist}{song.albumTitle ? ` · ${song.albumTitle}` : ''}
        </Text>
      </View>
      <View style={s.right}>
        {song.rating > 0 ? (
          <CompactRating value={song.rating} color={colors.tint} />
        ) : (
          <Text style={[s.listened, { color: colors.subtext }]}>Listened</Text>
        )}
        {!!song.review && <FontAwesome name="quote-left" size={9} color={colors.tint} />}
      </View>
    </Pressable>
  );
});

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

  const { songReviews, songsLoaded } = useSongReviews();
  const [otherSongs, setOtherSongs] = useState<SongReview[] | null>(null);
  const [otherFailed, setOtherFailed] = useState(false);
  const [sortKey, setSortKey]       = useState<SortKey>('date_new');
  const [shuffled, setShuffled]     = useState<SongReview[] | null>(null);
  const [sheetOpen, setSheetOpen]   = useState(false);
  const [query, setQuery]           = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [stats, setStats]           = useState<Map<string, SongRatingStats>>(new Map());
  const [cardSong, setCardSong]     = useState<SongReview | null>(null);
  const [tab, setTab]               = useState<Tab>('albums');
  const [openKeys, setOpenKeys]     = useState<ReadonlySet<string>>(new Set());
  const { user } = useAuth();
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

  // Searching looks for a song, so it always lists songs whichever tab it's on.
  const searching = !!query.trim();
  const groups = useMemo(
    () => (searching || tab === 'songs' ? null : groupSongs(display, tab, sortKey)),
    [display, tab, sortKey, searching],
  );
  const rows = useMemo<Row[]>(() => {
    if (groups) return groups.map(group => ({ kind: 'group', key: group.key, group, open: openKeys.has(group.key) }));
    return searching ? display.map(songRow) : buildRows(display, sortKey);
  }, [groups, openKeys, display, sortKey, searching]);
  const count = groups?.length ?? display.length;
  const noun  = groups ? (tab === 'albums' ? 'album' : 'artist') : 'song';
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
  const handlePress = useCallback((song: SongReview) => setCardSong(song), []);
  const toggleGroup = useCallback((key: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'));
    setOpenKeys(prev => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }, []);
  const renderItem = useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'group') return (
      <SongGroupCard group={item.group} open={item.open} isDark={isDark} onToggle={toggleGroup} onSongPress={handlePress} />
    );
    if (item.kind === 'head') return (
      <View style={[s.head, { height: HEAD_H }]}>
        <Text style={[s.headTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
        <Text style={[s.headCount, { color: colors.subtext }]}>{item.count}</Text>
      </View>
    );
    const { song } = item;
    if (item.kind === 'hero') return (
      <LibraryHero
        artworkUrl={song.artworkUrl}
        label="Latest listen"
        title={song.title}
        subtitle={song.artist}
        isDark={isDark}
        onPress={() => handlePress(song)}
        footer={c => (
          <View style={s.heroMeta}>
            {song.rating > 0
              ? <CompactRating value={song.rating} color={c.text} />
              : <Text style={[s.listened, { color: c.subtext }]}>Listened</Text>}
            {!!song.review && <FontAwesome name="quote-left" size={9} color={c.text} />}
          </View>
        )}
      />
    );
    return <SongRow song={song} colors={colors} isDark={isDark} onPress={handlePress} />;
  }, [colors, isDark, handlePress, toggleGroup]);

  let empty: string;
  if (!loaded) empty = otherFailed ? "Couldn't load songs. Try again in a moment." : 'Loading…';
  else if (query.trim()) empty = `No songs matching "${query.trim()}"`;
  else empty = 'No songs';
  const nothing = loaded && source.length === 0;

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: viewingOther ? 'Songs' : 'My Songs',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      <FilterTabs tabs={TABS} active={tab} onChange={setTab} colors={colors} />
      {!nothing && (
        <SortBar
          sortKey={sortKey}
          count={count}
          noun={count === 1 ? noun : `${noun}s`}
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
        // A fresh list per tab, so each one starts at the top.
        key={tab}
        data={rows}
        renderItem={renderItem}
        keyExtractor={item => item.key}
        getItemLayout={(_, index) => layout[index]}
        contentContainerStyle={s.list}
        initialNumToRender={14}
        maxToRenderPerBatch={14}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={!nothing ? (
          <Text style={[s.emptyText, { color: colors.subtext }]}>{empty}</Text>
        ) : viewingOther ? (
          <EmptyList icon="play-circle-o" title="No songs yet" colors={colors} />
        ) : (
          <EmptyList
            icon="play-circle-o"
            title="Rate your first song"
            sub="Tap a song on any album page, or search for one."
            action="Search songs"
            onAction={() => router.navigate('/(tabs)/search')}
            colors={colors}
          />
        )}
      />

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
  heroMeta: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  art: { width: 56, height: 56, borderRadius: 10 },
  text: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1 },
  sub: { fontSize: 13 },
  right: { alignItems: 'flex-end', gap: 5 },
  listened: { fontSize: 12 },
  emptyText: { textAlign: 'center', marginTop: 80, fontSize: 15, paddingHorizontal: 32, lineHeight: 21 },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },
});
