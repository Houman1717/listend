import { StyleSheet, View, Text, ScrollView, Pressable, Modal, FlatList, TextInput, ActivityIndicator, Platform, KeyboardAvoidingView, Keyboard, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { useState, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { effectiveRating } from '@/lib/effectiveRating';
import { useRouter, Stack, useLocalSearchParams } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { EmptyCard } from '@/components/EmptyCard';
import { accentHero, textOn } from '@/lib/coverColor';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { ProBadge } from '@/components/ProBadge';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { fetchMembers, rankMembers, memberQuery, type MemberRow } from '@/lib/memberSearch';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { FLIP_POOL } from '@/constants/FlipPool';
import { useFlip, poolLoggedIds, fetchFlipHistory, type FlippedRecord } from '@/context/FlipContext';
import { useLoggedPage } from '@/hooks/useLoggedPage';
import { FlipStatsCard } from '@/components/FlipStatsCard';
import { libraryMatcher } from '@/lib/albumMatch';
import { LinearGradient } from 'expo-linear-gradient';
import { MAIN_GENRES } from '@/lib/genres';
import { loadChartLists } from '@/lib/chartLists';
import { AlbumListSheet } from '@/components/stats/AlbumListSheet';
import { ArtistDepthCard } from '@/components/stats/ArtistDepthCard';
import { StatsNote } from '@/components/stats/StatsKit';
import { MilestonesCard, OverviewNumbers, ReviewLinks } from '@/components/stats/OverviewStats';
import { DecadesCard, GenreTiles, TopArtists } from '@/components/stats/TasteStats';
import { AverageCard, MIN_COMMUNITY, RatingsCard, VersusEveryone, type AlbumGap, type ArtistGap } from '@/components/stats/RatingsStats';
import { SongStats } from '@/components/stats/SongStats';
import { PlaylistStats, RelistenStats, ReviewStats, StreakCalendar, type Evolution } from '@/components/stats/HabitsStats';
import { ReviewHero } from '@/components/ReviewHero';
import { StatTile } from '@/components/StatTile';
import { CompareHero, HeadToHead, InCommon, RatingCompare, GenreCompare, Top5Overlap } from '@/components/stats/CompareStats';
import { UnlockCard } from '@/components/ProLockedSection';
import { openSongPage } from '@/lib/openSong';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// Album titles per `.in('title', …)` request for community averages — keeps URLs short.
const COMMUNITY_TITLE_CHUNK = 80;

// Previews on the stats cards; "See all" opens the full ranking.
const STATS_GRID_ARTISTS = 9;

// Artists vs Community: an album counts once it has this many community
// ratings (same floor as the artist-detail Artist Rating), an artist needs this
// many such albums, and shows once your average differs by at least MIN_DIFF.
const ARTIST_COMP_MIN_ALBUM_RATINGS = 5;
const ARTIST_COMP_MIN_ALBUMS        = 2;
const ARTIST_COMP_MIN_DIFF          = 0.5;
// Albums the duration endpoint can answer for: Apple Music (numeric) or the
// manual catalog (lst-). Legacy Spotify ids never resolve — don't wait on them.
const hasLookupableId = (id: string) => /^\d+$/.test(id) || id.startsWith('lst-');
const HOURS_WAIT_MS = 5000;

/** An album on one of Listend's own lists. */
type ListAlbum = { title: string; artist: string; artworkUrl?: string };
type ComparePerson = { id: string; displayName: string; username: string; avatarUrl: string | null; isPro: boolean };



const BORDER   = '#2a1e14';
const TEXT     = '#f5e6c8';
const SUBTEXT  = '#A08060';
const ACCENT   = '#D4A017';


type ModalColors = {
  background: string; surface: string; text: string;
  subtext: string; tint: string; border: string;
  isDark?: boolean;
};

const rm = StyleSheet.create({
  overlay:  { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:    { borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '85%' },
  handle:   { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  header:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14 },
  title:    { fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.7 },
  subtitle: { fontSize: 13.5, fontWeight: '500', paddingHorizontal: 16, marginBottom: 8 },
});

// ─── Ranked List Modal ("See all" for artists / genres) ──────────────────────

type RankedItem = { key: string; label: string; value?: string; sub?: string; imageUrl?: string; onPress: () => void };

// Lowercased, accents stripped, so "beyonce" finds Beyoncé.
function foldForSearch(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function RankedListModal({ title, items, showImages, unranked, searchPlaceholder, onClose, themeColors }: {
  title: string | null;
  items: RankedItem[];
  showImages: boolean;
  /** A plain list, not a ranking — no position numbers. */
  unranked?: boolean;
  /** Shows a search field that filters the list by label. */
  searchPlaceholder?: string;
  onClose: () => void;
  themeColors?: ModalColors;
}) {
  const insets = useSafeAreaInsets();
  const androidKeyboard = useAndroidKeyboardHeight();
  const bg     = themeColors?.background ?? '#161616';
  const txt    = themeColors?.text       ?? TEXT;
  const sub    = themeColors?.subtext    ?? SUBTEXT;
  const border = themeColors?.border     ?? BORDER;
  const surface = themeColors?.surface   ?? border;

  const [query, setQuery] = useState('');
  // A new list (or reopening the sheet) starts unfiltered.
  useEffect(() => { setQuery(''); }, [title]);

  // Rows keep their rank in the full list, so a match still says where that
  // artist stands overall.
  const ranked = useMemo(() => items.map((item, i) => ({ item, rank: i + 1 })), [items]);
  const needle = foldForSearch(query.trim());
  const visible = needle ? ranked.filter(r => foldForSearch(r.item.label).includes(needle)) : ranked;

  // Android never resizes the window for the keyboard (edge-to-edge), so lift
  // the sheet by the keyboard plus the nav bar it's measured from.
  const bottomPad = androidKeyboard > 0
    ? androidKeyboard + insets.bottom + 8
    : Math.max(insets.bottom + 16, 32);

  return (
    <Modal visible={title !== null} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={rm.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        {/* A fixed height when searchable, so the sheet doesn't jump as matches narrow. */}
        <View {...closeKeyboardOnTap} style={[rm.sheet, searchPlaceholder ? { height: '85%' } : null, { backgroundColor: bg, paddingBottom: bottomPad }]}>
          <View style={[rm.handle, { backgroundColor: border }]} />
          <View style={rm.header}>
            <Text style={[rm.title, { color: txt, flex: 1, marginRight: 12 }]}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}>
              <FontAwesome name="times" size={16} color={sub} />
            </Pressable>
          </View>
          {searchPlaceholder ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 8, backgroundColor: surface, borderRadius: 18, paddingHorizontal: 12 }}>
              <FontAwesome name="search" size={14} color={sub} />
              <TextInput
                style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 10, color: txt, fontSize: 15 }}
                placeholder={searchPlaceholder}
                placeholderTextColor={sub}
                value={query}
                onChangeText={setQuery}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
              />
              {query.length > 0 && (
                <Pressable onPress={() => setQuery('')} hitSlop={10} style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
                  <FontAwesome name="times-circle" size={16} color={sub} />
                </Pressable>
              )}
            </View>
          ) : null}
          <FlatList
            data={visible}
            keyExtractor={r => r.item.key}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps={listTaps(query)}
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8 }}
            ListEmptyComponent={needle ? (
              <Text style={{ color: sub, fontSize: 14, textAlign: 'center', paddingVertical: 24 }}>No artists match “{query.trim()}”</Text>
            ) : null}
            renderItem={({ item: { item, rank } }) => (
              <Pressable onPress={() => { Keyboard.dismiss(); item.onPress(); }} style={({ pressed }) => [rk.row, { opacity: pressed ? 0.6 : 1 }]}>
                {!unranked && <Text style={[rk.rank, { color: sub }]}>{rank}</Text>}
                {showImages && (item.imageUrl ? (
                  <ExpoImage source={{ uri: item.imageUrl }} style={rk.avatar} contentFit="cover" cachePolicy="disk" />
                ) : (
                  <View style={[rk.avatar, { backgroundColor: INITIAL_COLORS[item.label.charCodeAt(0) % INITIAL_COLORS.length], alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={{ color: '#fff', fontSize: 16, fontWeight: '800' }}>{item.label.trim().charAt(0).toUpperCase()}</Text>
                  </View>
                ))}
                {item.sub ? (
                  <View style={{ flex: 1 }}>
                    <Text style={[rk.label, { color: txt }]} numberOfLines={1}>{item.label}</Text>
                    <Text style={[rk.value, { color: sub, marginTop: 2 }]} numberOfLines={1}>{item.sub}</Text>
                  </View>
                ) : (
                  <Text style={[rk.label, { color: txt }]} numberOfLines={1}>{item.label}</Text>
                )}
                {item.value ? <Text style={[rk.value, { color: sub }]}>{item.value}</Text> : null}
                <FontAwesome name="chevron-right" size={11} color={sub} />
              </Pressable>
            )}
          />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const rk = StyleSheet.create({
  row:    { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rank:   { width: 24, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  label:  { flex: 1, fontSize: 15, fontWeight: '600' },
  value:  { fontSize: 13, fontWeight: '500' },
});

// ─── Artist List Modal ────────────────────────────────────────────────────────

function ArtistListModal({
  visible,
  albums,
  onClose,
  onArtistPress,
  themeColors,
}: {
  visible: boolean;
  albums: LoggedAlbum[];
  onClose: () => void;
  onArtistPress: (artist: string, artistAlbums: LoggedAlbum[]) => void;
  themeColors?: ModalColors;
}) {
  const insets = useSafeAreaInsets();
  const bg     = themeColors?.background ?? '#161616';
  const txt    = themeColors?.text       ?? TEXT;
  const sub    = themeColors?.subtext    ?? SUBTEXT;
  const border = themeColors?.border     ?? BORDER;

  const artists = useMemo(() => {
    const map = new Map<string, LoggedAlbum[]>();
    for (const a of albums) {
      const name = a.artist || 'Unknown';
      if (!map.has(name)) map.set(name, []);
      map.get(name)!.push(a);
    }
    return Array.from(map.entries())
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  }, [albums]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={rm.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[rm.sheet, { backgroundColor: bg, paddingBottom: Math.max(insets.bottom + 16, 32) }]}>
          <View style={[rm.handle, { backgroundColor: border }]} />
          <View style={rm.header}>
            <Text style={[rm.title, { color: txt, flex: 1 }]}>Unique Artists</Text>
            <Pressable onPress={onClose} hitSlop={12}>
              <FontAwesome name="times" size={16} color={sub} />
            </Pressable>
          </View>
          <Text style={[rm.subtitle, { color: sub }]}>{artists.length} artist{artists.length !== 1 ? 's' : ''}</Text>
          <FlatList
            data={artists}
            keyExtractor={([name]) => name}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 }}
            renderItem={({ item: [name, artistAlbums] }) => (
              <Pressable
                onPress={() => { onClose(); setTimeout(() => onArtistPress(name, artistAlbums), 300); }}
                style={({ pressed }) => [{
                  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
                  paddingVertical: 13,
                  opacity: pressed ? 0.6 : 1,
                }]}>
                <Text style={{ color: txt, fontSize: 15, fontWeight: '600', flex: 1 }} numberOfLines={1}>{name}</Text>
                <Text style={{ color: sub, fontSize: 13 }}>{artistAlbums.length} album{artistAlbums.length !== 1 ? 's' : ''}</Text>
                <FontAwesome name="chevron-right" size={11} color={sub} style={{ marginLeft: 10 }} />
              </Pressable>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

const INITIAL_COLORS = ['#7a5018', '#5c3a10', '#6B4422', '#4a3218', '#8B6914', '#3d2a0e'];

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MyStatsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proLoaded, proTheme: ownProTheme, showPaywall } = usePro();
  const params = useLocalSearchParams<{ userId?: string; proTheme?: string; displayName?: string; viewedIsPro?: string; focus?: string }>();
  // From a flips page: open on the Flip a Record card.
  const toFlips = params.focus === 'flips';
  const viewedUserId  = params.userId ?? null;
  const viewedIsPro   = params.viewedIsPro === '1';

  // Resolve colors: other-user uses their proTheme param; own view uses own Pro context
  const activeThemeKey = viewedUserId ? (params.proTheme ?? 'default') : (isPro ? ownProTheme : 'default');
  const colors = (activeThemeKey && activeThemeKey !== 'default')
    ? themeToColors(getProTheme(activeThemeKey))
    : Colors[colorScheme ?? 'dark'];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { loggedAlbums: ownAlbums, isLoaded: ownLoaded, isRemoteLoaded, topAlbums: myTop5Albums, topArtists: myTop5Artists, updateDurations } = useAlbums();
  const { history: ownFlipHistory } = useFlip();
  const logged = useLoggedPage(viewedUserId ?? undefined, colors);

  // Another user's flips — followers can read them (RLS); anyone else gets
  // an empty list and the Flip card stays hidden.
  const [otherFlipHistory, setOtherFlipHistory] = useState<FlippedRecord[]>([]);
  useEffect(() => {
    if (!viewedUserId) return;
    setOtherFlipHistory([]);
    let cancelled = false;
    fetchFlipHistory(viewedUserId).then(h => { if (!cancelled) setOtherFlipHistory(h); });
    return () => { cancelled = true; };
  }, [viewedUserId]);
  const flipHistory = viewedUserId ? otherFlipHistory : ownFlipHistory;

  // Other-user album fetch
  const [otherAlbums,  setOtherAlbums]  = useState<LoggedAlbum[]>([]);
  const [otherLoaded,  setOtherLoaded]  = useState(false);

  useEffect(() => {
    if (!viewedUserId) return;
    setOtherLoaded(false);
    fetchAllRows<any>(
      (from, to) => supabase
        .from('user_albums')
        .select('spotify_id, title, artist, artwork_url, rating, year, listened_at, duration_ms, genre_tags, re_listen_count, is_relistened, review')
        .eq('user_id', viewedUserId)
        .not('listened_at', 'is', null)
        .order('listened_at', { ascending: false })
        .order('spotify_id')
        .range(from, to),
      20,
    )
      .then((data) => {
        const albums: LoggedAlbum[] = (data ?? []).map((row, i) => ({
          id:            row.spotify_id,
          title:         row.title        ?? '',
          artist:        row.artist       ?? '',
          year:          row.year         ?? 0,
          rating:        row.rating       ?? 0,
          dateLogged:    row.listened_at  ?? new Date().toISOString(),
          artworkUrl:    row.artwork_url  ?? undefined,
          coverColor:    '#2E2018',
          durationMs:    row.duration_ms  ?? undefined,
          reListenCount: row.re_listen_count ?? 0,
          isRelistened:  row.is_relistened   ?? false,
          genreTags:     row.genre_tags   ?? [],
          review:        row.review       ?? undefined,
        }));
        setOtherAlbums(albums);
        setOtherLoaded(true);
      });
  }, [viewedUserId]);

  const loggedAlbumsRaw = viewedUserId ? otherAlbums  : ownAlbums;
  const isLoaded        = viewedUserId ? otherLoaded  : ownLoaded;

  // duration_ms is only saved when the owner opens an album's page or sorts a
  // library by duration, so most logged albums have none and Listening Hours
  // read far too low (one 1163-album library had 878 blanks). Fill the gaps
  // once per library: our own answers are written back via updateDurations so
  // the lookup isn't repeated; another user's stay in memory (RLS).
  // The server backfills these too, so normally only a handful are left;
  // hours show "…" while they're fetched rather than a too-low number that
  // jumps, capped at HOURS_WAIT_MS so a slow lookup can't hide the stat.
  const durationsHydratedFor = useRef<string | null>(null);
  const [hoursPending, setHoursPending] = useState(false);
  useEffect(() => {
    if (!isLoaded) return;
    const key = viewedUserId ?? 'me';
    if (durationsHydratedFor.current === key) return;
    durationsHydratedFor.current = key;
    const missing = loggedAlbumsRaw.filter(a => !a.durationMs && hasLookupableId(a.id)).map(a => a.id);
    if (missing.length === 0) return;
    let cancelled = false;
    setHoursPending(true);
    const giveUp = setTimeout(() => setHoursPending(false), HOURS_WAIT_MS);
    fetchAlbumDurations(missing, () => cancelled).then(found => {
      if (cancelled) return;
      if (Object.keys(found).length > 0) {
        if (viewedUserId) {
          setOtherAlbums(prev => prev.map(a => (found[a.id] && !a.durationMs ? { ...a, durationMs: found[a.id] } : a)));
        } else {
          updateDurations(found);
        }
      }
      clearTimeout(giveUp);
      setHoursPending(false);
    });
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
      setHoursPending(false);
      if (durationsHydratedFor.current === key) durationsHydratedFor.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, viewedUserId]);

  const [listModal,      setListModal]        = useState<{ title: string; albums: LoggedAlbum[]; onTitlePress?: () => void } | null>(null);
  const [rankedModal,    setRankedModal]      = useState<'artists' | 'genres' | 'flipArtists' | null>(null);
  const [flipArtists,    setFlipArtists]      = useState<LoggedAlbum[]>([]);
  const [artistView,     setArtistView]       = useState<'listend' | 'rated'>('listend');
  const [genreView,      setGenreView]        = useState<'listend' | 'rated'>('listend');

  // ── Compare tab ───────────────────────────────────────────────────────────
  const [pickedTab,        setMainTab]          = useState<StatsTab>(toFlips ? 'habits' : 'overview');
  // Compare is only on your own stats.
  const mainTab: StatsTab = viewedUserId && pickedTab === 'compare' ? 'overview' : pickedTab;
  // Groups stay mounted once opened, so going back to one is instant and
  // nothing in it is fetched twice.
  const [openedTabs,       setOpenedTabs]       = useState<StatsTab[]>([toFlips ? 'habits' : 'overview']);
  // Cards above it are still filling in, so it's followed until the first touch.
  const followFlips = useRef(toFlips);
  const statsScrollRef = useRef<ScrollView>(null);
  function openTab(t: StatsTab) {
    followFlips.current = false;
    setMainTab(t);
    setOpenedTabs(prev => (prev.includes(t) ? prev : [...prev, t]));
    statsScrollRef.current?.scrollTo({ y: 0, animated: false });
  }
  const [compareQuery,     setCompareQuery]     = useState('');
  const [compareSearching, setCompareSearching] = useState(false);
  const [compareError,     setCompareError]     = useState<string | null>(null);
  const [compareFriend,    setCompareFriend]    = useState<ComparePerson | null>(null);
  const [compareResults,   setCompareResults]   = useState<ComparePerson[]>([]);
  const compareReqId      = useRef(0);
  const compareDebounce   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const compareExcludeIds = useRef<Set<string>>(new Set());
  const selectedFriendId  = useRef<string | null>(null);
  const [friendAlbums,  setFriendAlbums]  = useState<LoggedAlbum[]>([]);
  const [friendLoading, setFriendLoading] = useState(false);
  const [friendHoursPending, setFriendHoursPending] = useState(false);
  const [sharedModal,        setSharedModal]        = useState<'albums' | 'artists' | null>(null);
  const [followingList,      setFollowingList]      = useState<ComparePerson[]>([]);
  const [friendTop5Albums,   setFriendTop5Albums]   = useState<{ id: string; title: string; artworkUrl?: string }[]>([]);
  const [friendTop5Artists,  setFriendTop5Artists]  = useState<{ id: string; name: string; artworkUrl?: string }[]>([]);
  const [friendLikedArtists, setFriendLikedArtists] = useState<{ artistId: string; name: string }[]>([]);
  const [myLikedArtists,     setMyLikedArtists]     = useState<{ artistId: string; name: string }[]>([]);
  const [friendReviewCount,  setFriendReviewCount]  = useState(0);
  const [artistImages,   setArtistImages]     = useState<Record<string, string>>({});
  const [allReLists,     setAllReLists]       = useState<Map<string, { rating: number; listenedAt: string; review?: string }[]>>(new Map());

  // A re-listen replaces the user's score; user_albums.rating stays frozen at
  // the first listen (the rating-evolution charts need that original). Attach
  // the latest re-listen rating as `lastRating` so every average and breakdown
  // below counts the album under the score the user actually holds today.
  // Own albums already carry lastRating from AlbumsContext; another user's
  // rows are hydrated here from the re_listens fetch.
  const loggedAlbums = useMemo(() => loggedAlbumsRaw.map(a => {
    const lists = allReLists.get(a.id);
    if (!lists || lists.length === 0) return a;
    const reversed = [...lists].reverse();
    const latestRated = reversed.find(r => r.rating > 0);
    // Same for the review text: the Writing card counts the review the user
    // actually shows today, which the Reviews screen reads as
    // `lastReview ?? review`. Only overwrite when a re-listen really wrote
    // one — own albums already arrive with lastReview from AlbumsContext.
    const latestWritten = reversed.find(r => (r.review ?? '').trim().length > 0);
    if (!latestRated && !latestWritten) return a;
    return {
      ...a,
      ...(latestRated   ? { lastRating: latestRated.rating }   : null),
      ...(latestWritten ? { lastReview: latestWritten.review } : null),
    };
  }), [loggedAlbumsRaw, allReLists]);
  const [communityAvgs,  setCommunityAvgs]    = useState<Record<string, { avg: number; count: number }>>({});
  // Until the first answer, the "vs community" cards say so rather than
  // showing their "not enough listeners yet" message, which read as broken.
  const [communityLoaded, setCommunityLoaded] = useState(false);
  // Free view: the cover-backed unlock card sits a screen down, so a slim
  // pinned button covers the way there and fades out once the card shows.
  const [teaseCardY, setTeaseCardY] = useState<number | null>(null);
  const [pinnedUnlockShown, setPinnedUnlockShown] = useState(true);
  const teaseViewportH = useRef(0);
  const teaseScrollY = useRef(0);
  const pinnedUnlockOpacity = useRef(new Animated.Value(1)).current;
  const updatePinnedUnlock = (cardY: number | null = teaseCardY) => {
    if (cardY == null || teaseViewportH.current === 0) return;
    const show = teaseScrollY.current + teaseViewportH.current < cardY + 120;
    if (show === pinnedUnlockShown) return;
    setPinnedUnlockShown(show);
    Animated.timing(pinnedUnlockOpacity, { toValue: show ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  };
  const [playlistAlbums, setPlaylistAlbums]   = useState<Record<string, ListAlbum[]>>({});
  const [genreAlbums,    setGenreAlbums]      = useState<Record<string, ListAlbum[]>>({});
  const [decadeAlbums,   setDecadeAlbums]     = useState<Record<string, ListAlbum[]>>({});
  const [artistModalOpen,  setArtistModalOpen]  = useState(false);


  // ── Hero stats ────────────────────────────────────────────────────────────
  const ratedAlbums    = loggedAlbums.filter(a => effectiveRating(a) > 0);
  const avgRating      = ratedAlbums.length > 0
    ? (ratedAlbums.reduce((sum, a) => sum + effectiveRating(a), 0) / ratedAlbums.length).toFixed(1)
    : '—';
  const uniqueArtists  = new Set(loggedAlbums.map(a => a.artist)).size;
  const totalMs        = loggedAlbums.reduce((sum, a) => sum + (a.durationMs ?? 0), 0);
  const totalHours     = hoursPending ? '…' : totalMs > 0 ? Math.round(totalMs / 3_600_000) : '—';

  // When the library starts, for the hero's "Since Jun 2022".
  const firstLogged = (() => {
    const first = loggedAlbums.reduce<string | null>(
      (min, a) => (a.dateLogged && (!min || a.dateLogged < min) ? a.dateLogged : min), null);
    return first ? new Date(first).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : null;
  })();

  // ── Most listend artists ──────────────────────────────────────────────────
  const artistCounts = new Map<string, number>();
  for (const album of loggedAlbums) {
    if (!album.artist) continue;
    artistCounts.set(album.artist, (artistCounts.get(album.artist) ?? 0) + 1);
  }
  const allArtistsByCount = [...artistCounts.entries()].sort((a, b) => b[1] - a[1]);
  const topArtists     = allArtistsByCount.slice(0, STATS_GRID_ARTISTS);

  // ── Highest rated artists ─────────────────────────────────────────────────
  const artistRatings = new Map<string, number[]>();
  for (const album of loggedAlbums) {
    if (!album.artist || effectiveRating(album) <= 0) continue;
    if (!artistRatings.has(album.artist)) artistRatings.set(album.artist, []);
    artistRatings.get(album.artist)!.push(effectiveRating(album));
  }
  const allRatedArtists = [...artistRatings.entries()]
    .filter(([, ratings]) => ratings.length >= 2)
    .map(([artist, ratings]) => [artist, ratings.reduce((s, r) => s + r, 0) / ratings.length] as [string, number])
    .sort((a, b) => b[1] - a[1]);
  const topRatedArtists = allRatedArtists.slice(0, STATS_GRID_ARTISTS);

  // ── Favourite genres ──────────────────────────────────────────────────────
  const genreCounts = new Map<string, number>();
  for (const album of loggedAlbums) {
    const genre = (album.genreTags ?? []).find(t => MAIN_GENRES.has(t));
    if (genre) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
  }
  const allGenres     = [...genreCounts.entries()].sort((a, b) => b[1] - a[1]);

  // ── Highest rated genres ──────────────────────────────────────────────────
  const genreRatings = new Map<string, number[]>();
  for (const album of loggedAlbums) {
    if (effectiveRating(album) <= 0) continue;
    const genre = (album.genreTags ?? []).find(t => MAIN_GENRES.has(t));
    if (genre) {
      if (!genreRatings.has(genre)) genreRatings.set(genre, []);
      genreRatings.get(genre)!.push(effectiveRating(album));
    }
  }
  const allRatedGenres = [...genreRatings.entries()]
    .map(([genre, ratings]) => [genre, ratings.reduce((s, r) => s + r, 0) / ratings.length] as [string, number])
    .sort((a, b) => b[1] - a[1]);

  // Fetch artist images using the same /search?type=artist call that artist-detail uses
  useEffect(() => {
    if (!isLoaded || loggedAlbums.length === 0) return;
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    const allNames = [...new Set([
      ...topArtists.map(([a]) => a),
      ...topRatedArtists.map(([a]) => a),
    ])] as string[];
    if (allNames.length === 0) return;
    Promise.allSettled(
      allNames.map(name =>
        fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`)
          .then(r => r.ok ? r.json() : [])
          .then((results: { artworkUrl: string }[]) => ({ name, url: results[0]?.artworkUrl ?? '' }))
          .catch(() => ({ name, url: '' }))
      )
    ).then(results => {
      const images: Record<string, string> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.url) images[r.value.name] = r.value.url;
      }
      if (Object.keys(images).length > 0) setArtistImages(prev => ({ ...prev, ...images }));
    });
  }, [loggedAlbums]);

  // Fetch all re-listen rows for grower/fader computation (scoped to viewed user)
  useEffect(() => {
    if (!isLoaded) return;
    const run = async (uid: string) => {
      const data = await fetchAllRows<any>(
        (from, to) => supabase
          .from('re_listens')
          .select('spotify_id, rating, listened_at, review')
          .eq('user_id', uid)
          .order('listened_at', { ascending: true })
          .order('spotify_id')
          .range(from, to),
        20,
      );
      if (data === null) return;
      const map = new Map<string, { rating: number; listenedAt: string; review?: string }[]>();
      for (const r of data ?? []) {
        if (!map.has(r.spotify_id)) map.set(r.spotify_id, []);
        map.get(r.spotify_id)!.push({ rating: r.rating ?? 0, listenedAt: r.listened_at ?? '', review: r.review ?? undefined });
      }
      setAllReLists(map);
    };
    if (viewedUserId) {
      run(viewedUserId);
    } else {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user?.id) run(session.user.id);
      });
    }
  }, [isLoaded, viewedUserId]);

  // Fetch community averages for all rated albums (excluding viewed user's own rating)
  useEffect(() => {
    if (!isLoaded) return;
    const ratedAlbums = loggedAlbums.filter(a => effectiveRating(a) > 0);
    if (ratedAlbums.length === 0) { setCommunityLoaded(true); return; }
    // Match by title+year (not spotify_id) — different users may have
    // different AM IDs for the same album. Keyed title_lower::year.
    const fetchCommunity = async (excludeUid: string): Promise<Map<string, { avg: number; count: number }> | null> => {
      // Fast path: the database averages in one request (~0.3s, one row per
      // album). supabase/add-community-album-avgs.sql; until it's applied,
      // or if it fails, fall through to the old download below.
      const { data: rows, error } = await supabase.rpc('community_album_avgs', { p_user: excludeUid });
      if (!error && Array.isArray(rows)) {
        return new Map((rows as { title_key: string; year: number; avg_rating: number | string; rating_count: number }[])
          .map(r => [`${r.title_key}::${r.year}`, { avg: Number(r.avg_rating), count: r.rating_count }]));
      }

      // Slow path: download every rating of every album sharing one of these
      // titles (30k rows for a 370-album library) and average here. Chunked
      // and paged — an unfiltered select stops at PostgREST's 1000 rows.
      const titles = [...new Set(ratedAlbums.map(a => a.title).filter(Boolean))];
      const chunks: string[][] = [];
      for (let i = 0; i < titles.length; i += COMMUNITY_TITLE_CHUNK) chunks.push(titles.slice(i, i + COMMUNITY_TITLE_CHUNK));
      const pages = await Promise.all(chunks.map(chunk => fetchAllRows<{ title: string | null; year: number | null; rating: number }>(
        (from, to) => supabase
          .from('user_albums')
          .select('title, year, rating')
          .in('title', chunk)
          .gt('rating', 0)
          .neq('user_id', excludeUid)
          .order('id').range(from, to),
        20,
      )));
      // A failed chunk would undercount — keep whatever we showed before.
      if (pages.some(p => p === null)) return null;
      const sums = new Map<string, { sum: number; count: number }>();
      for (const row of pages.flatMap(p => p ?? [])) {
        const key = `${(row.title ?? '').toLowerCase()}::${row.year ?? 0}`;
        const e = sums.get(key) ?? { sum: 0, count: 0 };
        e.sum += row.rating; e.count += 1;
        sums.set(key, e);
      }
      return new Map([...sums].map(([k, e]) => [k, { avg: e.sum / e.count, count: e.count }]));
    };
    const run = async (excludeUid: string) => {
      const community = await fetchCommunity(excludeUid);
      if (community) {
        const avgs: Record<string, { avg: number; count: number }> = {};
        for (const album of ratedAlbums) {
          const c = community.get(`${album.title.toLowerCase()}::${album.year ?? 0}`);
          if (c && c.count > 0) avgs[album.id] = c;
        }
        setCommunityAvgs(avgs);
      }
      setCommunityLoaded(true);
    };
    if (viewedUserId) {
      run(viewedUserId);
    } else {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (session?.user?.id) run(session.user.id);
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, viewedUserId]);


  // Fetch featured playlist album lists (in parallel, once)
  useEffect(() => {
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    const featuredIds = FEATURED_PLAYLISTS.filter(p => p.id !== 'flip-a-record').map(p => p.id);
    Promise.allSettled(
      featuredIds.map(id =>
        fetch(`${API_URL}/api/featured-playlists/${id}`)
          .then(r => r.ok ? r.json() : [])
          .then((data: ListAlbum[]) => ({ id, albums: data }))
          .catch(() => ({ id, albums: [] }))
      )
    ).then(results => {
      const map: Record<string, ListAlbum[]> = {};
      for (const r of results) {
        if (r.status === 'fulfilled') map[r.value.id] = r.value.albums;
      }
      setPlaylistAlbums(map);
    });
  }, []);

  // Genre + decade lists (once) — the same lists the Discover screens show.
  useEffect(() => {
    loadChartLists('genre').then(setGenreAlbums).catch(() => {});
    loadChartLists('decade').then(setDecadeAlbums).catch(() => {});
  }, []);

  // ── Re-Listend evolution (growers / faders) ───────────────────────────────
  const reListenedAlbums = loggedAlbums.filter(a => a.isRelistened);
  const totalReListens   = reListenedAlbums.reduce((s, a) => s + (a.reListenCount ?? 0), 0);
  const evGrowers: Evolution[] = [];
  const evFaders:  Evolution[] = [];
  const evSame:    Evolution[] = [];
  for (const album of reListenedAlbums) {
    const lists = allReLists.get(album.id);
    if (!lists || lists.length === 0) continue;
    const latestRated = [...lists].reverse().find(r => r.rating > 0);
    const latestRating = latestRated?.rating ?? 0;
    const firstRating  = album.rating;
    if (firstRating <= 0 || latestRating <= 0) continue;
    const delta = latestRating - firstRating;
    if (delta >= 1)  evGrowers.push({ album, firstRating, latestRating, delta });
    if (delta <= -1) evFaders.push({ album, firstRating, latestRating, delta });
    if (Math.abs(delta) < 1) evSame.push({ album, firstRating, latestRating, delta });
  }
  evGrowers.sort((a, b) => b.delta - a.delta);
  evFaders.sort((a, b) => a.delta - b.delta);

  // ── Community comparison (rated higher / lower than average) ─────────────
  const compHigher: AlbumGap[] = [];
  const compLower:  AlbumGap[] = [];
  for (const album of loggedAlbums.filter(a => effectiveRating(a) > 0)) {
    const c = communityAvgs[album.id];
    if (!c || c.count < MIN_COMMUNITY) continue;
    const delta = effectiveRating(album) - c.avg;
    if (delta >= 1)  compHigher.push({ album, communityAvg: c.avg, delta });
    if (delta <= -1) compLower.push({  album, communityAvg: c.avg, delta: Math.abs(delta) });
  }
  compHigher.sort((a, b) => b.delta - a.delta);
  compLower.sort((a, b) => b.delta - a.delta);

  // ── Artist comparison (your avg for an artist vs the community's) ─────────
  // Apples to apples: only albums you rated that also have community ratings,
  // and the community side pools every rating on those same albums (as the
  // artist-detail Artist Rating does) rather than averaging album averages.
  const artistCompGroups = new Map<string, { mine: number[]; communitySum: number; communityCount: number; albums: LoggedAlbum[] }>();
  for (const album of loggedAlbums) {
    if (!album.artist || effectiveRating(album) <= 0) continue;
    const c = communityAvgs[album.id];
    if (!c || c.count < ARTIST_COMP_MIN_ALBUM_RATINGS) continue;
    const g = artistCompGroups.get(album.artist) ?? { mine: [], communitySum: 0, communityCount: 0, albums: [] };
    g.mine.push(effectiveRating(album));
    g.communitySum   += c.avg * c.count;
    g.communityCount += c.count;
    g.albums.push(album);
    artistCompGroups.set(album.artist, g);
  }
  const artistHigher: ArtistGap[] = [];
  const artistLower:  ArtistGap[] = [];
  for (const [artist, g] of artistCompGroups) {
    if (g.albums.length < ARTIST_COMP_MIN_ALBUMS) continue;
    const mine      = g.mine.reduce((sum, r) => sum + r, 0) / g.mine.length;
    const community = g.communitySum / g.communityCount;
    const delta     = mine - community;
    if (delta >= ARTIST_COMP_MIN_DIFF)  artistHigher.push({ artist, mine, community, delta, albums: g.albums });
    if (delta <= -ARTIST_COMP_MIN_DIFF) artistLower.push({ artist, mine, community, delta, albums: g.albums });
  }
  artistHigher.sort((a, b) => b.delta - a.delta);
  artistLower.sort((a, b) => a.delta - b.delta);

  // ── Full rankings for the "See all" sheet ────────────────────────────────
  const artistAlbumsFor = (artist: string, ratedOnly: boolean) =>
    loggedAlbums.filter(a => a.artist === artist && (!ratedOnly || effectiveRating(a) > 0));
  const openArtistAlbums = (artist: string, ratedOnly: boolean) => setListModal({
    title: artist,
    albums: artistAlbumsFor(artist, ratedOnly),
    onTitlePress: () => {
      setListModal(null);
      setTimeout(() => router.push({ pathname: '/artist-detail', params: { name: artist, artworkUrl: artistImages[artist] ?? '' } } as any), 300);
    },
  });
  const genreOf = (a: LoggedAlbum) => (a.genreTags ?? []).find(t => MAIN_GENRES.has(t));
  // Closing the ranked sheet before opening the album sheet — two RN Modals
  // can't be presented at once on iOS.
  const fromRanked = (open: () => void) => { setRankedModal(null); setTimeout(open, 300); };
  const rankedArtistItems: RankedItem[] = (artistView === 'listend' ? allArtistsByCount : allRatedArtists).map(([artist, v]) => ({
    key: artist,
    label: artist,
    value: artistView === 'listend' ? `${v} album${v !== 1 ? 's' : ''}` : `${v.toFixed(1)} avg`,
    imageUrl: artistImages[artist],
    onPress: () => fromRanked(() => openArtistAlbums(artist, artistView === 'rated')),
  }));
  const rankedGenreItems: RankedItem[] = (genreView === 'listend' ? allGenres : allRatedGenres).map(([genre, v]) => ({
    key: genre,
    label: genre,
    value: genreView === 'listend' ? `${v} album${v !== 1 ? 's' : ''}` : `${v.toFixed(1)} avg`,
    onPress: () => fromRanked(() => setListModal({
      title: genre,
      albums: loggedAlbums.filter(a => genreOf(a) === genre && (genreView === 'listend' || effectiveRating(a) > 0)),
    })),
  }));

  // Flip card → artists a flip introduced, with the album that did it. Tapping
  // one goes straight to the artist.
  const flipArtistItems: RankedItem[] = flipArtists.map(album => ({
    key: album.artist,
    label: album.artist,
    sub: `via ${album.title}`,
    imageUrl: artistImages[album.artist],
    onPress: () => fromRanked(() => router.push({ pathname: '/artist-detail', params: { name: album.artist, artworkUrl: artistImages[album.artist] ?? '' } } as any)),
  }));

  // Photos for the full artist list, fetched only once the sheet is opened.
  useEffect(() => {
    if (rankedModal !== 'artists' && rankedModal !== 'flipArtists') return;
    const names = (rankedModal === 'flipArtists'
      ? flipArtists.map(a => a.artist)
      : (artistView === 'listend' ? allArtistsByCount : allRatedArtists).map(([a]) => a)
    ).filter(n => !artistImages[n]);
    if (names.length === 0) return;
    let cancelled = false;
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    (async () => {
      // Small batches so a 100-artist library doesn't fire 100 searches at once.
      for (let i = 0; i < names.length && !cancelled; i += 6) {
        const batch = names.slice(i, i + 6);
        const results = await Promise.allSettled(batch.map(name =>
          fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`)
            .then(r => r.ok ? r.json() : [])
            .then((res: { artworkUrl: string }[]) => ({ name, url: res[0]?.artworkUrl ?? '' }))
        ));
        if (cancelled) return;
        const images: Record<string, string> = {};
        for (const r of results) if (r.status === 'fulfilled' && r.value.url) images[r.value.name] = r.value.url;
        if (Object.keys(images).length > 0) setArtistImages(prev => ({ ...prev, ...images }));
      }
    })();
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rankedModal, artistView]);

  // Photos for compared artists that aren't already in the top-artist grids.
  const artistCompNamesKey = [...artistHigher, ...artistLower].map(e => e.artist).sort().join('|');
  useEffect(() => {
    const names = artistCompNamesKey ? artistCompNamesKey.split('|').filter(n => !artistImages[n]) : [];
    if (names.length === 0) return;
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    Promise.allSettled(names.map(name =>
      fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`)
        .then(r => r.ok ? r.json() : [])
        .then((results: { artworkUrl: string }[]) => ({ name, url: results[0]?.artworkUrl ?? '' }))
        .catch(() => ({ name, url: '' }))
    )).then(results => {
      const images: Record<string, string> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value.url) images[r.value.name] = r.value.url;
      }
      if (Object.keys(images).length > 0) setArtistImages(prev => ({ ...prev, ...images }));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artistCompNamesKey]);

  // ── Playlist progress ─────────────────────────────────────────────────────
  const isLogged = libraryMatcher(loggedAlbums);

  const flipTotal = FLIP_POOL.length;
  // Same matcher as the Flip a Record screen — an exact title compare here
  // missed every album Apple Music returns with an edition suffix
  // ("Green (Remastered 2013)"), so this ring undercounted the flip screen.
  const flipDone  = poolLoggedIds(loggedAlbums).size;

  // What's been logged from a list, with four covers for its card, logged first.
  const progressOf = (albums: ListAlbum[]) => {
    const done = albums.filter(isLogged);
    const covers = [...done, ...albums.filter(a => !done.includes(a))].map(a => a.artworkUrl).filter((u): u is string => !!u).slice(0, 4);
    return { done: done.length, total: albums.length, covers };
  };
  const inFlipPool = libraryMatcher(FLIP_POOL);
  const playlistProgress = [
    ...FEATURED_PLAYLISTS.map(pl => ({
      ...pl,
      kind: 'featured' as const,
      ...(pl.id === 'flip-a-record'
        // The pool has no artwork of its own, so its card wears the library's.
        ? { done: flipDone, total: flipTotal, covers: loggedAlbums.filter(a => a.artworkUrl && inFlipPool(a)).map(a => a.artworkUrl!).slice(0, 4) }
        : progressOf(playlistAlbums[pl.id] ?? [])),
    })),
    ...GENRE_LABELS.map(label => ({ id: label, name: label, kind: 'genre' as const, ...progressOf(genreAlbums[label] ?? []) })),
    ...DECADE_LABELS.map(label => ({ id: label, name: label, kind: 'decade' as const, ...progressOf(decadeAlbums[label] ?? []) })),
  ];

  // ── Compare: load following list when tab opens ───────────────────────────
  useEffect(() => {
    if (mainTab !== 'compare' || viewedUserId || followingList.length > 0) return;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      const uid = session?.user?.id;
      if (!uid) return;
      // Self + blocked users (both directions) never appear in compare suggestions.
      Promise.all([
        supabase.from('blocked_users').select('blocked_id').eq('blocker_id', uid),
        supabase.from('blocked_users').select('blocker_id').eq('blocked_id', uid),
      ]).then(([byMe, byThem]) => {
        compareExcludeIds.current = new Set([
          uid,
          ...(byMe.data ?? []).map((r: any) => r.blocked_id),
          ...(byThem.data ?? []).map((r: any) => r.blocker_id),
        ]);
      }).catch(() => { compareExcludeIds.current = new Set([uid]); });
      const { data } = await supabase
        .from('follows')
        .select('following_id, profiles!follows_following_id_fkey(id, display_name, username, avatar_url, is_pro)')
        .eq('follower_id', uid)
        .limit(50);
      if (!data) return;
      setFollowingList(
        (data as any[])
          .map(r => r.profiles)
          .filter(Boolean)
          .map((p: any) => ({
            id: p.id,
            displayName: nameOrHandle(p.display_name, p.username, p.id, ''),
            username: p.username || '',
            avatarUrl: p.avatar_url ?? null,
            isPro: p.is_pro ?? false,
          }))
          // Accounts that never picked a name would be blank rows
          .filter((p: ComparePerson) => p.displayName || p.username)
      );
    });
  }, [mainTab]);

  // ── Compare: search-as-you-type ───────────────────────────────────────────
  // Same search and ordering as the Search tab's members (lib/memberSearch),
  // with people you follow winning ties. They also match instantly from the
  // already-loaded list; everyone else arrives from a debounced query. reqId
  // drops responses that land after a newer keystroke.
  const asMemberRow = (p: ComparePerson): MemberRow & { person: ComparePerson } => ({
    id: p.id, username: p.username || null, display_name: p.displayName || null,
    avatar_url: p.avatarUrl, is_pro: p.isPro, person: p,
  });

  function handleCompareQueryChange(text: string) {
    setCompareQuery(text);
    setCompareError(null);
    if (compareFriend) { setCompareFriend(null); selectedFriendId.current = null; }
    if (compareDebounce.current) clearTimeout(compareDebounce.current);
    const reqId = ++compareReqId.current;

    const q = memberQuery(text);
    if (!q) { setCompareResults([]); setCompareSearching(false); return; }

    const followingIds = new Set(followingList.map(p => p.id));
    const localRows = followingList
      .filter(p => p.username.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q))
      .map(asMemberRow);
    setCompareResults(rankMembers(localRows, q, followingIds).map(r => r.person));

    setCompareSearching(true);
    compareDebounce.current = setTimeout(async () => {
      let rows: MemberRow[] = [];
      try { rows = await fetchMembers(text); } catch { /* keep the local matches */ }
      if (reqId !== compareReqId.current) return;
      const byId = new Map(localRows.map(r => [r.id, r]));
      for (const r of rows) {
        if (byId.has(r.id) || compareExcludeIds.current.has(r.id)) continue;
        byId.set(r.id, asMemberRow({
          id: r.id,
          displayName: nameOrHandle(r.display_name, r.username, r.id, ''),
          username: r.username || '',
          avatarUrl: r.avatar_url ?? null,
          isPro: r.is_pro ?? false,
        }));
      }
      const merged = rankMembers([...byId.values()], q, followingIds).map(r => r.person);
      setCompareResults(merged);
      setCompareSearching(false);
      if (merged.length === 0) setCompareError('No users match that name.');
    }, 250);
  }

  function clearCompareSearch() {
    if (compareDebounce.current) clearTimeout(compareDebounce.current);
    compareReqId.current++;
    selectedFriendId.current = null;
    setCompareQuery('');
    setCompareResults([]);
    setCompareSearching(false);
    setCompareError(null);
    setCompareFriend(null);
  }

  async function selectCompareFriend(person: ComparePerson) {
    Keyboard.dismiss();
    if (compareDebounce.current) clearTimeout(compareDebounce.current);
    compareReqId.current++;
    selectedFriendId.current = person.id;
    setCompareQuery(person.displayName);
    setCompareResults([]);
    setCompareSearching(false);
    setCompareError(null);
    setFriendAlbums([]);
    setFriendTop5Albums([]);
    setFriendTop5Artists([]);
    setFriendLikedArtists([]);
    setFriendHoursPending(false);
    setCompareFriend(person);
    if (person.isPro) {
      setFriendLoading(true);
      await loadFriendData(person.id);
      if (selectedFriendId.current === person.id) setFriendLoading(false);
    }
  }

  function renderComparePersonRow(person: ComparePerson, i: number) {
    return (
      <Pressable
        key={person.id}
        onPress={() => selectCompareFriend(person)}
        style={({ pressed }) => ({
          flexDirection: 'row', alignItems: 'center', gap: 12,
          paddingHorizontal: 18, paddingVertical: 12, opacity: pressed ? 0.7 : 1,
        })}>
        {person.avatarUrl
          ? <ExpoImage source={{ uri: person.avatarUrl }} style={{ width: 40, height: 40, borderRadius: 20 }} contentFit="cover" />
          : <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}>
              <FontAwesome name="user" size={18} color={colors.subtext} />
            </View>}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>{person.displayName}</Text>
            {person.isPro && <ProBadge size="xs" />}
          </View>
          {handleText(person.username, person.id) ? <Text style={{ color: colors.subtext, fontSize: 12 }}>{handleText(person.username, person.id)}</Text> : null}
        </View>
        <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
      </Pressable>
    );
  }

  async function loadFriendData(friendId: string) {
    const [albumsRes, profileRes, likedRes, myLikedRes, reListenRes] = await Promise.allSettled([
      fetchAllRows<any>(
        (from, to) => supabase.from('user_albums')
          .select('spotify_id, title, artist, artwork_url, rating, year, listened_at, duration_ms, genre_tags, review, is_relistened')
          .eq('user_id', friendId).not('listened_at', 'is', null)
          .order('listened_at', { ascending: false }).order('spotify_id')
          .range(from, to),
        20,
      ).then(data => ({ data })),
      supabase.from('profiles')
        .select('top_albums, top_artists')
        .eq('id', friendId).single(),
      fetchAllRows<any>(
        (from, to) => supabase.from('liked_artists')
          .select('artist_id, name').eq('user_id', friendId).order('artist_id').range(from, to),
        10,
      ).then(data => ({ data })),
      supabase.auth.getSession().then(async ({ data: { session } }) => {
        if (!session?.user?.id) return { data: [] };
        const data = await fetchAllRows<any>(
          (from, to) => supabase.from('liked_artists')
            .select('artist_id, name').eq('user_id', session.user.id).order('artist_id').range(from, to),
          10,
        );
        return { data };
      }),
      fetchAllRows<any>(
        (from, to) => supabase.from('re_listens')
          .select('spotify_id, rating, listened_at')
          .eq('user_id', friendId).order('listened_at', { ascending: true }).order('spotify_id')
          .range(from, to),
        20,
      ).then(data => ({ data })),
    ]);
    // A different friend was picked while this one was loading.
    if (selectedFriendId.current !== friendId) return;

    // Latest re-listen rating per album — same reason as loggedAlbums above:
    // their avg rating here must match what their own profile shows.
    const friendLastRating = new Map<string, number>();
    if (reListenRes.status === 'fulfilled' && (reListenRes.value as any).data) {
      for (const r of (reListenRes.value as any).data as any[]) {
        if ((r.rating ?? 0) > 0) friendLastRating.set(r.spotify_id, r.rating);
      }
    }

    if (albumsRes.status === 'fulfilled' && albumsRes.value.data) {
      const rows = albumsRes.value.data;
      setFriendAlbums(rows.map(r => ({
        id: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '',
        year: r.year ?? 0, rating: r.rating ?? 0,
        lastRating: friendLastRating.get(r.spotify_id),
        dateLogged: r.listened_at ?? new Date().toISOString(),
        artworkUrl: r.artwork_url ?? undefined, coverColor: '#2E2018',
        durationMs: r.duration_ms ?? undefined, genreTags: r.genre_tags ?? [],
        reListenCount: 0, isRelistened: r.is_relistened ?? false,
        review: r.review ?? undefined,
      })));
      setFriendReviewCount(rows.filter(r => r.review).length);

      // Same blank-duration gap as our own library — fill it so their
      // Listening Hours aren't undercounted. Not awaited: the comparison
      // renders now and the hours catch up when the lookup lands.
      const missing = rows.filter(r => !r.duration_ms && hasLookupableId(r.spotify_id)).map(r => r.spotify_id);
      if (missing.length > 0) {
        setFriendHoursPending(true);
        const giveUp = setTimeout(() => {
          if (selectedFriendId.current === friendId) setFriendHoursPending(false);
        }, HOURS_WAIT_MS);
        fetchAlbumDurations(missing, () => selectedFriendId.current !== friendId).then(found => {
          if (selectedFriendId.current !== friendId) return;
          clearTimeout(giveUp);
          if (Object.keys(found).length > 0) {
            setFriendAlbums(prev => prev.map(a => (found[a.id] && !a.durationMs ? { ...a, durationMs: found[a.id] } : a)));
          }
          setFriendHoursPending(false);
        });
      }
    }
    if (profileRes.status === 'fulfilled' && profileRes.value.data) {
      const p = profileRes.value.data;
      setFriendTop5Albums((p.top_albums ?? []).filter(Boolean).map((a: any) => ({ id: a.id, title: a.title, artworkUrl: a.artworkUrl })));
      setFriendTop5Artists((p.top_artists ?? []).filter(Boolean).map((a: any) => ({ id: a.id, name: a.name, artworkUrl: a.artworkUrl })));
    }
    if (likedRes.status === 'fulfilled' && likedRes.value.data) {
      setFriendLikedArtists((likedRes.value.data as any[]).map(r => ({ artistId: r.artist_id, name: r.name })));
    }
    if (myLikedRes.status === 'fulfilled') {
      const res = myLikedRes.value as any;
      setMyLikedArtists((res.data ?? []).map((r: any) => ({ artistId: r.artist_id, name: r.name })));
    }
  }

  // ── Compare: computed values ──────────────────────────────────────────────
  const myAlbumIdSet     = new Set(ownAlbums.map(a => a.id));
  const friendAlbumIdSet = new Set(friendAlbums.map(a => a.id));
  const sharedAlbumList  = friendAlbums.filter(a => myAlbumIdSet.has(a.id));
  const unionAlbumCount  = new Set([...myAlbumIdSet, ...friendAlbumIdSet]).size;
  const albumScore       = unionAlbumCount > 0 ? sharedAlbumList.length / unionAlbumCount : 0;

  const myArtistSet      = new Set(ownAlbums.map(a => a.artist.toLowerCase().trim()));
  const friendArtistSet  = new Set(friendAlbums.map(a => a.artist.toLowerCase().trim()));
  const sharedArtistList = [...myArtistSet].filter(a => friendArtistSet.has(a)).sort();
  const unionArtistCount = new Set([...myArtistSet, ...friendArtistSet]).size;
  const artistScore      = unionArtistCount > 0 ? sharedArtistList.length / unionArtistCount : 0;
  const compatibility    = Math.round((artistScore * 0.6 + albumScore * 0.4) * 100);

  // Friend hero stats
  const friendHours     = friendAlbums.reduce((s, a) => s + (a.durationMs ?? 0), 0);
  const friendHoursVal  = friendHoursPending ? '…' : friendHours > 0 ? Math.round(friendHours / 3_600_000) : '—';
  const friendArtistCount = new Set(friendAlbums.map(a => a.artist)).size;

  // ── Extra compare stats ───────────────────────────────────────────────────
  // Era preference
  const myYears     = ownAlbums.map(a => a.year).filter(y => y > 1900);
  const friendYears = friendAlbums.map(a => a.year).filter(y => y > 1900);
  const myAvgEra    = myYears.length > 0 ? Math.round(myYears.reduce((s, y) => s + y, 0) / myYears.length) : null;
  const friendAvgEra = friendYears.length > 0 ? Math.round(friendYears.reduce((s, y) => s + y, 0) / friendYears.length) : null;

  // Re-listen rate
  const myRelistenRate     = ownAlbums.length > 0 ? Math.round((ownAlbums.filter(a => a.isRelistened).length / ownAlbums.length) * 100) : 0;
  const friendRelistenRate = friendAlbums.length > 0 ? Math.round((friendAlbums.filter(a => a.isRelistened).length / friendAlbums.length) * 100) : 0;

  // Most active month
  function mostActiveMonth(albums: LoggedAlbum[]) {
    const counts = new Map<string, number>();
    for (const a of albums) {
      const d = new Date(a.dateLogged);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    if (counts.size === 0) return '—';
    const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const [year, month] = top[0].split('-');
    return new Date(Number(year), Number(month) - 1).toLocaleString('default', { month: 'short', year: 'numeric' });
  }
  const myActiveMonth     = mostActiveMonth(ownAlbums);
  const friendActiveMonth = mostActiveMonth(friendAlbums);

  // Review count
  const myReviewCount = ownAlbums.filter(a => a.review).length;

  // Top 5 overlap
  const myTop5AlbumIds   = new Set(myTop5Albums.filter(Boolean).map((a: any) => a?.id));
  const myTop5ArtistIds  = new Set(myTop5Artists.filter(Boolean).map((a: any) => a?.id));
  const sharedTop5Albums  = friendTop5Albums.filter(a => myTop5AlbumIds.has(a.id));
  const sharedTop5Artists = friendTop5Artists.filter(a => myTop5ArtistIds.has(a.id));

  // Liked artists in common
  const myLikedSet      = new Set(myLikedArtists.map(a => a.artistId));
  const sharedLikedArtists = friendLikedArtists.filter(a => myLikedSet.has(a.artistId));

  // Taste label
  function tasteLabel(pct: number): { label: string; emoji: string } {
    if (pct >= 80) return { label: 'Music Twins',        emoji: '' };
    if (pct >= 60) return { label: 'Frequency Matched', emoji: '' };
    if (pct >= 40) return { label: 'Vibe Aligned',      emoji: '' };
    if (pct >= 20) return { label: 'Different Worlds',  emoji: '' };
    return              { label: 'Polar Opposites',     emoji: '' };
  }
  const taste = tasteLabel(compatibility);

  // Shared albums best-first (your rating + theirs), shared artists in their
  // display case, most-logged between you first.
  const friendRatingById = new Map(friendAlbums.map(a => [a.id, effectiveRating(a)]));
  const myRatingById     = new Map(ownAlbums.map(a => [a.id, effectiveRating(a)]));
  const sharedAlbumRatings = new Map(sharedAlbumList.map(a => [a.id, { mine: myRatingById.get(a.id) ?? 0, theirs: friendRatingById.get(a.id) ?? 0 }]));
  const sharedAlbumsBest = [...sharedAlbumList].sort((a, b) => {
    const ra = sharedAlbumRatings.get(a.id)!, rb = sharedAlbumRatings.get(b.id)!;
    return (rb.mine + rb.theirs) - (ra.mine + ra.theirs);
  });
  const artistDisplay = new Map(ownAlbums.map(a => [a.artist.toLowerCase().trim(), a.artist]));
  const artistLogCount = new Map<string, number>();
  for (const a of [...ownAlbums, ...friendAlbums]) {
    const k = a.artist.toLowerCase().trim();
    artistLogCount.set(k, (artistLogCount.get(k) ?? 0) + 1);
  }
  const sharedArtistNames = [...sharedArtistList]
    .sort((a, b) => (artistLogCount.get(b) ?? 0) - (artistLogCount.get(a) ?? 0))
    .map(k => artistDisplay.get(k) ?? k);

  // Photos for the shared artists on screen.
  const sharedArtistPhotoKey = sharedArtistNames.slice(0, 12).join('|');
  useEffect(() => {
    const names = sharedArtistPhotoKey ? sharedArtistPhotoKey.split('|').filter(n => !artistImages[n]) : [];
    if (names.length === 0) return;
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    Promise.allSettled(names.map(name =>
      fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`)
        .then(r => r.ok ? r.json() : [])
        .then((results: { artworkUrl: string }[]) => ({ name, url: results[0]?.artworkUrl ?? '' }))
    )).then(results => {
      const images: Record<string, string> = {};
      for (const r of results) if (r.status === 'fulfilled' && r.value.url) images[r.value.name] = r.value.url;
      if (Object.keys(images).length > 0) setArtistImages(prev => ({ ...prev, ...images }));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sharedArtistPhotoKey]);

  // Your own avatar and name for the Compare hero.
  const [me, setMe] = useState<{ name: string; avatarUrl: string | null }>({ name: 'You', avatarUrl: null });
  useEffect(() => {
    if (mainTab !== 'compare' || viewedUserId || me.avatarUrl) return;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user) return;
      const { data } = await supabase.from('profiles').select('display_name, avatar_url').eq('id', session.user.id).maybeSingle();
      if (data) setMe({ name: data.display_name || 'You', avatarUrl: data.avatar_url ?? null });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mainTab]);


  // Their rating and review of it (or yours); the album itself when there's neither.
  function handleAlbumPress(album: LoggedAlbum) {
    if (!logged.show(album)) goToAlbum(album);
  }

  function goToAlbum(album: LoggedAlbum) {
    router.push({
      pathname: '/album-detail',
      params: { id: album.id, title: album.title, artist: album.artist, year: String(album.year ?? ''), artworkUrl: album.artworkUrl ?? '' },
    } as any);
  }

  const showAlbums = (title: string, albums: LoggedAlbum[]) => setListModal({ title, albums });

  function openReview(pathname: '/year-in-review' | '/month-in-review') {
    router.push({
      pathname,
      params: viewedUserId ? { userId: viewedUserId, displayName: params.displayName ?? '', proTheme: params.proTheme ?? '' } : {},
    } as any);
  }

  function openArtistGap({ artist, albums }: ArtistGap) {
    setListModal({
      title: artist,
      albums,
      onTitlePress: () => {
        setListModal(null);
        setTimeout(() => router.push({ pathname: '/artist-detail', params: { name: artist, artworkUrl: artistImages[artist] ?? '' } } as any), 300);
      },
    });
  }

  function openPlaylist(pl: (typeof playlistProgress)[number]) {
    if (pl.id === 'flip-a-record') router.push('/flip-a-record' as any);
    else if (pl.kind === 'genre') router.push({ pathname: '/discover-genre-grid', params: { genre: pl.id } } as any);
    else if (pl.kind === 'decade') router.push({ pathname: '/discover-decade-grid', params: { decade: pl.id } } as any);
    else router.push({ pathname: '/discover-featured-playlist', params: { id: pl.id, name: pl.name } } as any);
  }

  // ── Other-user gate — the viewed profile isn't Pro. What their profile shows
  //    anyone (covers, album count) still opens the page; the stats stay shut. ──
  if (viewedUserId && !viewedIsPro) {
    const c = Colors[colorScheme ?? 'dark'];
    const who = params.displayName || 'This member';
    const hero = accentHero({ tint: ACCENT, background: c.background, text: c.text });
    return (
      <>
        <Stack.Screen options={{
          title: params.displayName ? `${params.displayName}’s stats` : 'Stats',
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.text,
          headerShadowVisible: false,
        }} />
        <ScrollView
          style={{ flex: 1, backgroundColor: c.background }}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32, gap: 14 }}
          showsVerticalScrollIndicator={false}>
          {!otherLoaded ? <ActivityIndicator color={ACCENT} style={{ marginTop: 60 }} /> : (
            <>
              {loggedAlbums.length > 0 && (
                <ReviewHero
                  label={`${who} has logged`}
                  albums={loggedAlbums}
                  note={firstLogged ? `Since ${firstLogged}` : undefined}
                  colors={{ tint: ACCENT, background: c.background, text: c.text }}
                />
              )}
              <View style={{ backgroundColor: c.card, borderRadius: 24, padding: 22 }}>
                <Text style={{ color: c.text, fontSize: 23, lineHeight: 28, fontWeight: '800', letterSpacing: -0.7 }}>
                  {`${who} doesn’t have Pro yet`}
                </Text>
                <Text style={{ color: c.subtext, fontSize: 15, lineHeight: 21, marginTop: 6 }}>
                  Top artists, genres, decades and the rest of a stats page come with Listend Pro.
                </Text>
                <Pressable
                  onPress={() => router.push('/my-stats')}
                  accessibilityRole="button"
                  style={({ pressed }) => ({ backgroundColor: hero.bg, borderRadius: 26, paddingVertical: 16, alignItems: 'center', marginTop: 18, opacity: pressed ? 0.85 : 1 })}>
                  <Text style={{ color: hero.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 }}>See your own stats</Text>
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      </>
    );
  }

  // ── Pro status still loading — hold rather than flash the tease at a paying
  //    user while the profile query is in flight ──
  if (!viewedUserId && !proLoaded) {
    const c = Colors[colorScheme ?? 'dark'];
    return (
      <>
        <Stack.Screen options={{
          title: 'My Stats',
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.text,
          headerShadowVisible: false,
        }} />
        <View style={{ flex: 1, backgroundColor: c.background, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator color={ACCENT} />
        </View>
      </>
    );
  }

  // ── Nothing logged: no numbers to show or sell yet, Pro or not ──
  if (!viewedUserId && isRemoteLoaded && loggedAlbums.length === 0) {
    return (
      <>
        <Stack.Screen options={{
          title: 'My Stats',
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
        }} />
        <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}>
          <EmptyCard
            art="stats"
            title="Your stats start with one album"
            sub="They build as you log what you’ve heard."
            action="Log your first album"
            onAction={() => router.push('/first-albums?source=home_card')}
            colors={{ ...colors, surface: colors.card }}
          />
        </ScrollView>
      </>
    );
  }

  // ── Own Pro gate — tease with one real, unlocked number, then blur the rest.
  //    Only for your own stats: viewing a Pro user's stats is free for everyone
  //    (the viewed user's Pro status is checked above). ──
  if (!viewedUserId && !isPro) {
    const c = Colors[colorScheme ?? 'dark'];
    // Everything below the hero stays locked. Labels are real so the preview is
    // honest about what's inside; the values are masked. Don't list the average
    // rating or its breakdown: both are free from the profile.
    const hasHours = hoursPending || (typeof totalHours === 'number' && totalHours > 0);
    const lockedTiles: { icon: 'music' | 'headphones' | 'users' | 'pie-chart'; label: string; value: string }[] = [
      hasHours
        ? { icon: 'music',      label: 'Albums',    value: String(loggedAlbums.length) }
        : { icon: 'headphones', label: 'Listening', value: '•••' },
      { icon: 'users',     label: 'Artists',    value: '••' },
      { icon: 'pie-chart', label: 'Top genre',  value: '•••' },
    ];
    // The same groups Pro users get as buttons.
    const lockedSections = [
      ...(toFlips ? [{ icon: 'random', label: 'Flips', sub: 'Your best finds, the new artists they led to and how flips rate next to your own picks' }] : []),
      { icon: 'pie-chart', label: 'Taste',   sub: 'Your genres, decades, top artists and how much of each one you’ve heard' },
      { icon: 'bar-chart', label: 'Ratings', sub: 'Where you rate higher or lower than everyone else' },
      { icon: 'music',     label: 'Songs',   sub: 'Your favourite tracks, and how they compare with their albums' },
      { icon: 'repeat',    label: 'Habits',  sub: 'Streaks, re-listens' + (toFlips ? ' and reviews you’ve written' : ', reviews you’ve written and your flips') },
      { icon: 'users',     label: 'Compare', sub: 'Your taste match with a friend' },
    ];

    return (
      <>
        <Stack.Screen options={{
          title: 'My Stats',
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.text,
          headerShadowVisible: false,
        }} />
        <View style={{ flex: 1, backgroundColor: c.background }}>
          <ScrollView
            contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 32 }}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={16}
            onLayout={e => { teaseViewportH.current = e.nativeEvent.layout.height; updatePinnedUnlock(); }}
            onScroll={e => { teaseScrollY.current = e.nativeEvent.contentOffset.y; updatePinnedUnlock(); }}>

            {/* Hero — one real number, given away for free, over the listener's
                own covers like the Pro screen. Durations aren't always cached,
                so fall back to the album count rather than showing a dash. */}
            <ReviewHero
              label={hasHours ? "You've listened for" : "You've logged"}
              albums={loggedAlbums}
              value={hasHours ? totalHours : loggedAlbums.length}
              caption={hasHours
                ? (totalHours === 1 ? 'hour of listening' : 'hours of listening')
                : (loggedAlbums.length === 1 ? 'album' : 'albums')}
              note={firstLogged ? `Since ${firstLogged}` : undefined}
              colors={{ tint: ACCENT, background: c.background, text: c.text }}
            />
            <Text style={{ color: c.subtext, fontSize: 13, textAlign: 'center', lineHeight: 20, marginTop: 12, paddingHorizontal: 12 }}>
              That’s just the start. Here’s what else My Stats knows about you.
            </Text>

            {/* Locked tiles + sections, faded behind a scrim */}
            <View style={{ marginTop: 14 }}>
              <View style={{ opacity: 0.4 }} pointerEvents="none">
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {lockedTiles.map(t => (
                    <View key={t.label} style={{ flex: 1, flexDirection: 'row' }}>
                      <StatTile icon={t.icon} value={t.value} label={t.label}
                        tint={ACCENT} textColor={c.text} subtextColor={c.subtext} bg={c.card} border={c.border} />
                    </View>
                  ))}
                </View>

                <View style={{ marginTop: 10, gap: 10 }}>
                  {lockedSections.map(sec => (
                    <View
                      key={sec.label}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: c.card, borderRadius: 18, padding: 16 }}>
                      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(212,160,23,0.14)', alignItems: 'center', justifyContent: 'center' }}>
                        <FontAwesome name={sec.icon as any} size={15} color={ACCENT} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: c.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.3 }}>{sec.label}</Text>
                        <Text style={{ color: c.subtext, fontSize: 13, lineHeight: 18, marginTop: 2 }}>{sec.sub}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>

              {/* Fade the locked stack out into the background */}
              <LinearGradient
                colors={[`${c.background}00`, c.background]}
                style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 160 }}
                pointerEvents="none"
              />
            </View>

            {/* The same pitch as the recaps: on the listener's own covers */}
            <View
              style={{ marginTop: 4 }}
              onLayout={e => { setTeaseCardY(e.nativeEvent.layout.y); updatePinnedUnlock(e.nativeEvent.layout.y); }}>
              <UnlockCard
                title="Unlock My Stats"
                source="my_stats"
                sub={`Genres, decades, you vs the community and more, all from your ${loggedAlbums.length} album${loggedAlbums.length === 1 ? '' : 's'}.`}
                albums={loggedAlbums}
              />
            </View>
          </ScrollView>

          {/* Pinned until the card above scrolls into view */}
          <Animated.View
            pointerEvents={pinnedUnlockShown ? 'auto' : 'none'}
            style={{ position: 'absolute', left: 0, right: 0, bottom: 0, opacity: pinnedUnlockOpacity, paddingHorizontal: 16, paddingTop: 12, paddingBottom: insets.bottom + 12, backgroundColor: c.background }}>
            <Pressable
              onPress={() => showPaywall('my_stats_pinned')}
              style={({ pressed }) => ({ opacity: pressed ? 0.85 : 1 })}>
              <View style={{ backgroundColor: ACCENT, borderRadius: 25, height: 50, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#1A0F0A', fontSize: 16, fontWeight: '800', letterSpacing: -0.2 }}>
                  Unlock My Stats
                </Text>
              </View>
            </Pressable>
          </Animated.View>

        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{
        title: viewedUserId && params.displayName ? `${params.displayName}'s Stats` : 'My Stats',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      <RankedListModal
        title={rankedModal === 'artists'
          ? (artistView === 'listend' ? 'Most Listend Artists' : 'Highest Rated Artists')
          : rankedModal === 'flipArtists'
            ? 'New artists from flips'
          : rankedModal === 'genres'
            ? (genreView === 'listend' ? 'Most Listend Genres' : 'Highest Rated Genres')
            : null}
        items={rankedModal === 'artists' ? rankedArtistItems : rankedModal === 'flipArtists' ? flipArtistItems : rankedModal === 'genres' ? rankedGenreItems : []}
        showImages={rankedModal === 'artists' || rankedModal === 'flipArtists'}
        unranked={rankedModal === 'flipArtists'}
        searchPlaceholder={rankedModal === 'artists' ? 'Search artists' : undefined}
        onClose={() => setRankedModal(null)}
        themeColors={colors}
      />
      <AlbumListSheet
        title={listModal?.title ?? null}
        albums={listModal?.albums ?? []}
        onClose={() => setListModal(null)}
        // Compare is about two people, so there it's the album itself.
        onAlbumPress={mainTab === 'compare' ? goToAlbum : handleAlbumPress}
        onTitlePress={listModal?.onTitlePress}
        colors={colors}
      />
      {logged.page}
      <ArtistListModal
        visible={artistModalOpen}
        albums={loggedAlbums}
        onClose={() => setArtistModalOpen(false)}
        onArtistPress={(artist, artistAlbums) => setListModal({ title: artist, albums: artistAlbums })}
        themeColors={colors}
      />

      {/* ── One group at a time (Compare is only on your own stats) ──────── */}
      <StatsTabs
        tabs={viewedUserId ? STATS_TABS.filter(t => t.key !== 'compare') : STATS_TABS}
        value={mainTab}
        onChange={openTab}
        colors={colors}
      />

      {/* ── Compare tab ──────────────────────────────────────────────────── */}
      {mainTab === 'compare' && !viewedUserId && (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <ScrollView
            style={[s.container, { backgroundColor: colors.background }]}
            contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 48 }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps={listTaps(compareQuery)}
            keyboardDismissMode="on-drag">

            {/* Shared Albums Modal */}
            <Modal visible={sharedModal === 'albums'} animationType="slide" onRequestClose={() => setSharedModal(null)}>
              <View style={{ flex: 1, backgroundColor: colors.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, paddingTop: insets.top + 16 }}>
                  <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{sharedAlbumList.length} Albums in Common</Text>
                  <Pressable onPress={() => setSharedModal(null)}><FontAwesome name="times" size={20} color={colors.subtext} /></Pressable>
                </View>
                <FlatList
                  data={sharedAlbumList}
                  keyExtractor={a => a.id}
                  contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 12 }}
                  renderItem={({ item }) => {
                    const myEntry = ownAlbums.find(a => a.id === item.id);
                    return (
                      <Pressable
                        onPress={() => { setSharedModal(null); setTimeout(() => goToAlbum(item), 300); }}
                        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: pressed ? 0.7 : 1 })}>
                        {item.artworkUrl
                          ? <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: 48, height: 48, borderRadius: 6 }} contentFit="cover" />
                          : <View style={{ width: 48, height: 48, borderRadius: 6, backgroundColor: colors.background }} />}
                        <View style={{ flex: 1 }}>
                          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>{item.title}</Text>
                          <Text style={{ color: colors.subtext, fontSize: 12 }} numberOfLines={1}>{item.artist}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end', gap: 2 }}>
                          {myEntry && effectiveRating(myEntry) > 0 ? <Text style={{ color: colors.tint, fontSize: 12, fontWeight: '700' }}>You: {effectiveRating(myEntry)}</Text> : null}
                          {effectiveRating(item) > 0 ? <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: '600' }}>Them: {effectiveRating(item)}</Text> : null}
                        </View>
                      </Pressable>
                    );
                  }}
                />
              </View>
            </Modal>

            {/* Shared Artists Modal */}
            <Modal visible={sharedModal === 'artists'} animationType="slide" onRequestClose={() => setSharedModal(null)}>
              <View style={{ flex: 1, backgroundColor: colors.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 20, paddingTop: insets.top + 16 }}>
                  <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }}>{sharedArtistList.length} Artists in Common</Text>
                  <Pressable onPress={() => setSharedModal(null)}><FontAwesome name="times" size={20} color={colors.subtext} /></Pressable>
                </View>
                <FlatList
                  data={sharedArtistList}
                  keyExtractor={a => a}
                  contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40, gap: 8 }}
                  renderItem={({ item: artist }) => {
                    const myCount = ownAlbums.filter(a => a.artist.toLowerCase().trim() === artist).length;
                    const theirCount = friendAlbums.filter(a => a.artist.toLowerCase().trim() === artist).length;
                    const displayName = ownAlbums.find(a => a.artist.toLowerCase().trim() === artist)?.artist ?? artist;
                    return (
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
                        <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600', flex: 1 }} numberOfLines={1}>{displayName}</Text>
                        <View style={{ flexDirection: 'row', gap: 12 }}>
                          <Text style={{ color: colors.tint, fontSize: 12, fontWeight: '700' }}>You: {myCount}</Text>
                          <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: '600' }}>Them: {theirCount}</Text>
                        </View>
                      </View>
                    );
                  }}
                />
              </View>
            </Modal>

            {/* Search bar — suggestions appear as you type */}
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, paddingHorizontal: 12 }}>
              <FontAwesome name="search" size={14} color={colors.subtext} />
              <TextInput
                style={{ flex: 1, paddingHorizontal: 10, paddingVertical: 11, color: colors.text, fontSize: 15 }}
                placeholder="Search by name or @username"
                placeholderTextColor={colors.subtext}
                value={compareQuery}
                onChangeText={handleCompareQueryChange}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                onSubmitEditing={() => { if (compareResults[0]) selectCompareFriend(compareResults[0]); }}
              />
              {compareSearching
                ? <ActivityIndicator size="small" color={colors.subtext} />
                : compareQuery.length > 0 && (
                  <Pressable onPress={clearCompareSearch} hitSlop={10} style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
                    <FontAwesome name="times-circle" size={16} color={colors.subtext} />
                  </Pressable>
                )}
            </View>

            {/* Live suggestions */}
            {!compareFriend && compareQuery.trim().length > 0 && compareResults.length > 0 && (
              <View style={[s.card, { backgroundColor: colors.surface, padding: 0, overflow: 'hidden' }]}>
                {compareResults.map((person, i) => renderComparePersonRow(person, i))}
              </View>
            )}
            {!compareFriend && !compareSearching && compareError && compareQuery.trim().length > 0 && (
              <Text style={{ color: colors.subtext, fontSize: 14, textAlign: 'center', marginTop: 20 }}>{compareError}</Text>
            )}

            {/* Following list — shown while the search box is empty */}
            {!compareFriend && compareQuery.trim().length === 0 && followingList.length > 0 && (
              <View style={[s.card, { backgroundColor: colors.surface, padding: 0, overflow: 'hidden' }]}>
                <Text style={[s.cardTitle, { color: colors.text, paddingHorizontal: 18, paddingTop: 16, marginBottom: 0 }]}>People you follow</Text>
                {followingList.map((person, i) => renderComparePersonRow(person, i))}
              </View>
            )}

            {/* Friend found but not Pro */}
            {compareFriend && !compareFriend.isPro && (
              <View style={[s.card, { backgroundColor: colors.surface, alignItems: 'center', gap: 8 }]}>
                {compareFriend.avatarUrl
                  ? <ExpoImage source={{ uri: compareFriend.avatarUrl }} style={{ width: 56, height: 56, borderRadius: 28 }} contentFit="cover" />
                  : <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' }}><FontAwesome name="user" size={24} color={colors.subtext} /></View>}
                <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{compareFriend.displayName}</Text>
                {handleText(compareFriend.username, compareFriend.id)
                  ? <Text style={{ color: colors.subtext, fontSize: 13 }}>{handleText(compareFriend.username, compareFriend.id)}</Text>
                  : null}
                <View style={{ marginTop: 8, backgroundColor: colors.background, borderRadius: 10, padding: 14, alignItems: 'center', gap: 4 }}>
                  <Text style={{ color: colors.tint, fontSize: 15, fontWeight: '700' }}>Pro required</Text>
                  <Text style={{ color: colors.subtext, fontSize: 13, textAlign: 'center', lineHeight: 18 }}>This user doesn't have Pro — their stats aren't available for comparison.</Text>
                </View>
              </View>
            )}

            {/* Friend found and is Pro */}
            {compareFriend?.isPro && (
              <>
                {friendLoading
                  ? <ActivityIndicator color={colors.tint} style={{ marginTop: 20 }} />
                  : (() => {
                    const them = { name: compareFriend.displayName, avatarUrl: compareFriend.avatarUrl };
                    const num = (v: unknown) => (typeof v === 'number' ? v : null);
                    return (
                      <>
                        <CompareHero
                          me={me} them={them}
                          compatibility={compatibility}
                          label={taste.label}
                          sharedAlbums={sharedAlbumList.length}
                          sharedArtists={sharedArtistList.length}
                          colors={colors}
                        />

                        <HeadToHead them={them} colors={colors} rows={[
                          { label: 'Albums',         mine: String(ownAlbums.length), theirs: String(friendAlbums.length), mineN: ownAlbums.length, theirsN: friendAlbums.length },
                          { label: 'Hours',          mine: String(totalHours), theirs: String(friendHoursVal), mineN: num(totalHours), theirsN: num(friendHoursVal) },
                          { label: 'Artists',        mine: String(uniqueArtists), theirs: String(friendArtistCount), mineN: uniqueArtists, theirsN: friendArtistCount },
                          { label: 'Reviews',        mine: String(myReviewCount), theirs: String(friendReviewCount), mineN: myReviewCount, theirsN: friendReviewCount },
                          { label: 'Re-listend',     mine: `${myRelistenRate}%`, theirs: `${friendRelistenRate}%` },
                          { label: 'Average year',   mine: String(myAvgEra ?? '—'), theirs: String(friendAvgEra ?? '—') },
                          { label: 'Busiest month',  mine: myActiveMonth, theirs: friendActiveMonth },
                        ]} />

                        <InCommon
                          albums={sharedAlbumsBest}
                          albumRatings={sharedAlbumRatings}
                          artists={sharedArtistNames}
                          artistImages={artistImages}
                          likedArtists={sharedLikedArtists.map(a => a.name)}
                          onAlbumPress={goToAlbum}
                          onSeeAlbums={() => setSharedModal('albums')}
                          onSeeArtists={() => setSharedModal('artists')}
                          colors={colors}
                        />

                        <GenreCompare mine={ownAlbums} theirs={friendAlbums} theirName={them.name} colors={colors} />

                        <RatingCompare mine={ownAlbums} theirs={friendAlbums} theirName={them.name} colors={colors} />

                        {(friendTop5Albums.length > 0 || friendTop5Artists.length > 0) && (
                          <Top5Overlap
                            theirName={them.name}
                            albums={friendTop5Albums.map(a => ({ ...a, name: a.title }))}
                            artists={friendTop5Artists}
                            sharedAlbumIds={new Set(sharedTop5Albums.map(a => a.id))}
                            sharedArtistIds={new Set(sharedTop5Artists.map(a => a.id))}
                            colors={colors}
                          />
                        )}
                      </>
                    );
                  })()}
              </>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      )}

      {/* ── My Stats tab ─────────────────────────────────────────────────── */}
      {(mainTab !== 'compare' || viewedUserId) && (
      <ScrollView
        ref={statsScrollRef}
        onScrollBeginDrag={() => { followFlips.current = false; }}
        style={[s.container, { backgroundColor: colors.background }]}
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}>

        <StatsGroup tab="overview" current={mainTab} opened={openedTabs}>
        {/* The all-time count over your best covers, like the reviews */}
        <ReviewHero
          label="All time"
          albums={loggedAlbums}
          note={firstLogged ? `Since ${firstLogged}` : undefined}
          onPress={loggedAlbums.length > 0 ? () => setListModal({ title: 'Albums Logged', albums: loggedAlbums }) : undefined}
          colors={colors}
        />
        <OverviewNumbers
          hours={totalHours}
          average={avgRating}
          artistCount={uniqueArtists}
          topArtists={topArtists.map(([artist]) => artist)}
          tied={topArtists.length > 1 && topArtists[0][1] === topArtists[1][1]}
          artistImages={artistImages}
          onArtists={() => setArtistModalOpen(true)}
          colors={colors}
        />
        <ReviewLinks albums={loggedAlbums} onYear={() => openReview('/year-in-review')} onMonth={() => openReview('/month-in-review')} colors={colors} />
        <MilestonesCard albums={loggedAlbums} theirs={!!viewedUserId} onAlbumPress={handleAlbumPress} colors={colors} />
        </StatsGroup>

        <StatsGroup tab="taste" current={mainTab} opened={openedTabs}>
        <GenreTiles
          albums={loggedAlbums}
          onShowAlbums={showAlbums}
          onSeeAll={v => { setGenreView(v); setRankedModal('genres'); }}
          colors={colors}
        />
        <TopArtists
          listend={topArtists}
          listendTotal={allArtistsByCount.length}
          rated={topRatedArtists}
          ratedTotal={allRatedArtists.length}
          view={artistView}
          onView={setArtistView}
          images={artistImages}
          onArtist={openArtistAlbums}
          onSeeAll={() => setRankedModal('artists')}
          theirs={!!viewedUserId}
          colors={colors}
        />
        <DecadesCard albums={loggedAlbums} theirs={!!viewedUserId} onShowAlbums={showAlbums} colors={colors} />
        <ArtistDepthCard
          userId={viewedUserId}
          albums={loggedAlbums}
          colors={colors}
          artistImages={artistImages}
          onArtistPress={(artist, imageUrl) => router.push({
            pathname: '/artist-detail',
            params: { name: artist, artworkUrl: imageUrl ?? artistImages[artist] ?? '' },
          } as any)}
        />
        </StatsGroup>

        <StatsGroup tab="ratings" current={mainTab} opened={openedTabs}>
        {ratedAlbums.length > 0 ? (
          <>
            <AverageCard rated={ratedAlbums} communityAvgs={communityAvgs} theirs={!!viewedUserId} colors={colors} />
            <RatingsCard rated={ratedAlbums} theirs={!!viewedUserId} onAlbumPress={handleAlbumPress} colors={colors} />
            <VersusEveryone
              loaded={communityLoaded}
              higher={compHigher}
              lower={compLower}
              artistsHigher={artistHigher}
              artistsLower={artistLower}
              artistImages={artistImages}
              name={viewedUserId ? (params.displayName || 'Them') : 'You'}
              theirs={!!viewedUserId}
              onAlbumPress={handleAlbumPress}
              onArtistPress={openArtistGap}
              colors={colors}
            />
          </>
        ) : (
          <StatsNote text={viewedUserId ? 'No albums rated yet.' : 'Rate some albums to see your ratings here.'} colors={colors} />
        )}
        </StatsGroup>

        <StatsGroup tab="songs" current={mainTab} opened={openedTabs}>
        <SongStats
          userId={viewedUserId}
          albums={loggedAlbums}
          colors={colors}
          onSongPress={song => openSongPage(router, { id: song.songId, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, albumId: song.albumId, albumTitle: song.albumTitle, durationMs: song.durationMs })}
          onArtistPress={artist => router.push({ pathname: '/artist-songs', params: { artist, ...(viewedUserId && { userId: viewedUserId }), ...(params.proTheme && { proTheme: params.proTheme }) } })}
        />
        </StatsGroup>

        <StatsGroup tab="habits" current={mainTab} opened={openedTabs}>
        <StreakCalendar albums={loggedAlbums} theirs={!!viewedUserId} onAlbumPress={handleAlbumPress} onShowAlbums={showAlbums} colors={colors} />
        <RelistenStats
          total={totalReListens}
          albums={reListenedAlbums}
          growers={evGrowers}
          faders={evFaders}
          same={evSame}
          theirs={!!viewedUserId}
          onAlbumPress={handleAlbumPress}
          colors={colors}
        />
        <ReviewStats userId={viewedUserId} albums={loggedAlbums} onAlbumPress={handleAlbumPress} colors={colors} />

        {/* ── Flip a Record: follow-through, streaks, where it took you ──── */}
        <View onLayout={e => { if (followFlips.current) statsScrollRef.current?.scrollTo({ y: e.nativeEvent.layout.y, animated: false }); }}>
        <FlipStatsCard
          history={flipHistory}
          albums={loggedAlbums}
          isOwn={!viewedUserId}
          onAlbumPress={album => {
            logged.open({ titles: [album.title], artists: [album.artist] })
              .catch(() => false)
              .then(opened => { if (!opened) goToAlbum(album); });
          }}
          onShowAlbums={(title, albums) => setListModal({ title, albums })}
          onShowArtists={artists => { setFlipArtists(artists); setRankedModal('flipArtists'); }}
          onStartFlipping={() => router.push('/flip-a-record' as any)}
          onOpenTrophies={() => router.push({
            pathname: '/my-flips',
            params: viewedUserId ? { userId: viewedUserId, name: params.displayName ?? '', proTheme: params.proTheme ?? 'default' } : {},
          } as any)}
          colors={{ tint: colors.tint, text: colors.text, subtext: colors.subtext, muted: colors.textMuted, cardBg: colors.surface, cardBorder: colors.border }}
          page={colors}
        />
        </View>

        <PlaylistStats playlists={playlistProgress} theirs={!!viewedUserId} onPress={openPlaylist} colors={colors} />
        </StatsGroup>
      </ScrollView>
      )}
    </>
  );
}

