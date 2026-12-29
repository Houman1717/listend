import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  TextInput,
  Alert,
  PixelRatio,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useState, useMemo, useEffect, useRef, useCallback, memo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { EmptyCard } from '@/components/EmptyCard';
import { SortBar, SortSheet, applySort, SortKey, COMMUNITY_SORTS, DURATION_SORTS } from '@/components/SortSheet';
import { fetchCommunityStats, communityStatsKey } from '@/lib/communityStats';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { reportContent } from '@/lib/reports';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { primaryGenre } from '@/lib/genres';
import { PickMark, SelectBar, SelectButton, useSelection } from '@/components/SelectToRemove';
import { LibraryHero, LIBRARY_HERO_H as HERO_H } from '@/components/LibraryHero';
import { ratingLabel, wholeRating } from '@/lib/volume';
import { useLibraryFilters } from '@/hooks/useLibraryFilters';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

const PADDING = 16;
const GAP     = 12;
const COLS    = 3;
const LIST_TOP = 4;
// Height of the title + artist + badge block under each cover. Fixed, so every
// grid row is exactly as tall as the next and the list can lay 900 albums out
// arithmetically instead of measuring them. Measured: title 6+16, artist 1+15,
// badges 3+13 = 54, plus slack for Android's taller bold metrics.
//
// Scaled by the device font scale, because Text scales with the OS text-size
// setting by default — without this, a reader on large type overflows the row.
// Read once at load, so a text-size change applies on next launch.
const META_H = Math.ceil(58 * PixelRatio.getFontScale());

const HEAD_H = Math.ceil(46 * PixelRatio.getFontScale());

// A library big enough to need more pages than this isn't one we can render.
const MAX_LIBRARY_PAGES = 20;

const COVER_COLORS = ['#2d5a27','#7a4a2e','#1a3018','#d4a017','#7a3a1a','#8b1a1a','#1a5a5a','#4a2818'];

// ─── Volume + bars badge ──────────────────────────────────────────────────────

function VolumeBadge({ rating, showNumber, isDark, tint = '#D4A017', off }: { rating: number; showNumber?: boolean; isDark?: boolean; tint?: string; off?: string }) {
  const inactive = off ? off : isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SpeakerIcon rating={rating} offColor={inactive} size={9} color={tint} />
      <VolumeBars rating={rating} activeColor={tint} inactiveColor={inactive} />
      {showNumber && (
        <Text style={{ color: tint, fontSize: 10, fontWeight: '700' }}>{rating}</Text>
      )}
    </View>
  );
}


// ─── Album card ───────────────────────────────────────────────────────────────

