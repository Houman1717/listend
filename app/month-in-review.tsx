import { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, View, Text, ScrollView, Pressable, FlatList, Modal, useWindowDimensions,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { supabase } from '@/lib/supabase';
import { effectiveRating } from '@/lib/effectiveRating';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { ProLockedSection } from '@/components/ProLockedSection';
import { ReleaseYearChart } from '@/components/ReleaseYearChart';
import { ReviewHero } from '@/components/ReviewHero';
import { StatTile } from '@/components/StatTile';
import { ActivityChart, peakIndexes, type ActivityBucket } from '@/components/ActivityChart';
import { SongStatsCard } from '@/components/SongStatsCard';
import { WriterStatsCard } from '@/components/WriterStatsCard';
import { hasReview } from '@/lib/albumReview';
import { GenresCard } from '@/components/GenresCard';
import { RatingChart } from '@/components/RatingChart';
import { openSongPage } from '@/lib/openSong';
import { MAIN_GENRES } from '@/lib/genres';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { PeriodCard, periodCardImages, useOwnCardColors } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { textOn } from '@/lib/coverColor';

const CARD_BG = '#2E2018';
const BORDER  = '#2a1e14';
const TEXT    = '#f5e6c8';
const SUBTEXT = '#A08060';
// Top Artists: two rows of three, then three more rows per "See more".
const ARTISTS_SHOWN = 6;
const ARTISTS_MORE  = 9;
const ACCENT  = '#D4A017';

const INITIAL_COLORS = ['#7a5018', '#5c3a10', '#6B4422', '#4a3218', '#8B6914', '#3d2a0e'];

const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];

const DOW_LABELS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const DOW_FULL   = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];


// ─── Stats computation ────────────────────────────────────────────────────────

function computeMonthStats(albums: LoggedAlbum[], selectedYear: number) {
  const rated = albums.filter(a => effectiveRating(a) > 0);
  const avgRating = rated.length > 0
    ? (rated.reduce((s, a) => s + effectiveRating(a), 0) / rated.length).toFixed(1) : '—';
  const totalMs = albums.reduce((s, a) => s + (a.durationMs ?? 0), 0);
  const hours = totalMs > 0 ? Math.round(totalMs / 3_600_000) : 0;
  const artistSet = new Set(albums.map(a => a.artist));

  // Top artists by count + avg rating
  const artistCountMap = new Map<string, number>();
  const artistRatingsMap = new Map<string, number[]>();
  for (const a of albums) {
    artistCountMap.set(a.artist, (artistCountMap.get(a.artist) ?? 0) + 1);
    if (effectiveRating(a) > 0) {
      if (!artistRatingsMap.has(a.artist)) artistRatingsMap.set(a.artist, []);
      artistRatingsMap.get(a.artist)!.push(effectiveRating(a));
    }
  }
  const topArtists = [...artistCountMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([artist, count]) => {
      const ratings = artistRatingsMap.get(artist) ?? [];
      const avg = ratings.length > 0 ? ratings.reduce((s, r) => s + r, 0) / ratings.length : null;
      return { artist, count, avg };
    });

  const topArtistsByRating = [...artistRatingsMap.entries()]
    .filter(([, ratings]) => ratings.length >= 2)
    .map(([artist, ratings]) => ({
      artist,
      count: artistCountMap.get(artist) ?? 0,
      avg: ratings.reduce((s, r) => s + r, 0) / ratings.length,
    }))
    .sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));

  // Top genres
  const genreCountMap = new Map<string, number>();
  for (const a of albums) {
    const g = (a.genreTags ?? []).find(t => MAIN_GENRES.has(t));
    if (g) genreCountMap.set(g, (genreCountMap.get(g) ?? 0) + 1);
  }
  const topGenres = [...genreCountMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);

  // First album
  const sorted = [...albums].sort((a, b) => new Date(a.dateLogged).getTime() - new Date(b.dateLogged).getTime());
  const firstAlbum = sorted[0] ?? null;
  const lastAlbum  = sorted.length > 1 ? sorted[sorted.length - 1] : null;


  // Highest rated — split by release year
  const buildTop = (list: LoggedAlbum[]) => {
    const seen = new Set<string>();
    return [...list]
      .filter(a => effectiveRating(a) > 0)
      .sort((a, b) => effectiveRating(b) - effectiveRating(a))
      .filter(a => { if (seen.has(a.id)) return false; seen.add(a.id); return true; })
      .slice(0, 20);
  };
  const highestRatedThisYear = buildTop(albums.filter(a => a.year === selectedYear));
  const highestRatedPrevious = buildTop(albums.filter(a => a.year < selectedYear));

  // See lib/albumReview — a re-listen's review counts, same as everywhere else.
  const reviewCount = albums.filter(hasReview).length;

  return {
    avgRating, hours, artistCount: artistSet.size, reviewCount,
    topArtists, topArtistsByRating, topGenres, firstAlbum, lastAlbum,
    highestRatedThisYear, highestRatedPrevious,
  };
}

// ─── Album list modal ─────────────────────────────────────────────────────────