// ─── Playlist Progress ────────────────────────────────────────────────────────

const GENRE_LABELS = [
  'Hip-Hop / Rap', 'Pop', 'Rock', 'Reggaeton', 'Afrobeats',
  'R&B / Soul', 'Electronic', 'Indie / Alternative', 'Metal',
  'Country', 'Jazz', 'Classical', 'Blues', 'Folk / Singer-Songwriter', 'Reggae',
];

const DECADE_LABELS = ['1950s', '1960s', '1970s', '1980s', '1990s', '2000s', '2010s', '2020s'];

// Same order as Discover (FEATURED_PLAYLIST_META in listend-server/featuredPlaylistsData.js).
const FEATURED_PLAYLISTS = [
  { id: 'flip-a-record',    name: 'Flip a Record'    },
  { id: 'all-time-classics',name: 'All-Time Classics' },
  { id: 'essentials',       name: 'Next Steps'        }, // id kept from its old name
  { id: 'late-night',       name: 'Late Night'        },
  { id: 'summer',           name: 'Summer'            },
  { id: 'winter',           name: 'Winter'            },
  { id: 'heartbreak',       name: 'Heartbreak'        },
  { id: 'road-trip',        name: 'Road Trip'         },
  { id: 'chill',            name: 'Chill'             },
  { id: 'hidden-gems',      name: 'Hidden Gems'       },
  { id: 'new-classics',     name: 'New Classics'      },
  { id: 'most-divisive',    name: 'Most Divisive'     },
];

