import { ActivityIndicator, View, Text, Pressable, FlatList, TextInput, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useCoverCard } from '@/hooks/useCoverColors';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyCard } from '@/components/EmptyCard';
import { CompactRating } from '@/components/CompactRating';
import { SortBar, SortSheet, applySort, SortKey } from '@/components/SortSheet';
import { useSongReviews } from '@/context/SongReviewsContext';
import { fetchUserSongReviews, type SongReview } from '@/lib/songReviews';
import { listTaps } from '@/lib/keyboard';

// My Reviews → Songs: the user's written song reviews (rated-only songs live
// in My Songs). Own reviews come from context; another user's are fetched.

const SORTS_WITHOUT_DATA: SortKey[] = [
  'release_new', 'release_old', 'avg_rating_high', 'avg_rating_low',
  'num_ratings_high', 'num_ratings_low', 'duration_long', 'duration_short',
];

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Painted from the cover, like every other review in the app. */
const SongReviewRow = memo(function SongReviewRow({ item, isDark, onOpen }: {
  item: SongReview; isDark: boolean; onOpen: (r: SongReview) => void;
}) {
  const c = useCoverCard(item.artworkUrl, isDark);
  return (
    <Pressable onPress={() => onOpen(item)} style={({ pressed }) => [s.row, { backgroundColor: c.bg, opacity: pressed ? 0.8 : 1 }]}>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[s.art, { backgroundColor: c.chip, alignItems: 'center', justifyContent: 'center' }]}>
          <FontAwesome name="music" size={16} color={c.subtext} />
        </View>
      )}
      <View style={s.body}>
        <View style={s.titleRow}>
          <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{item.title}</Text>
          {item.isFavorite && <Ionicons name="trophy" size={11} color={c.text} />}
        </View>
        <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>
          {item.artist}{item.albumTitle ? ` · ${item.albumTitle}` : ''}
        </Text>
        <View style={s.metaRow}>
          {item.rating > 0 && (
            <CompactRating value={item.rating} color={c.text} size={11} />
          )}
          <Text style={[s.date, { color: c.subtext }]}>{formatDate(item.listenedAt)}</Text>
        </View>
        <Text style={[s.review, { color: c.text }]} numberOfLines={3}>{item.review}</Text>
      </View>
    </Pressable>
  );
});

export function SongReviewsTab({ viewingUserId, colors, isDark, onOpen }: {
  /** Another user's id, or null for your own. */
  viewingUserId: string | null;
  colors: any;
  isDark: boolean;
  onOpen: (song: SongReview) => void;
}) {
  const router = useRouter();
  const { songReviews, songsLoaded } = useSongReviews();
  const [other, setOther] = useState<SongReview[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('date_new');
  const [shuffled, setShuffled] = useState<SongReview[] | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!viewingUserId) return;
    let cancelled = false;
    setFailed(false);
    fetchUserSongReviews(viewingUserId).then(list => {
      if (cancelled) return;
      if (list) setOther(list); else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [viewingUserId]);

  const loaded  = viewingUserId ? other !== null : songsLoaded;
  const written = useMemo(
    () => (viewingUserId ? (other ?? []) : songReviews).filter(x => !!x.review),
    [viewingUserId, other, songReviews],
  );

  const sorted = useMemo(() => {
    if (shuffled) return shuffled;
    return applySort(written.map(x => ({ ...x, year: 0, dateLogged: x.listenedAt })), sortKey);
  }, [written, sortKey, shuffled]);

  const display = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(x =>
      x.title.toLowerCase().includes(q) ||
      x.artist.toLowerCase().includes(q) ||
      (x.review ?? '').toLowerCase().includes(q));
  }, [sorted, query]);

  return (
    <>
      {written.length > 0 && <SortBar
        sortKey={sortKey}
        count={display.length}
        noun="reviews"
        isDark={isDark}
        onPress={() => setSheetOpen(true)}
        onSearchPress={() => {
          const next = !searchOpen;
          setSearchOpen(next);
          if (!next) setQuery('');
          else setTimeout(() => searchRef.current?.focus(), 50);
        }}
        searchActive={searchOpen}
        tint={colors.tint}
        bg={colors.background}
        surface={colors.surface}
        subtext={colors.subtext}
        labelColor={colors.text}
      />}
      {searchOpen && written.length > 0 && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search song reviews…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      <FlatList
        data={display}
        keyExtractor={item => item.songId}
        style={{ flex: 1 }}
        contentContainerStyle={s.list}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps={listTaps(query)}
        keyboardDismissMode="on-drag"
        ListEmptyComponent={!loaded ? (
          failed
            ? <View style={s.empty}><Text style={[s.emptyTitle, { color: colors.text }]}>Couldn't load song reviews.</Text></View>
            : <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
        ) : query.trim() ? (
          <View style={s.empty}><Text style={[s.emptyTitle, { color: colors.text }]}>{`No song reviews matching "${query.trim()}"`}</Text></View>
        ) : (
          <EmptyCard
            art="songReview"
            style={{ marginHorizontal: 0 }}
            title={viewingUserId ? 'No song reviews yet' : 'Review your first song'}
            sub={viewingUserId ? 'Song reviews they write show up here.' : 'Tap a track on any album to write about it.'}
            action={viewingUserId ? undefined : 'Search songs'}
            onAction={() => router.navigate('/(tabs)/search')}
            colors={colors}
          />
        )}
        renderItem={({ item }) => (
          <SongReviewRow item={item} isDark={isDark} onOpen={onOpen} />
        )}
      />
      <SortSheet
        colors={colors}
        visible={sheetOpen}
        activeKey={sortKey}
        onSelect={key => {
          setShuffled(key === 'shuffle' ? [...written].sort(() => Math.random() - 0.5) : null);
          setSortKey(key);
        }}
        onClose={() => setSheetOpen(false)}
        isDark={isDark}
        tint={colors.tint}
        excludeKeys={SORTS_WITHOUT_DATA}
      />
    </>
  );
}

const s = StyleSheet.create({
  list: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 48 },
  row: { flexDirection: 'row', gap: 14, padding: 14, marginBottom: 10, borderRadius: 18 },
  art: { width: 64, height: 64, borderRadius: 10 },
  body: { flex: 1, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1 },
  sub: { fontSize: 13 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 1 },
  date: { fontSize: 12 },
  review: { fontSize: 14, lineHeight: 20, marginTop: 3 },
  empty: { alignItems: 'center', marginTop: 80, paddingHorizontal: 32, gap: 8 },
  emptyTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },
});