const AlbumCard = memo(function AlbumCard({
  album,
  cardWidth,
  colors,
  isDark,
  onPress,
  onHold,
  picked,
}: {
  album: LoggedAlbum;
  cardWidth: number;
  colors: any;
  isDark: boolean;
  onPress: (album: LoggedAlbum) => void;
  onHold?: (album: LoggedAlbum) => void;
  /** Set while several are being picked: whether this one is. */
  picked?: boolean;
}) {
  return (
    <Pressable
      onPress={() => onPress(album)}
      onLongPress={onHold && (() => onHold(album))}
      accessibilityState={picked === undefined ? undefined : { selected: picked }}
      style={({ pressed }) => [s.card, { width: cardWidth, height: cardWidth + META_H, opacity: pressed ? 0.7 : 1 }]}>
      {album.artworkUrl ? (
        <ExpoImage
          source={{ uri: album.artworkUrl }}
          style={{ width: cardWidth, height: cardWidth, borderRadius: 10 }}
          contentFit="cover"
          cachePolicy="disk"
          transition={200}
        />
      ) : (
        <View style={[s.fallback, { width: cardWidth, height: cardWidth, backgroundColor: album.coverColor }]}>
          <Text style={[s.fallbackText, { fontSize: cardWidth * 0.32 }]}>{album.title.charAt(0)}</Text>
        </View>
      )}
      {picked !== undefined && <PickMark on={picked} colors={colors} />}
      <Text style={[s.cardTitle,  { color: colors.text    }]} numberOfLines={1}>{album.title}</Text>
      <Text style={[s.cardArtist, { color: colors.subtext }]} numberOfLines={1}>{album.artist}</Text>
      {((album.lastRating ?? album.rating) > 0 || !!(album.lastReview ?? album.review) || album.isRelistened) && (
        <View style={{ marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {(album.lastRating ?? album.rating) > 0 && (
            <VolumeBadge rating={album.lastRating ?? album.rating} showNumber isDark={isDark} tint={colors.tint} />
          )}
          {!!(album.lastReview ?? album.review) && (
            <FontAwesome name="quote-left" size={8} color={colors.tint} />
          )}
          {!!album.isRelistened && (
            <FontAwesome name="repeat" size={8} color={colors.tint} />
          )}
        </View>
      )}
    </Pressable>
  );
});

// ─── Rows ─────────────────────────────────────────────────────────────────────

type Row =
  | { kind: 'head'; key: string; title: string; count: number }
  | { kind: 'hero'; key: string; album: LoggedAlbum; label: string }
  | { kind: 'albums'; key: string; albums: LoggedAlbum[] };

const ratingOf = (a: LoggedAlbum) => a.lastRating ?? a.rating;

function gridRows(albums: LoggedAlbum[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < albums.length; i += COLS) {
    const slice = albums.slice(i, i + COLS);
    rows.push({ kind: 'albums', key: slice.map(a => a.id).join('|'), albums: slice });
  }
  return rows;
}

/**
 * Newest first leads with your latest listen as a wide card; "My Rating" is a
 * shelf per rating. Every other sort is one plain grid — months belong to
 * Sessions. Expects `albums` already sorted.
 */
function buildRows(albums: LoggedAlbum[], sortKey: SortKey): Row[] {
  if (sortKey === 'date_new' && albums.length > 0) {
    const [latest, ...rest] = albums;
    return [{ kind: 'hero', key: `hero-${latest.id}`, album: latest, label: 'Latest listen' }, ...gridRows(rest)];
  }
  if (sortKey !== 'my_rating_high' && sortKey !== 'my_rating_low') return gridRows(albums);

  const groups = new Map<number, LoggedAlbum[]>();
  for (const a of albums) groups.set(wholeRating(ratingOf(a)), [...(groups.get(wholeRating(ratingOf(a))) ?? []), a]);
  return [...groups].flatMap(([rating, group]) => [
    { kind: 'head' as const, key: `head-${rating}`, title: rating > 0 ? `${rating} · ${ratingLabel(rating)}` : 'Not rated', count: group.length },
    ...gridRows(group),
  ]);
}

const HeroCard = memo(function HeroCard({ album, label, isDark, onPress, onHold, picked, tint }: {
  album: LoggedAlbum; label: string; isDark: boolean; onPress: (album: LoggedAlbum) => void;
  onHold?: (album: LoggedAlbum) => void; picked?: boolean; tint: string;
}) {
  const rating = ratingOf(album);
  return (
    <LibraryHero
      artworkUrl={album.artworkUrl}
      label={label}
      title={album.title}
      subtitle={album.artist}
      isDark={isDark}
      onPress={() => onPress(album)}
      onHold={onHold && (() => onHold(album))}
      picked={picked}
      tint={tint}
      footer={c => (
        <View style={s.heroMeta}>
          {rating > 0 && <VolumeBadge rating={rating} showNumber tint={c.text} off={c.off} />}
          {!!(album.lastReview ?? album.review) && <FontAwesome name="quote-left" size={9} color={c.text} />}
          {!!album.isRelistened && <FontAwesome name="repeat" size={9} color={c.text} />}
        </View>
      )}
    />
  );
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MyListendScreen() {
  const { width } = useWindowDimensions();
  const cardWidth = (width - PADDING * 2 - GAP * (COLS - 1)) / COLS;
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const { userId: paramUserId, username: paramUsername, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; username?: string; proTheme?: string }>();
  const _themeKey = !paramUserId ? ownProTheme : (paramProTheme ?? 'default');
  // Memoised: themeToColors builds a fresh object every call, and a new colors
  // object on every render would defeat the memo on all 900 cards.
  const colors = useMemo(
    () => (((!paramUserId ? isPro : !!paramProTheme) && _themeKey !== 'default')
      ? themeToColors(getProTheme(_themeKey))
      : Colors[colorScheme ?? 'dark']),
    [paramUserId, paramProTheme, isPro, _themeKey, colorScheme],
  );
  const isDark = colors.isDark;
  const rowHeight = cardWidth + META_H + GAP;
  const router = useRouter();
  const { loggedAlbums, removeLoggedAlbum, removeLoggedAlbums, updateDurations, undoLastReListenEntry, isRemoteLoaded } = useAlbums();
  const { user } = useAuth();

  const viewingOther = paramUserId || null;
  const [otherAlbums, setOtherAlbums] = useState<LoggedAlbum[]>([]);
  const [sortKey, setSortKey]       = useState<SortKey>('date_new');
  const [shuffled, setShuffled]     = useState<LoggedAlbum[] | null>(null);
  const [sheetOpen, setSheetOpen]   = useState(false);
  const [query, setQuery]           = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const { picked, start: startPicking, stop: stopPicking, toggle: togglePicked } = useSelection();
  const searchInputRef = useRef<import('react-native').TextInput>(null);

  // Review modal state
  const [selectedAlbum,  setSelectedAlbum]  = useState<LoggedAlbum | null>(null);
  const [profileUsername, setProfileUsername] = useState<string>(paramUsername ?? '');
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);

  // Fetch the profile username + avatar for author row in the modal
  useEffect(() => {
    const uid = viewingOther || user?.id;
    if (!uid) return;
    supabase
      .from('profiles')
      .select('username, display_name, avatar_url')
      .eq('id', uid)
      .single()
      .then(({ data }) => {
        if (data?.username) setProfileUsername(data.username);
        setProfileDisplayName((data as any)?.display_name ?? '');
        if (data?.avatar_url) setProfileAvatarUrl(data.avatar_url);
      });
  }, [viewingOther, user?.id]);

  useEffect(() => {
    if (!viewingOther) return;
    let cancelled = false;

    (async () => {
      // Paged: a single select stops at PostgREST's 1000-row cap, which a
      // heavy library is already brushing against.
      const [albums, reListens] = await Promise.all([
        fetchAllRows<any>((from, to) => supabase
          .from('user_albums')
          .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at, duration_ms, genre_tags')
          .eq('user_id', viewingOther)
          .not('listened_at', 'is', null)
          .order('listened_at', { ascending: false })
          .range(from, to), MAX_LIBRARY_PAGES),
        fetchAllRows<any>((from, to) => supabase
          .from('re_listens')
          .select('spotify_id, rating, review, listened_at')
          .eq('user_id', viewingOther)
          .order('listened_at', { ascending: false })
          .range(from, to), MAX_LIBRARY_PAGES),
      ]);
      if (cancelled || !albums) return;

      // Build per-album re-listen summary (rows already ordered newest-first)
      type RLSummary = { count: number; lastRating: number; lastReview?: string };
      const rlMap = new Map<string, RLSummary>();
      for (const r of (reListens ?? []) as any[]) {
        const existing = rlMap.get(r.spotify_id);
        if (!existing) {
          rlMap.set(r.spotify_id, { count: 1, lastRating: r.rating ?? 0, lastReview: r.review ?? undefined });
        } else {
          existing.count++;
        }
      }

      setOtherAlbums(albums.map((a, i) => {
        const rl = rlMap.get(a.spotify_id);
        return {
          id:            a.spotify_id,
          title:         a.title      ?? '',
          artist:        a.artist     ?? '',
          year:          a.year       ?? 0,
          rating:        a.rating     ?? 0,
          review:        a.review     ?? undefined,
          dateLogged:    a.listened_at ?? new Date().toISOString(),
          artworkUrl:    a.artwork_url ?? undefined,
          coverColor:    COVER_COLORS[i % COVER_COLORS.length],
          durationMs:    a.duration_ms ?? undefined,
          genreTags:     a.genre_tags ?? [],
          isRelistened:  !!rl,
          reListenCount: rl?.count,
          lastRating:    rl?.lastRating,
          lastReview:    rl?.lastReview,
        };
      }));
    })();

    return () => { cancelled = true; };
  }, [viewingOther]);

  const sourceAlbums = viewingOther ? otherAlbums : loggedAlbums;

  // ── Community stats (avg rating + popularity) — matched by title+artist,
  // popularity = distinct listeners (not just ratings), same as Discover ──────
  const [communityStatsMap, setCommunityStatsMap] = useState<Map<string, import('@/lib/communityStats').CommunityStats>>(new Map());

  // Loaded lazily — see COMMUNITY_SORTS. Keyed on list length so a library that
  // grows while the screen is open re-asks, without looping on every render.
  const statsForCount = useRef(-1);
  useEffect(() => {
    if (!COMMUNITY_SORTS.has(sortKey)) return;
    if (sourceAlbums.length === 0 || statsForCount.current === sourceAlbums.length) return;
    statsForCount.current = sourceAlbums.length;
    fetchCommunityStats(sourceAlbums)
      .then(setCommunityStatsMap)
      .catch(() => { statsForCount.current = -1; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, sourceAlbums.length]);

  // Durations for any album that doesn't have one yet — also lazy, and batched
  // both ways: the endpoint rejects a full library's worth of ids in one query,
  // and applying the answers one at a time re-rendered the grid per album.
  const durationsForCount = useRef(-1);
  useEffect(() => {
    if (!DURATION_SORTS.has(sortKey)) return;
    const missing = sourceAlbums.filter(a => !a.durationMs).map(a => a.id);
    if (missing.length === 0 || durationsForCount.current === missing.length) return;
    durationsForCount.current = missing.length;

    let cancelled = false;

    (async () => {
      const found = await fetchAlbumDurations(missing, () => cancelled);
      if (cancelled || Object.keys(found).length === 0) return;

      if (viewingOther) {
        setOtherAlbums(prev => prev.map(a => (found[a.id] ? { ...a, durationMs: found[a.id] } : a)));
      } else {
        updateDurations(found);
      }
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, sourceAlbums.length, viewingOther]);

  // Sorting is kept out of the search memo so typing doesn't re-sort — and
  // re-key — the whole library on every keystroke.
  const sortedAlbums = useMemo(() => {
    if (shuffled) return shuffled;
    const enriched = communityStatsMap.size === 0 ? sourceAlbums : sourceAlbums.map(a => {
      const stats = communityStatsMap.get(communityStatsKey(a.title, a.artist));
      return stats ? { ...a, communityAvgRating: stats.avg, communityRatingCount: stats.count } : a;
    });
    return applySort(enriched, sortKey);
  }, [sourceAlbums, sortKey, shuffled, communityStatsMap]);

  const { filters, filtered: filteredAlbums, label: filterLabel, filterActive } =
    useLibraryFilters(sourceAlbums, sortedAlbums, primaryGenre);

  const displayAlbums = useMemo(() => {
    if (!query.trim()) return filteredAlbums;
    const q = query.toLowerCase();
    return filteredAlbums.filter(a =>
      a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );
  }, [filteredAlbums, query]);

  function handleSelectSort(key: SortKey) {
    if (key === 'shuffle') {
      setShuffled([...sourceAlbums].sort(() => Math.random() - 0.5));
    } else {
      setShuffled(null);
    }
    setSortKey(key);
  }

  function handleAlbumNavigate(album: LoggedAlbum) {
    navigateToAlbum(router, album);
  }

  // Stable so the memoised cards don't all re-render when anything else moves.
  const picking = picked !== null;
  const handleAlbumPress = useCallback((album: LoggedAlbum) => {
    if (picking) togglePicked(album.id); else setSelectedAlbum(album);
  }, [picking, togglePicked]);
  const handleAlbumHold = useCallback((album: LoggedAlbum) => {
    if (picking) togglePicked(album.id); else startPicking(album.id);
  }, [picking, togglePicked, startPicking]);

  function removePicked() {
    const ids = [...(picked ?? [])];
    stopPicking();
    setShuffled(prev => prev && prev.filter(a => !ids.includes(a.id)));
    removeLoggedAlbums(ids).then(ok => {
      if (!ok) Alert.alert("Couldn't remove them all", 'Check your connection and try again.');
    });
  }

  // Search results are a plain grid: headings around one or two matches are noise.
  const searching = !!query.trim();
  const rows = useMemo(
    () => (searching ? gridRows(displayAlbums) : buildRows(displayAlbums, sortKey)),
    [displayAlbums, searching, sortKey],
  );
  // Every row's height is known up front (see META_H), so the list can place a
  // 900-album library without mounting or measuring any of it.
  const layout = useMemo(() => {
    let offset = LIST_TOP;
    return rows.map((r, index) => {
      const length = r.kind === 'head' ? HEAD_H : r.kind === 'hero' ? HERO_H + GAP : rowHeight;
      const at = { length, offset, index };
      offset += length;
      return at;
    });
  }, [rows, rowHeight]);

  const hold = viewingOther ? undefined : handleAlbumHold;
  const renderItem = useCallback(({ item }: { item: Row }) => {
    if (item.kind === 'head') {
      return (
        <View style={[s.head, { height: HEAD_H }]}>
          <Text style={[s.headTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
          <Text style={[s.headCount, { color: colors.subtext }]}>{item.count}</Text>
        </View>
      );
    }
    if (item.kind === 'hero') {
      return <HeroCard album={item.album} label={item.label} isDark={isDark} onPress={handleAlbumPress} onHold={hold} picked={picked ? picked.has(item.album.id) : undefined} tint={colors.tint} />;
    }
    return (
      <View style={s.row}>
        {item.albums.map(a => (
          <AlbumCard key={a.id} album={a} cardWidth={cardWidth} colors={colors} isDark={isDark} onPress={handleAlbumPress} onHold={hold} picked={picked ? picked.has(a.id) : undefined} />
        ))}
      </View>
    );
  }, [cardWidth, colors, isDark, handleAlbumPress, hold, picked]);

  return (
    <View {...closeKeyboardOnTap} style={[s.root, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: viewingOther ? 'Listend' : 'My Listend',
        headerRight: !viewingOther && !picking && sourceAlbums.length > 0
          ? () => <SelectButton colors={colors} onPress={() => startPicking()} />
          : undefined,
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      {sourceAlbums.length > 0 && (
        <SortBar
          sortKey={sortKey}
          count={filteredAlbums.length}
          noun={filteredAlbums.length === 1 ? 'album' : 'albums'}
          filters={filters}
          isDark={isDark}
          onPress={() => setSheetOpen(true)}
          onSearchPress={() => {
            const next = !searchOpen;
            setSearchOpen(next);
            if (!next) setQuery('');
            else setTimeout(() => searchInputRef.current?.focus(), 50);
          }}
          searchActive={searchOpen}
          filterActive={filterActive}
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
            placeholder="Search albums…"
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
        keyExtractor={(item) => item.key}
        contentContainerStyle={s.gridWrap}
        getItemLayout={(_, index) => layout[index]}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={5}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps={listTaps(query)}
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          query.trim() || sourceAlbums.length > 0 ? (
            <Text style={[s.emptyText, { color: colors.subtext }]}>
              {`No ${filterLabel ? `${filterLabel} ` : ''}albums${query.trim() ? ` matching "${query}"` : ''}`}
            </Text>
          ) : viewingOther ? (
            <EmptyCard art="album" title="No albums yet" sub="Every album they log shows up here." colors={colors} style={s.emptyCard} />
          ) : isRemoteLoaded ? (
            <EmptyCard
              art="album"
              style={s.emptyCard}
              title="Your collection starts here"
              sub="Every album you log is kept on this page."
              action="Log your first album"
              onAction={() => router.push('/first-albums?source=home_card')}
              colors={colors}
            />
          ) : null
        }
      />

      {picked && (
        <SelectBar
          count={picked.size}
          noun="album"
          only={picked.size === 1 ? sourceAlbums.find(a => picked.has(a.id))?.title : undefined}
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
        filters={filters}
      />

      {selectedAlbum && (
        <AlbumReviewModal
          album={selectedAlbum}
          reviewUserId={viewingOther || user!.id}
          username={profileUsername}
          displayName={profileDisplayName}
          avatarUrl={profileAvatarUrl}
          onClose={() => setSelectedAlbum(null)}
          onAlbumPress={() => {
            const a = selectedAlbum;
            setSelectedAlbum(null);
            handleAlbumNavigate(a!);
          }}
          onUsernamePress={viewingOther
            ? (username) => { setSelectedAlbum(null); navigateToProfile(username, router); }
            : undefined}
          isDark={isDark}
          colors={colors}
          isOwner={!viewingOther}
          onEdit={!viewingOther ? () => {
            const a = selectedAlbum;
            setSelectedAlbum(null);
            navigateToAlbum(router, a, { edit: true });
          } : undefined}
          onReport={viewingOther ? () => reportContent({
            contentType: 'review',
            contentId: `${viewingOther}_${selectedAlbum.id}`,
            reportedUser: viewingOther,
            label: 'review',
          }) : undefined}
          onDelete={() => {
            const id = selectedAlbum.id;
            setSelectedAlbum(null);
            Alert.alert(
              'Remove from Listend',
              'This will permanently delete this album and its review.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Remove', style: 'destructive', onPress: () => removeLoggedAlbum(id) },
              ],
            );
          }}
          onUndoReListen={selectedAlbum.isRelistened ? () => {
            const id = selectedAlbum.id;
            setSelectedAlbum(null);
            undoLastReListenEntry(id);
          } : undefined}
        />
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root:    { flex: 1 },
  emptyCard: { marginHorizontal: 0, marginTop: 6 },
  gridWrap:{ paddingHorizontal: PADDING, paddingTop: LIST_TOP, paddingBottom: 48 },
  row:     { flexDirection: 'row', gap: GAP, marginBottom: GAP },
  head:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, flexShrink: 1 },
  headCount: { fontSize: 14, fontWeight: '600' },
  heroMeta:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  card:    { gap: 0 },
  fallback:     { borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.5)', fontWeight: '700' },
  cardTitle:    { marginTop: 6, fontSize: 13, fontWeight: '700', lineHeight: 16 },
  cardArtist:   { fontSize: 12, lineHeight: 15, marginTop: 1 },
  emptyText:    { textAlign: 'center', marginTop: 80, fontSize: 15 },

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },
});