function AlbumListModal({ title, albums, onClose, onAlbumPress, onReviewPress, themeColors }: {
  title: string | null; albums: LoggedAlbum[];
  onClose: () => void; onAlbumPress: (a: LoggedAlbum) => void;
  onReviewPress?: (a: LoggedAlbum) => void;
  themeColors?: { background: string; surface: string; text: string; subtext: string; tint: string; border: string; isDark?: boolean };
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const COLS = 3; const GAP = 10; const PAD = 16;
  const cw = (width - PAD * 2 - GAP * (COLS - 1)) / COLS;
  const bg     = themeColors?.background ?? '#161616';
  const txt    = themeColors?.text       ?? TEXT;
  const sub    = themeColors?.subtext    ?? SUBTEXT;
  const tint   = themeColors?.tint       ?? ACCENT;
  const border = themeColors?.border     ?? BORDER;
  const surface= themeColors?.surface    ?? CARD_BG;
  return (
    <Modal visible={title !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={{ backgroundColor: bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: border, maxHeight: '85%', paddingBottom: Math.max(insets.bottom + 16, 32) }}>
          <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: border, alignSelf: 'center', marginTop: 10, marginBottom: 4 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14 }}>
            <Text style={{ color: txt, fontSize: 18, fontWeight: '700', flex: 1 }}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12}><FontAwesome name="times" size={16} color={sub} /></Pressable>
          </View>
          <Text style={{ color: sub, fontSize: 13, paddingHorizontal: 16, marginBottom: 8 }}>
            {albums.length} album{albums.length !== 1 ? 's' : ''}
          </Text>
          <FlatList
            data={albums}
            keyExtractor={a => a.id + a.dateLogged}
            numColumns={COLS}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: PAD, paddingTop: 12, paddingBottom: 8 }}
            columnWrapperStyle={{ gap: GAP, marginBottom: GAP }}
            renderItem={({ item }) => (
              <Pressable style={({ pressed }) => [{ width: cw, opacity: pressed ? 0.7 : 1 }]}
                onPress={() => {
                  if (onReviewPress) { onReviewPress(item); }
                  else { onClose(); setTimeout(() => onAlbumPress(item), 300); }
                }}>
                {item.artworkUrl
                  ? <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: cw, height: cw, borderRadius: 8 }} contentFit="cover" cachePolicy="disk" />
                  : <View style={{ width: cw, height: cw, borderRadius: 8, backgroundColor: surface, justifyContent: 'center', alignItems: 'center' }}>
                      <FontAwesome name="music" size={cw * 0.28} color={sub} />
                    </View>}
                <Text style={{ color: txt, fontSize: 12, fontWeight: '600', marginTop: 4 }} numberOfLines={1}>{item.title}</Text>
                <Text style={{ color: sub, fontSize: 11, marginTop: 1 }} numberOfLines={1}>{item.artist}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 4 }}>
                  {effectiveRating(item) > 0 && <VolumeBadge rating={effectiveRating(item)} tint={tint} isDark={themeColors?.isDark ?? true} />}
                  {onReviewPress && <FontAwesome name="quote-left" size={10} color={tint} />}
                </View>
              </Pressable>
            )}
          />
        </View>
      </View>
    </Modal>
  );
}

// ─── Volume badge ─────────────────────────────────────────────────────────────