// ─── Groups ───────────────────────────────────────────────────────────────────

type StatsTab = 'overview' | 'taste' | 'ratings' | 'songs' | 'habits' | 'compare';
const STATS_TABS: { key: StatsTab; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'taste',    label: 'Taste' },
  { key: 'ratings',  label: 'Ratings' },
  { key: 'songs',    label: 'Songs' },
  { key: 'habits',   label: 'Habits' },
  { key: 'compare',  label: 'Compare' },
];

/** The row of buttons above the stats; it stays put while they scroll. */
function StatsTabs({ tabs, value, onChange, colors }: {
  tabs: { key: StatsTab; label: string }[];
  value: StatsTab;
  onChange: (t: StatsTab) => void;
  colors: { background: string; surface: string; text: string; tint: string };
}) {
  const ref = useRef<ScrollView>(null);
  const xs  = useRef<Partial<Record<StatsTab, number>>>({});
  return (
    <View style={{ backgroundColor: colors.background }}>
      <ScrollView ref={ref} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs}>
        {tabs.map(t => {
          const on = t.key === value;
          return (
            <Pressable
              key={t.key}
              onLayout={e => {
                const x = e.nativeEvent.layout.x;
                // Opened on a later one: bring it into view.
                if (on && xs.current[t.key] == null) ref.current?.scrollTo({ x: Math.max(0, x - 90), animated: false });
                xs.current[t.key] = x;
              }}
              onPress={() => {
                onChange(t.key);
                // Keep the button before it in view, so both ways are a tap away
                ref.current?.scrollTo({ x: Math.max(0, (xs.current[t.key] ?? 0) - 90), animated: true });
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={[s.tab, { backgroundColor: on ? colors.tint : colors.surface }]}>
              <Text style={[s.tabText, { color: on ? textOn(colors.tint) : colors.text }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

function StatsGroup({ tab, current, opened, children }: {
  tab: StatsTab; current: StatsTab; opened: StatsTab[]; children: ReactNode;
}) {
  if (!opened.includes(tab)) return null;
  return <View style={[s.group, tab !== current && { display: 'none' }]}>{children}</View>;
}

const s = StyleSheet.create({
  tabs:    { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, gap: 7 },
  tab:     { height: 38, borderRadius: 19, paddingHorizontal: 15, justifyContent: 'center' },
  tabText: { fontSize: 14, fontWeight: '700' },
  group:   { gap: 14 },
  container: { flex: 1 },
  content:   { padding: 16, paddingTop: 6, gap: 14 },

  card: {
    borderRadius: 18,
    padding: 18,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginBottom: 18,
    flexShrink: 1,
  },

});