function VolumeBadge({ rating, tint = ACCENT, isDark = true }: { rating: number; tint?: string; isDark?: boolean }) {
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
      <FontAwesome name="volume-up" size={9} color={tint} />
      <VolumeBars rating={rating} activeColor={tint} inactiveColor={inactive} />
      <Text style={{ color: tint, fontSize: 10, fontWeight: '700' }}>{rating}</Text>
    </View>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

// Solid mix of two #rrggbb colours (t = share of `a`). Used for the
// "everything else" fill in bars and pies so it follows the theme; on the
// default dark theme it lands on the old #4a3020.
function mixHex(a: string, b: string, t: number): string {
  const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return '#' + x.map((v, i) => Math.round(v * t + y[i] * (1 - t)).toString(16).padStart(2, '0')).join('');
}

export default function MonthInReviewScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proLoaded, proTheme: ownProTheme, showPaywall } = usePro();
  const cardColors = useOwnCardColors();
  const [shareOpen, setShareOpen] = useState(false);
  const params = useLocalSearchParams<{ year?: string; month?: string; at?: string; userId?: string; displayName?: string; proTheme?: string }>();
  const viewedUserId = params.userId ?? null;
  // Only gate your own recap. Another user's is already their content to share,
  // and proLoaded keeps the lock off a subscriber while Pro status resolves.
  const recapLocked = !viewedUserId && proLoaded && !isPro;
  const activeThemeKey = viewedUserId
    ? (params.proTheme || 'default')
    : (isPro ? ownProTheme : 'default');
  const colors = (activeThemeKey && activeThemeKey !== 'default')
    ? themeToColors(getProTheme(activeThemeKey))
    : Colors[colorScheme ?? 'dark'];
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { loggedAlbums: ownAlbums, isLoaded: ownLoaded, updateDurations } = useAlbums();

  // Fetch other user's albums if viewing someone else
  const [otherAlbums, setOtherAlbums] = useState<LoggedAlbum[]>([]);
  const [otherLoaded, setOtherLoaded] = useState(false);
  useEffect(() => {
    if (!viewedUserId) return;
    setOtherLoaded(false);
    // re_listens comes along because a re-listen replaces the user's score while
    // user_albums.rating stays frozen at the first listen — without it every
    // average and breakdown below counts the stale original.
    // Paged — a single select stops at 1000 rows and cut big libraries short.
    Promise.all([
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
      ),
      fetchAllRows<any>(
        (from, to) => supabase
          .from('re_listens')
          .select('spotify_id, rating, listened_at')
          .eq('user_id', viewedUserId)
          .order('listened_at', { ascending: true })
          .order('spotify_id')
          .range(from, to),
        20,
      ),
    ])
      .then(([data, reListens]) => {
        const lastRatingById = new Map<string, number>();
        for (const r of (reListens ?? []) as any[]) {
          if ((r.rating ?? 0) > 0) lastRatingById.set(r.spotify_id, r.rating);
        }
        setOtherAlbums((data ?? []).map((r: any) => ({
          id: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '',
          year: r.year ?? 0, rating: r.rating ?? 0,
          lastRating: lastRatingById.get(r.spotify_id),
          dateLogged: r.listened_at ?? new Date().toISOString(),
          artworkUrl: r.artwork_url ?? undefined, coverColor: '#2E2018',
          durationMs: r.duration_ms ?? undefined, genreTags: r.genre_tags ?? [],
          reListenCount: r.re_listen_count ?? 0, isRelistened: r.is_relistened ?? false,
          review: r.review ?? undefined,
        })));
        setOtherLoaded(true);
      });
  }, [viewedUserId]);

  const loggedAlbums = viewedUserId ? otherAlbums : ownAlbums;

  // Fill albums with no saved duration so Hours isn't undercounted — same as
  // My Stats. Ours are written back; another user's stay in memory (RLS).
  // Hours shows "…" meanwhile (max 5s) instead of a low number that jumps.
  const libraryLoaded = viewedUserId ? otherLoaded : ownLoaded;
  const durationsHydratedFor = useRef<string | null>(null);
  const [hoursPending, setHoursPending] = useState(false);
  useEffect(() => {
    if (!libraryLoaded) return;
    const key = viewedUserId ?? 'me';
    if (durationsHydratedFor.current === key) return;
    durationsHydratedFor.current = key;
    const missing = loggedAlbums
      .filter(a => !a.durationMs && (/^\d+$/.test(a.id) || a.id.startsWith('lst-')))
      .map(a => a.id);
    if (missing.length === 0) return;
    let cancelled = false;
    setHoursPending(true);
    const giveUp = setTimeout(() => setHoursPending(false), 5000);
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
  }, [libraryLoaded, viewedUserId]);

  const { width: screenWidth } = useWindowDimensions();
  const cardBg = colors.surface;
  const cardBorder = colors.border;
  const tint = colors.tint;
  const txt = colors.text;
  const sub = colors.subtext;
  const muted = colors.textMuted;
  const mutedFill = mixHex(colors.textMuted, colors.surface, 0.45);

  // Build months with data
  const monthsWithData = (() => {
    const seen = new Set<string>();
    const list: { year: number; month: number }[] = [];
    for (const a of loggedAlbums) {
      const d = new Date(a.dateLogged);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      if (!seen.has(key)) { seen.add(key); list.push({ year: d.getFullYear(), month: d.getMonth() }); }
    }
    return list.sort((a, b) => b.year !== a.year ? b.year - a.year : b.month - a.month);
  })();

  const defaultMonth = monthsWithData[0] ?? { year: new Date().getFullYear(), month: new Date().getMonth() };
  const initYear  = params.year  ? parseInt(params.year)  : defaultMonth.year;
  const initMonth = params.month !== undefined ? parseInt(params.month) : defaultMonth.month;

  const [selectedYear,  setSelectedYear]  = useState(initYear);
  const [selectedMonth, setSelectedMonth] = useState(initMonth);
  // useState only reads the params once. When this screen is already open and
  // gets pushed again (the recap notification tapped while Monthly Stats sits
  // on another month), follow the new params, or "Your October is ready"
  // opened on whatever month was left showing. `at` changes on every
  // notification tap, so even a repeat of the same month re-applies.
  const pageRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (params.year) setSelectedYear(parseInt(params.year));
    if (params.month !== undefined) setSelectedMonth(parseInt(params.month));
    // A reused screen keeps its scroll; open the month at its hero.
    pageRef.current?.scrollTo({ y: 0, animated: false });
  }, [params.year, params.month, params.at]);
  const [highestRatedView, setHighestRatedView] = useState<'thisYear' | 'previous'>('thisYear');
  const [artistView, setArtistView] = useState<'listend' | 'rated'>('listend');
  // Top Artists starts at two rows; each "See more" adds three. Resets on a new month.
  const [artistsShown, setArtistsShown] = useState(ARTISTS_SHOWN);
  useEffect(() => { setArtistsShown(ARTISTS_SHOWN); }, [selectedYear, selectedMonth]);
  // Artist photos are one lookup each, so only fetch the ones on screen.
  const requestedArtists = useRef(new Set<string>());
  const [modal, setModal] = useState<{ title: string; albums: LoggedAlbum[] } | null>(null);
  const [reviewAlbum, setReviewAlbum] = useState<LoggedAlbum | null>(null);
  const [ownUserId, setOwnUserId] = useState<string | null>(null);
  const [ownUsername, setOwnUsername] = useState('');
  const [ownDisplayName, setOwnDisplayName] = useState('');
  const [ownAvatarUrl, setOwnAvatarUrl] = useState<string | null>(null);
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});

  const monthAlbums = loggedAlbums.filter(a => {
    const d = new Date(a.dateLogged);
    return d.getFullYear() === selectedYear && d.getMonth() === selectedMonth;
  });

  const stats = computeMonthStats(monthAlbums, selectedYear);

  // Fetch artist images
  useEffect(() => {
    const limit = artistsShown;
    const allArtists = [...stats.topArtists.slice(0, limit), ...stats.topArtistsByRating.slice(0, limit)];
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    const names = [...new Set(allArtists.map(a => a.artist))].filter(n => !requestedArtists.current.has(n));
    if (names.length === 0) return;
    names.forEach(n => requestedArtists.current.add(n));
    Promise.allSettled(
      names.map(name =>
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
  }, [selectedYear, selectedMonth, loggedAlbums.length, artistsShown]);
  const maxArtist = stats.topArtists[0]?.count ?? 1;

  useEffect(() => {
    if (viewedUserId) return;
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session?.user?.id) return;
      setOwnUserId(session.user.id);
      const { data } = await supabase.from('profiles').select('username, display_name, avatar_url').eq('id', session.user.id).single();
      if (data?.username) setOwnUsername(data.username);
      setOwnDisplayName((data as any)?.display_name ?? '');
      if (data?.avatar_url) setOwnAvatarUrl(data.avatar_url);
    });
  }, [viewedUserId]);

  function goToAlbum(a: LoggedAlbum) {
    router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year), artworkUrl: a.artworkUrl ?? '' } } as any);
  }

  return (
    <>
      <Stack.Screen options={{
        title: viewedUserId && params.displayName ? `${params.displayName}'s Monthly Stats` : 'Monthly Stats',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerRight: !viewedUserId && monthAlbums.length > 0 ? () => (
          <Pressable onPress={() => setShareOpen(true)} hitSlop={8}
            style={({ pressed }) => ({ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
            <ShareIcon size={21} color={colors.tint} />
          </Pressable>
        ) : undefined,
      }} />

      {/* Free: the teaser card (covers, count, top artist). Pro: the full card. */}
      <ShareCardSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        kind="month"
        images={periodCardImages(monthAlbums, isPro)}
        renderCard={handle => (
          <PeriodCard
            title={`My ${MONTH_NAMES[selectedMonth]}${selectedYear !== new Date().getFullYear() ? ` ${selectedYear}` : ''}`}
            albums={monthAlbums} full={isPro} colors={cardColors} handle={handle} />
        )}
        note={isPro ? undefined : {
          text: 'Pro adds your hours, average rating and top album to the card.',
          action: 'See Pro',
          onPress: () => { setShareOpen(false); setTimeout(() => showPaywall('month_in_review_share'), 400); },
        }}
      />

      <AlbumListModal
        title={modal?.title ?? null}
        albums={modal?.albums ?? []}
        onClose={() => setModal(null)}
        onAlbumPress={a => { setModal(null); setTimeout(() => goToAlbum(a), 300); }}
        onReviewPress={modal?.title?.includes('Review') ? a => { setModal(null); setReviewAlbum(a); } : undefined}
        themeColors={colors}
      />

      {reviewAlbum && (
        <AlbumReviewModal
          album={reviewAlbum}
          reviewUserId={viewedUserId ?? ownUserId ?? ''}
          username={viewedUserId ? (params.displayName ?? '') : ownUsername}
          displayName={viewedUserId ? (params.displayName ?? '') : ownDisplayName}
          avatarUrl={viewedUserId ? null : ownAvatarUrl}
          onClose={() => setReviewAlbum(null)}
          onAlbumPress={() => { setReviewAlbum(null); setTimeout(() => goToAlbum(reviewAlbum), 300); }}
          isDark={colors.isDark}
          colors={colors}
        />
      )}

      <ScrollView
        ref={pageRef}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + 48, gap: 16 }}
        showsVerticalScrollIndicator={false}>

        {viewedUserId && !otherLoaded ? (
          <View style={{ alignItems: 'center', paddingVertical: 60 }}>
            <Text style={{ color: sub, fontSize: 15 }}>Loading...</Text>
          </View>
        ) : monthsWithData.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 60 }}>
            <Text style={{ color: sub, fontSize: 15 }}>No listening history yet.</Text>
          </View>
        ) : (
          <>
            {/* Month picker */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {monthsWithData.map(({ year, month }) => {
                const isSelected = year === selectedYear && month === selectedMonth;
                return (
                  <Pressable
                    key={`${year}-${month}`}
                    onPress={() => { setSelectedYear(year); setSelectedMonth(month); }}
                    style={{
                      paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20,
                      backgroundColor: isSelected ? tint : cardBg,
                      borderWidth: StyleSheet.hairlineWidth,
                      borderColor: isSelected ? tint : cardBorder,
                    }}>
                    <Text style={{ color: isSelected ? textOn(tint) : sub, fontSize: 13, fontWeight: '700' }}>
                      {MONTH_NAMES[month].slice(0, 3)} {year}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            {monthAlbums.length === 0 ? (
              <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                <Text style={{ color: sub, fontSize: 15 }}>
                  No albums logged in {MONTH_NAMES[selectedMonth]} {selectedYear}.
                </Text>
              </View>
            ) : (
              <>
                {/* ── Hero ── */}
                <ReviewHero
                  label={`${MONTH_NAMES[selectedMonth]} ${selectedYear}`}
                  albums={monthAlbums}
                  previousCount={loggedAlbums.filter(a => {
                    const d = new Date(a.dateLogged);
                    const prev = new Date(selectedYear, selectedMonth - 1, 1);
                    return d.getFullYear() === prev.getFullYear() && d.getMonth() === prev.getMonth();
                  }).length}
                  previousLabel={MONTH_NAMES[(selectedMonth + 11) % 12]}
                  onPress={monthAlbums.length > 0 ? () => setModal({ title: `${MONTH_NAMES[selectedMonth]} Albums`, albums: monthAlbums }) : undefined}
                  cardBg={cardBg}
                  cardBorder={cardBorder}
                  tint={tint}
                  subtextColor={sub}
                  mutedColor={muted}
                />

                {/* ── Headline stats as tiles (the hero has the album count) ── */}
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <StatTile icon="headphones" value={hoursPending ? '…' : (stats.hours || '—')} unit=" hrs" label="Listening"
                    tint={tint} textColor={txt} subtextColor={sub} bg={cardBg} border={cardBorder} />
                  <StatTile icon="users" value={stats.artistCount || '—'} label="Artists"
                    tint={tint} textColor={txt} subtextColor={sub} bg={cardBg} border={cardBorder} />
                  <StatTile icon="pencil" value={stats.reviewCount || '—'} label="Reviews"
                    onPress={stats.reviewCount > 0 ? () => setModal({ title: `${MONTH_NAMES[selectedMonth]} Reviews`, albums: monthAlbums.filter(a => a.review && a.review.trim().length > 0) }) : undefined}
                    tint={tint} textColor={txt} subtextColor={sub} bg={cardBg} border={cardBorder} />
                </View>

                {!viewedUserId && (
                  <Pressable
                    onPress={() => setShareOpen(true)}
                    style={({ pressed }) => ({
                      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                      borderWidth: 1.5, borderColor: tint, borderRadius: 14, paddingVertical: 13,
                      opacity: pressed ? 0.7 : 1,
                    })}>
                    <ShareIcon size={18} color={tint} />
                    <Text style={{ color: tint, fontSize: 15.5, fontWeight: '800' }}>Share your {MONTH_NAMES[selectedMonth]}</Text>
                  </Pressable>
                )}

                {/* Everything past the hero and the stats strip is Pro. Free users
                    still get those two cards with their real numbers, so the push
                    notification that opens this screen isn't a bare paywall. */}
                <ProLockedSection
                  source="month_in_review"
                  locked={recapLocked}
                  colors={{ background: colors.background, text: txt, subtext: sub }}
                  albums={monthAlbums}
                  title="8 more sections inside"
                  sub="Your most active day, highest rated, decades, top artists, top genres, your writing, songs and how you rated everything.">

                {/* ── Day of Week ── */}
                <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <Text style={[st.label, { color: muted }]}>MOST ACTIVE DAY</Text>
                  {(() => {
                    const buckets: ActivityBucket[] = DOW_LABELS.map((label, i) => ({
                      label,
                      albums: monthAlbums.filter(a => (new Date(a.dateLogged).getDay() + 6) % 7 === i),
                    }));
                    const peaks = peakIndexes(buckets);
                    const peakCount = peaks.length > 0 ? buckets[peaks[0]].albums.length : 0;
                    const weekend = peaks.length === 2 && peaks[0] === 5 && peaks[1] === 6;
                    const names = peaks.map(i => DOW_LABELS[i]);
                    const headline = weekend ? 'Weekends are for listening'
                      : peaks.length === 1 ? `${DOW_FULL[peaks[0]]}s are ${viewedUserId ? 'their' : 'your'} listening day`
                      : `Most listening on ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
                    const subline = peaks.length === 1
                      ? `${peakCount} of ${monthAlbums.length} albums`
                      : `${peakCount} album${peakCount === 1 ? '' : 's'} each`;
                    return (
                      <ActivityChart
                        buckets={buckets}
                        headline={headline}
                        subline={subline}
                        onBarPress={i => setModal({ title: `${DOW_FULL[i]}s in ${MONTH_NAMES[selectedMonth]}`, albums: buckets[i].albums })}
                        tint={tint}
                        textColor={txt}
                        subtextColor={sub}
                        faintColor={mutedFill}
                      />
                    );
                  })()}
                </View>

                {/* ── Highest Rated ── */}
                {(stats.highestRatedThisYear.length > 0 || stats.highestRatedPrevious.length > 0) && (
                  <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                      <Text style={[st.label, { color: muted, flexShrink: 1, marginRight: 10 }]}>HIGHEST RATED</Text>
                      <View style={{ flexDirection: 'row', backgroundColor: cardBorder, borderRadius: 8, padding: 2 }}>
                        {(['thisYear', 'previous'] as const).map(v => (
                          <Pressable
                            key={v}
                            style={[{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 7 }, highestRatedView === v && { backgroundColor: tint }]}
                            onPress={() => setHighestRatedView(v)}>
                            <Text style={[{ color: sub, fontSize: 12, fontWeight: '600' }, highestRatedView === v && { color: textOn(tint), fontWeight: '700' }]}>
                              {v === 'thisYear' ? String(selectedYear) : 'Previous'}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                    {(() => {
                      const list = highestRatedView === 'thisYear' ? stats.highestRatedThisYear : stats.highestRatedPrevious;
                      if (list.length === 0) {
                        return (
                          <Text style={{ color: sub, fontSize: 13, textAlign: 'center', paddingVertical: 12 }}>
                            {highestRatedView === 'thisYear' ? `No rated ${selectedYear} releases this month.` : 'No rated albums from previous years this month.'}
                          </Text>
                        );
                      }
                      return (
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
                          {list.map(album => (
                            <Pressable key={album.id + album.dateLogged} onPress={() => goToAlbum(album)}
                              style={({ pressed }) => ({ width: 90, opacity: pressed ? 0.7 : 1 })}>
                              {album.artworkUrl
                                ? <ExpoImage source={{ uri: album.artworkUrl }} style={{ width: 90, height: 90, borderRadius: 8 }} contentFit="cover" cachePolicy="disk" />
                                : <View style={{ width: 90, height: 90, borderRadius: 8, backgroundColor: CARD_BG, alignItems: 'center', justifyContent: 'center' }}>
                                    <FontAwesome name="music" size={28} color={SUBTEXT} />
                                  </View>}
                              <VolumeBadge rating={effectiveRating(album)} tint={tint} isDark={colors.isDark} />
                              <Text style={{ color: txt, fontSize: 11, fontWeight: '600', marginTop: 4 }} numberOfLines={1}>{album.title}</Text>
                              <Text style={{ color: sub, fontSize: 10, marginTop: 1 }} numberOfLines={1}>{album.artist}</Text>
                              <Text style={{ color: muted, fontSize: 10, marginTop: 1 }}>{album.year}</Text>
                            </Pressable>
                          ))}
                        </ScrollView>
                      );
                    })()}
                  </View>
                )}

                {/* ── Decades: when the month's albums came out ── */}
                {monthAlbums.some(a => a.year) && (
                  <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <Text style={[st.label, { color: muted, marginBottom: 14 }]}>BY RELEASE YEAR</Text>
                    <ReleaseYearChart
                      albums={monthAlbums}
                      onShowAlbums={(title, albums) => setModal({ title, albums })}
                      livesIn={`${viewedUserId ? 'Their' : 'Your'} ${MONTH_NAMES[selectedMonth]} lived`}
                      tint={tint}
                      textColor={txt}
                      subtextColor={sub}
                      borderColor={cardBorder}
                    />
                  </View>
                )}

                {/* ── Rating Breakdown ── */}
                {(() => {
                  const rated = monthAlbums.filter(a => effectiveRating(a) > 0);
                  if (rated.length === 0) return null;
                  const avg = rated.reduce((n, a) => n + effectiveRating(a), 0) / rated.length;
                  return (
                    <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                        <Text style={[st.label, { color: muted }]}>RATING BREAKDOWN</Text>
                        <Text style={{ color: txt, fontSize: 15, fontWeight: '700' }}>{avg.toFixed(1)} avg</Text>
                      </View>
                      <RatingChart
                        albums={rated.map(a => ({ id: a.id, title: a.title, artist: a.artist, artworkUrl: a.artworkUrl, year: a.year, rating: effectiveRating(a), listenedAt: a.dateLogged, album: a }))}
                        whose={viewedUserId ? 'their' : 'your'}
                        period={MONTH_NAMES[selectedMonth]}
                        onAlbumPress={r => goToAlbum(r.album)}
                        colors={{ text: txt, subtext: sub, tint, border: cardBorder }}
                      />
                    </View>
                  );
                })()}

                {/* ── Top Artists ── */}
                {(stats.topArtists.length > 0 || stats.topArtistsByRating.length > 0) && (
                  <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                      <Text style={[st.label, { color: muted, flexShrink: 1, marginRight: 10 }]}>TOP ARTISTS</Text>
                      <View style={{ flexDirection: 'row', backgroundColor: cardBorder, borderRadius: 8, padding: 2 }}>
                        {(['listend', 'rated'] as const).map(v => (
                          <Pressable
                            key={v}
                            style={[{ paddingHorizontal: 12, paddingVertical: 5, borderRadius: 7 }, artistView === v && { backgroundColor: tint }]}
                            onPress={() => setArtistView(v)}>
                            <Text style={[{ color: sub, fontSize: 12, fontWeight: '600' }, artistView === v && { color: textOn(tint), fontWeight: '700' }]}>
                              {v === 'listend' ? 'Most Listend' : 'Highest Rated'}
                            </Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                    {(() => {
                      const activeList = artistView === 'listend' ? stats.topArtists : stats.topArtistsByRating;
                      if (activeList.length === 0) {
                        return (
                          <Text style={{ color: sub, fontSize: 13, textAlign: 'center', paddingVertical: 12 }}>
                            Not enough rated data yet.
                          </Text>
                        );
                      }
                      const GAP = 10;
                      const cardW = Math.floor((screenWidth - 40 - 36 - GAP * 2) / 3);
                      const imgSize = cardW - 20;
                      const rows: typeof activeList[] = [];
                      const shown = activeList.slice(0, artistsShown);
                      for (let i = 0; i < shown.length; i += 3) rows.push(shown.slice(i, i + 3));
                      return (
                        <View style={{ gap: 16 }}>
                          {rows.map((row, ri) => (
                            <View key={ri} style={{ flexDirection: 'row', gap: GAP }}>
                              {row.map(({ artist, count, avg }) => {
                                const imgUrl = artistImages[artist];
                                const initial = artist.trim().charAt(0).toUpperCase();
                                const bgColor = INITIAL_COLORS[artist.charCodeAt(0) % INITIAL_COLORS.length];
                                const sublabel = artistView === 'rated' && avg !== null
                                  ? `avg ${(avg as number).toFixed(1)}`
                                  : `${count} album${count !== 1 ? 's' : ''}`;
                                return (
                                  <Pressable
                                    key={artist}
                                    onPress={() => setModal({ title: artist, albums: monthAlbums.filter(a => a.artist === artist) })}
                                    style={({ pressed }) => ({ width: cardW, alignItems: 'center', gap: 6, opacity: pressed ? 0.7 : 1 })}>
                                    {imgUrl
                                      ? <ExpoImage source={{ uri: imgUrl }} style={{ width: imgSize, height: imgSize, borderRadius: imgSize / 2 }} contentFit="cover" cachePolicy="disk" />
                                      : <View style={{ width: imgSize, height: imgSize, borderRadius: imgSize / 2, backgroundColor: bgColor, alignItems: 'center', justifyContent: 'center' }}>
                                          <Text style={{ color: '#f5e6c8', fontSize: imgSize * 0.38, fontWeight: '700' }}>{initial}</Text>
                                        </View>}
                                    <Text style={{ color: txt, fontSize: 12, fontWeight: '600', textAlign: 'center' }} numberOfLines={2}>{artist}</Text>
                                    <Text style={{ color: sub, fontSize: 11, fontWeight: '500', textAlign: 'center' }}>{sublabel}</Text>
                                  </Pressable>
                                );
                              })}
                            </View>
                          ))}
                          {activeList.length > ARTISTS_SHOWN && (
                            <Pressable
                              onPress={() => setArtistsShown(n => (n >= activeList.length ? ARTISTS_SHOWN : n + ARTISTS_MORE))}
                              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 4, opacity: pressed ? 0.6 : 1 })}>
                              <Text style={{ color: tint, fontSize: 13, fontWeight: '700' }}>
                                {artistsShown >= activeList.length ? 'Show fewer' : `See more · ${activeList.length - artistsShown} left`}
                              </Text>
                              <FontAwesome name={artistsShown >= activeList.length ? 'chevron-up' : 'chevron-down'} size={11} color={tint} />
                            </Pressable>
                          )}
                        </View>
                      );
                    })()}
                  </View>
                )}

                {/* ── Genres ── */}
                {stats.topGenres.length > 0 && (
                  <GenresCard
                    albums={monthAlbums}
                    onShowAlbums={(title, albums) => setModal({ title, albums })}
                    colors={{ tint, text: txt, subtext: sub, muted, cardBg, cardBorder, toggleBg: cardBorder }}
                  />
                )}

                {/* ── Writing: trimmed — a month is a handful of reviews ── */}
                <WriterStatsCard
                  userId={viewedUserId}
                  albums={loggedAlbums}
                  colors={colors}
                  within={d => d.getFullYear() === selectedYear && d.getMonth() === selectedMonth}
                  period={`in ${MONTH_NAMES[selectedMonth]}`}
                  compact
                  minReviews={2}
                  onAlbumPress={goToAlbum}
                />

                {/* ── Songs logged in this period ── */}
                <SongStatsCard
                  userId={viewedUserId}
                  albums={loggedAlbums}
                  colors={colors}
                  within={d => d.getFullYear() === selectedYear && d.getMonth() === selectedMonth}
                  minSongs={3}
                  onSongPress={song => openSongPage(router, { id: song.songId, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, albumId: song.albumId, albumTitle: song.albumTitle, durationMs: song.durationMs })}
                />

                {/* ── First album of the month ── */}
                {stats.firstAlbum && (
                  <Pressable
                    onPress={() => goToAlbum(stats.firstAlbum!)}
                    style={({ pressed }) => [st.card, { backgroundColor: cardBg, borderColor: cardBorder, flexDirection: 'row', gap: 14, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}>
                    {stats.firstAlbum.artworkUrl
                      ? <ExpoImage source={{ uri: stats.firstAlbum.artworkUrl }} style={{ width: 64, height: 64, borderRadius: 8 }} contentFit="cover" />
                      : <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: CARD_BG, alignItems: 'center', justifyContent: 'center' }}><FontAwesome name="music" size={24} color={SUBTEXT} /></View>}
                    <View style={{ flex: 1 }}>
                      <Text style={[st.label, { color: muted, marginBottom: 6 }]}>FIRST ALBUM THIS MONTH</Text>
                      <Text style={{ color: txt, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{stats.firstAlbum.title}</Text>
                      <Text style={{ color: sub, fontSize: 13 }} numberOfLines={1}>{stats.firstAlbum.artist}</Text>
                    </View>
                    {effectiveRating(stats.firstAlbum) > 0 && (
                      <Text style={{ color: tint, fontSize: 22, fontWeight: '800' }}>{effectiveRating(stats.firstAlbum)}</Text>
                    )}
                  </Pressable>
                )}

                {/* ── Last album of the month ── */}
                {stats.lastAlbum && (
                  <Pressable
                    onPress={() => goToAlbum(stats.lastAlbum!)}
                    style={({ pressed }) => [st.card, { backgroundColor: cardBg, borderColor: cardBorder, flexDirection: 'row', gap: 14, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}>
                    {stats.lastAlbum.artworkUrl
                      ? <ExpoImage source={{ uri: stats.lastAlbum.artworkUrl }} style={{ width: 64, height: 64, borderRadius: 8 }} contentFit="cover" />
                      : <View style={{ width: 64, height: 64, borderRadius: 8, backgroundColor: CARD_BG, alignItems: 'center', justifyContent: 'center' }}><FontAwesome name="music" size={24} color={SUBTEXT} /></View>}
                    <View style={{ flex: 1 }}>
                      <Text style={[st.label, { color: muted, marginBottom: 6 }]}>LAST ALBUM THIS MONTH</Text>
                      <Text style={{ color: txt, fontSize: 15, fontWeight: '700' }} numberOfLines={1}>{stats.lastAlbum.title}</Text>
                      <Text style={{ color: sub, fontSize: 13 }} numberOfLines={1}>{stats.lastAlbum.artist}</Text>
                    </View>
                    {effectiveRating(stats.lastAlbum) > 0 && (
                      <Text style={{ color: tint, fontSize: 22, fontWeight: '800' }}>{effectiveRating(stats.lastAlbum)}</Text>
                    )}
                  </Pressable>
                )}

                {/* ── All albums ── */}
                <View style={[st.card, { backgroundColor: cardBg, borderColor: cardBorder }]}>
                  <Text style={[st.label, { color: muted }]}>ALL {monthAlbums.length} ALBUMS</Text>
                  <View style={{ marginTop: 12, gap: 0 }}>
                    {monthAlbums
                      .slice()
                      .sort((a, b) => new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime())
                      .map((album, index) => (
                        <Pressable
                          key={album.id + album.dateLogged}
                          onPress={() => goToAlbum(album)}
                          style={({ pressed }) => ({
                            flexDirection: 'row', alignItems: 'center', gap: 12,
                            paddingVertical: 10,
                            borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                            borderTopColor: cardBorder,
                            opacity: pressed ? 0.7 : 1,
                          })}>
                          {album.artworkUrl
                            ? <ExpoImage source={{ uri: album.artworkUrl }} style={{ width: 44, height: 44, borderRadius: 6 }} contentFit="cover" />
                            : <View style={{ width: 44, height: 44, borderRadius: 6, backgroundColor: CARD_BG }} />}
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: txt, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>{album.title}</Text>
                            <Text style={{ color: sub, fontSize: 12 }} numberOfLines={1}>{album.artist}</Text>
                          </View>
                          {effectiveRating(album) > 0 && (
                            <Text style={{ color: tint, fontSize: 14, fontWeight: '800' }}>{effectiveRating(album)}</Text>
                          )}
                        </Pressable>
                      ))}
                  </View>
                </View>

                </ProLockedSection>
              </>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}

const st = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 18 },
  label: { fontSize: 11, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase' },
});
