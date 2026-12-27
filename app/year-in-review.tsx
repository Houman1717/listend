import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { supabase } from '@/lib/supabase';
import { effectiveRating } from '@/lib/effectiveRating';
import { useLoggedPage } from '@/hooks/useLoggedPage';
import { ProLockedSection } from '@/components/ProLockedSection';
import { ReviewHero } from '@/components/ReviewHero';
import { ReviewChapter } from '@/components/ReviewChapter';
import { AlbumListSheet } from '@/components/stats/AlbumListSheet';
import { ReviewStats } from '@/components/stats/HabitsStats';
import { OverviewNumbers } from '@/components/stats/OverviewStats';
import { ActivityCard, HighestRated, MostRelistened, PeriodAverage, YearMarks, YearSplits, peakIndexes, type ActivityBucket, type YearMark } from '@/components/stats/PeriodStats';
import { RatingsCard } from '@/components/stats/RatingsStats';
import { SongStats } from '@/components/stats/SongStats';
import { DecadesCard, GenreTiles, TopArtists } from '@/components/stats/TasteStats';
import { plural } from '@/components/stats/StatsKit';
import { MAIN_GENRES } from '@/lib/genres';
import { hasReview } from '@/lib/albumReview';
import { openSongPage } from '@/lib/openSong';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { useOwnCardColors } from '@/components/share/ShareCards';
import { yearSlides } from '@/components/share/YearCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { textOn } from '@/lib/coverColor';
import { countRatings } from '@/lib/volume';

// Top artists, then this many more per "See more".
const ARTISTS_SHOWN = 6;
const ARTISTS_MORE  = 9;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ─── Data helpers ──────────────────────────────────────────────────────────────

function computeYearStats(albums: LoggedAlbum[]) {
  const sorted = [...albums].sort(
    (a, b) => new Date(a.dateLogged).getTime() - new Date(b.dateLogged).getTime(),
  );

  const rated = albums.filter(a => effectiveRating(a) > 0);
  const avgRating = rated.length > 0
    ? (rated.reduce((s, a) => s + effectiveRating(a), 0) / rated.length).toFixed(1)
    : '—';
  const totalMs = albums.reduce((s, a) => s + (a.durationMs ?? 0), 0);
  const hours = totalMs > 0 ? Math.round(totalMs / 3_600_000) : 0;
  // `lastReview ?? review` — the Reviews screen and the Writing card both read
  // it this way, so an album whose only review came from a re-listen counts.
  const reviewCount = albums.filter(a => hasReview(a)).length;

  // Monthly counts
  const monthlyCounts: number[] = Array(12).fill(0);
  for (const a of albums) {
    const d = new Date(a.dateLogged);
    monthlyCounts[d.getMonth()]++;
    // JS: 0=Sun … 6=Sat → remap to Mon=0 … Sun=6
  }

  // Milestones
  const firstAlbum = sorted[0] ?? null;
  const lastAlbum = sorted[sorted.length - 1] ?? null;
  const album10 = sorted[9] ?? null;
  const album25 = sorted[24] ?? null;
  const album50 = sorted[49] ?? null;
  const album100 = sorted[99] ?? null;

  // Highest rated (top 12, deduplicated by id)
  const seen = new Set<string>();
  const highestRated = [...rated]
    .sort((a, b) => effectiveRating(b) - effectiveRating(a) || new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime())
    .filter(a => {
      if (seen.has(a.id)) return false;
      seen.add(a.id);
      return true;
    })
    .slice(0, 12);

  // New releases vs older (album.year === selectedYear)
  // We pass the year in separately
  const relistens = albums.filter(a => a.isRelistened).length;
  const firstListens = albums.length - relistens;

  // Most re-listened albums this year (only those flagged as re-listens)
  const mostRelistened = albums
    .filter(a => a.isRelistened && (a.reListenCount ?? 0) > 0)
    .sort((a, b) => (b.reListenCount ?? 0) - (a.reListenCount ?? 0))
    .slice(0, 10);

  // Rating distribution
  const ratingDist = countRatings(albums.map(effectiveRating)).map((count, i) => ({ rating: i + 1, count }));

  // Top artists by count
  const artistCountMap = new Map<string, number>();
  const artistRatingMap = new Map<string, number[]>();
  for (const a of albums) {
    artistCountMap.set(a.artist, (artistCountMap.get(a.artist) ?? 0) + 1);
    if (effectiveRating(a) > 0) {
      if (!artistRatingMap.has(a.artist)) artistRatingMap.set(a.artist, []);
      artistRatingMap.get(a.artist)!.push(effectiveRating(a));
    }
  }
  const topArtistsByCount = [...artistCountMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([artist, count]) => ({ artist, count }));
  const topArtistsByRating = [...artistRatingMap.entries()]
    .filter(([, ratings]) => ratings.length >= 2)
    .map(([artist, ratings]) => ({
      artist,
      count: artistCountMap.get(artist) ?? 0,
      avg: ratings.reduce((s, r) => s + r, 0) / ratings.length,
    }))
    .sort((a, b) => b.avg - a.avg || b.count - a.count);

  // Top genres
  const genreCountMap = new Map<string, number>();
  for (const a of albums) {
    const g = (a.genreTags ?? []).find(t => MAIN_GENRES.has(t));
    if (g) genreCountMap.set(g, (genreCountMap.get(g) ?? 0) + 1);
  }
  const topGenres = [...genreCountMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, count]) => ({ genre, count }));

  return {
    avgRating, hours, reviewCount, monthlyCounts,
    firstAlbum, lastAlbum, album10, album25, album50, album100,
    highestRated, relistens, firstListens, mostRelistened,
    ratingDist, topArtistsByCount, topArtistsByRating, topGenres,
  };
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function YearInReviewScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proLoaded, proTheme: ownProTheme, showPaywall } = usePro();
  const cardColors = useOwnCardColors();
  const [shareOpen, setShareOpen] = useState(false);
  const params = useLocalSearchParams<{ userId?: string; displayName?: string; proTheme?: string; year?: string; share?: string }>();
  const viewedUserId = params.userId ?? null;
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

  const cardBg = colors.surface;
  const tint = colors.tint;
  const txt = colors.text;
  const sub = colors.subtext;

  // ── Year list ──
  const availYears = [...new Set(loggedAlbums.map(a => new Date(a.dateLogged).getFullYear()))]
    .filter(y => y > 2000)
    .sort((a, b) => b - a);

  // ?year= from the Home card: in early January it opens last year, not the new one.
  const [selectedYear, setSelectedYear] = useState<number>(
    Number(params.year) > 2000 ? Number(params.year) : (availYears[0] ?? new Date().getFullYear()));
  const [artistView, setArtistView] = useState<'listend' | 'rated'>('listend');
  // Top Artists starts at two rows; each "See more" adds three. Resets on a new year.
  const [artistsShown, setArtistsShown] = useState(ARTISTS_SHOWN);
  useEffect(() => { setArtistsShown(ARTISTS_SHOWN); }, [selectedYear]);
  // Artist photos are one lookup each, so only fetch the ones on screen.
  const requestedArtists = useRef(new Set<string>());
  const [modal, setModal] = useState<{ title: string; albums: LoggedAlbum[]; onTitlePress?: () => void } | null>(null);
  const [artistImages, setArtistImages] = useState<Record<string, string>>({});

  const yearAlbums = loggedAlbums.filter(a => new Date(a.dateLogged).getFullYear() === selectedYear);
  const stats = computeYearStats(yearAlbums);

  // ?share=1 (the Home card): open straight onto the story slides. Closing
  // them leaves you on the screen, hero first.
  const autoShared = useRef(false);
  useEffect(() => {
    if (params.share !== '1' || viewedUserId || autoShared.current || !libraryLoaded || yearAlbums.length === 0) return;
    autoShared.current = true;
    const t = setTimeout(() => setShareOpen(true), 350);   // after the push animation
    return () => clearTimeout(t);
  }, [params.share, viewedUserId, libraryLoaded, yearAlbums.length]);

  // Fetch artist images — same /search?type=artist call as all-time stats
  useEffect(() => {
    if (yearAlbums.length === 0) return;
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    const limit = artistsShown;
    const allNames = [...new Set([
      ...stats.topArtistsByCount.slice(0, limit).map(a => a.artist),
      ...stats.topArtistsByRating.slice(0, limit).map(a => a.artist),
    ])].filter(n => !requestedArtists.current.has(n));
    if (allNames.length === 0) return;
    allNames.forEach(n => requestedArtists.current.add(n));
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
  }, [selectedYear, loggedAlbums.length, artistsShown]);

  // All-time avg
  const allRated = loggedAlbums.filter(a => effectiveRating(a) > 0);
  const allTimeAvg = allRated.length > 0
    ? (allRated.reduce((s, a) => s + effectiveRating(a), 0) / allRated.length)
    : null;

  const marks: YearMark[] = [
    { album: stats.firstAlbum, label: `First of ${selectedYear}`, short: 'First' },
    { album: stats.album10, label: '10th album', short: '10th' },
    { album: stats.album25, label: '25th album', short: '25th' },
    { album: stats.album50, label: '50th album', short: '50th' },
    { album: stats.album100, label: '100th album', short: '100th' },
    { album: stats.lastAlbum !== stats.firstAlbum ? stats.lastAlbum : null, label: `Last of ${selectedYear}`, short: 'Last' },
  ].filter((m): m is YearMark => !!m.album);

  // Kept the same between renders, so the review and song sums aren't redone each time.
  const inYear = useCallback((d: Date) => d.getFullYear() === selectedYear, [selectedYear]);
  const theirs = !!viewedUserId;
  const logged = useLoggedPage(viewedUserId ?? undefined, colors);
  const showAlbums = (title: string, albums: LoggedAlbum[]) => setModal({ title, albums });
  const rated = yearAlbums.filter(a => effectiveRating(a) > 0);

  // Their rating and review of it (or yours); the album itself when there's neither.
  function goToAlbum(a: LoggedAlbum) {
    if (logged.show(a)) return;
    router.push({
      pathname: '/album-detail',
      params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year), artworkUrl: a.artworkUrl ?? '' },
    } as any);
  }

  // New releases vs older
  const newReleasesCount = yearAlbums.filter(a => a.year === selectedYear).length;
  const olderCount = yearAlbums.length - newReleasesCount;

  // Highest rated — split by release year vs previous
  const buildHighestRated = (albums: LoggedAlbum[]) => {
    const seen = new Set<string>();
    return [...albums]
      .filter(a => effectiveRating(a) > 0)
      .sort((a, b) => effectiveRating(b) - effectiveRating(a) || new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime())
      .filter(a => { if (seen.has(a.id)) return false; seen.add(a.id); return true; })
      .slice(0, 20);
  };
  const highestRatedThisYear = buildHighestRated(loggedAlbums.filter(a => a.year === selectedYear));
  const highestRatedPrevious = buildHighestRated(loggedAlbums.filter(a => a.year < selectedYear));

  const avgPerMonth = yearAlbums.length > 0
    ? (yearAlbums.length / stats.monthlyCounts.filter(c => c > 0).length).toFixed(1)
    : '0';

  return (
    <>
      <Stack.Screen options={{
        title: viewedUserId && params.displayName ? `${params.displayName}'s Year in Review` : 'Year in Review',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerRight: !viewedUserId && yearAlbums.length > 0 ? () => (
          <Pressable onPress={() => setShareOpen(true)} hitSlop={8}
            style={({ pressed }) => ({ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
            <ShareIcon size={21} color={tint} />
          </Pressable>
        ) : undefined,
      }} />

      {/* Story slides — free for everyone: every post is an advert for Listend.
          Pro only changes their colours (your profile theme). */}
      <ShareCardSheet
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        kind="year"
        slides={shareOpen ? yearSlides(yearAlbums, selectedYear, cardColors, artistImages, {
          isPro: proLoaded && isPro,
          onUnlock: () => { setShareOpen(false); setTimeout(() => showPaywall('year_in_review_milestones'), 400); },
        }) : []}
        note={!proLoaded || isPro ? undefined : {
          text: 'Unlock all-time stats, month by month and compare with friends.',
          action: 'Get Pro',
          onPress: () => { setShareOpen(false); setTimeout(() => showPaywall('year_in_review_share'), 400); },
        }}
      />

      <AlbumListSheet
        title={modal?.title ?? null}
        albums={modal?.albums ?? []}
        onClose={() => setModal(null)}
        onAlbumPress={goToAlbum}
        reviews={!!modal?.title.includes('Reviews')}
        onTitlePress={modal?.onTitlePress}
        colors={colors}
      />

      {logged.page}

      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 48, gap: 14 }}
        showsVerticalScrollIndicator={false}>

        {viewedUserId && !otherLoaded ? (
          <View style={{ alignItems: 'center', paddingVertical: 60 }}>
            <Text style={{ color: sub, fontSize: 15 }}>Loading...</Text>
          </View>
        ) : availYears.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: 60 }}>
            <Text style={{ color: sub, fontSize: 15 }}>No listening history yet.</Text>
          </View>
        ) : (
          <>
            {/* ── Year picker ── */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {availYears.map(y => (
                <Pressable
                  key={y}
                  onPress={() => setSelectedYear(y)}
                  style={{
                    paddingHorizontal: 20, paddingVertical: 10, borderRadius: 20,
                    backgroundColor: selectedYear === y ? tint : cardBg,
                  }}>
                  <Text style={{ color: selectedYear === y ? textOn(tint) : txt, fontSize: 15, fontWeight: '700' }}>{y}</Text>
                </Pressable>
              ))}
            </ScrollView>

            {yearAlbums.length === 0 ? (
              <View style={{ alignItems: 'center', paddingVertical: 40 }}>
                <Text style={{ color: sub, fontSize: 15 }}>No albums logged in {selectedYear}.</Text>
              </View>
            ) : (
              <>
                {/* ── Hero ── */}
                <ReviewHero
                  label={String(selectedYear)}
                  albums={yearAlbums}
                  previousCount={loggedAlbums.filter(a => new Date(a.dateLogged).getFullYear() === selectedYear - 1).length}
                  previousLabel={String(selectedYear - 1)}
                  onPress={yearAlbums.length > 0 ? () => setModal({ title: `${selectedYear} Albums`, albums: yearAlbums }) : undefined}
                  colors={colors}
                />

                <OverviewNumbers
                  hours={hoursPending ? '…' : (stats.hours || '—')}
                  reviews={{
                    count: stats.reviewCount,
                    sub: `${Math.round((stats.reviewCount / yearAlbums.length) * 100)}% of albums`,
                    onPress: stats.reviewCount > 0 ? () => showAlbums(`${selectedYear} Reviews`, yearAlbums.filter(hasReview)) : undefined,
                  }}
                  artistCount={stats.topArtistsByCount.length}
                  // Who came first is part of what Pro unlocks.
                  topArtists={recapLocked ? [] : stats.topArtistsByCount.map(a => a.artist)}
                  tied={stats.topArtistsByCount.length > 1 && stats.topArtistsByCount[0].count === stats.topArtistsByCount[1].count}
                  artistImages={artistImages}
                  colors={colors}
                />

                {!viewedUserId && (
                  <Pressable
                    onPress={() => setShareOpen(true)}
                    style={({ pressed }) => ({
                      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
                      backgroundColor: tint, borderRadius: 25, height: 50,
                      opacity: pressed ? 0.8 : 1,
                    })}>
                    <ShareIcon size={18} color={textOn(tint)} />
                    <Text style={{ color: textOn(tint), fontSize: 15.5, fontWeight: '800' }}>Share your {selectedYear}</Text>
                  </Pressable>
                )}

                {/* Pro from here down — the hero and stats strip stay free so the
                    year still opens on something real. */}
                <ProLockedSection
                  source="year_in_review"
                  locked={recapLocked}
                  colors={{ background: colors.background, text: txt, subtext: sub }}
                  albums={yearAlbums}
                  title="Your full year is inside"
                  sub="Monthly activity, highest rated, decades, milestones, top artists, top genres, your writing and songs.">

                <ReviewChapter title={viewedUserId ? 'Their year' : 'Your year'} color={txt}>

                {(() => {
                  const buckets: ActivityBucket[] = MONTH_NAMES.map((name, i) => ({
                    label: name[0],
                    albums: yearAlbums.filter(a => new Date(a.dateLogged).getMonth() === i),
                  }));
                  const peaks = peakIndexes(buckets);
                  const peakCount = peaks.length > 0 ? buckets[peaks[0]].albums.length : 0;
                  return (
                    <ActivityCard
                      buckets={buckets}
                      title={peaks.length === 1 ? `${MONTH_NAMES[peaks[0]]} was the biggest month`
                        : peaks.length === 2 ? `${MONTH_NAMES[peaks[0]]} and ${MONTH_NAMES[peaks[1]]} tied for biggest month`
                        : `${peaks.length} months tied for biggest`}
                      sub={peaks.length === 1
                        ? `${plural(peakCount, 'album')}, ${Math.round((peakCount / yearAlbums.length) * 100)}% of the year`
                        : `${plural(peakCount, 'album')} each`}
                      footer={`${avgPerMonth} albums a month on average. Tap a month to open it.`}
                      onBar={i => router.push({ pathname: '/month-in-review', params: { year: selectedYear, month: i, ...(viewedUserId ? { userId: viewedUserId, displayName: params.displayName ?? '', proTheme: params.proTheme ?? '' } : {}) } } as any)}
                      colors={colors}
                    />
                  );
                })()}

                <YearMarks marks={marks} onAlbumPress={goToAlbum} colors={colors} />

                <YearSplits
                  title={newReleasesCount > olderCount ? 'Mostly new releases' : newReleasesCount === olderCount ? 'Half new, half older' : 'Mostly older albums'}
                  splits={[
                    { a: newReleasesCount, aLabel: `from ${selectedYear}`, b: olderCount, bLabel: 'older' },
                    { a: stats.firstListens, aLabel: stats.firstListens === 1 ? 'first listen' : 'first listens', b: stats.relistens, bLabel: 're-listend' },
                    { a: stats.reviewCount, aLabel: 'reviewed', b: yearAlbums.length - stats.reviewCount, bLabel: 'not reviewed' },
                  ]}
                  colors={colors}
                />

                </ReviewChapter>

                <ReviewChapter title={theirs ? 'Their favourites' : 'Your favourites'} color={txt}>

                <HighestRated
                  key={selectedYear}
                  year={selectedYear}
                  released={highestRatedThisYear}
                  older={highestRatedPrevious}
                  theirs={theirs}
                  onAlbumPress={goToAlbum}
                  colors={colors}
                />
                <TopArtists
                  listend={stats.topArtistsByCount.map(a => [a.artist, a.count])}
                  listendTotal={stats.topArtistsByCount.length}
                  rated={stats.topArtistsByRating.map(a => [a.artist, a.avg])}
                  ratedTotal={stats.topArtistsByRating.length}
                  view={artistView}
                  onView={setArtistView}
                  images={artistImages}
                  onArtist={(artist, ratedOnly) => setModal({
                    title: artist,
                    albums: (ratedOnly ? rated : yearAlbums).filter(a => a.artist === artist),
                    onTitlePress: () => {
                      setModal(null);
                      setTimeout(() => router.push({ pathname: '/artist-detail', params: { name: artist } } as any), 300);
                    },
                  })}
                  shown={artistsShown}
                  onSeeAll={() => setArtistsShown(n => (n >= (artistView === 'listend' ? stats.topArtistsByCount : stats.topArtistsByRating).length ? ARTISTS_SHOWN : n + ARTISTS_MORE))}
                  theirs={theirs}
                  colors={colors}
                />
                {stats.topGenres.length > 0 && <GenreTiles first={false} albums={yearAlbums} onShowAlbums={showAlbums} colors={colors} />}
                {yearAlbums.some(a => a.year) && <DecadesCard key={`decades-${selectedYear}`} albums={yearAlbums} theirs={theirs} onShowAlbums={showAlbums} colors={colors} />}
                <MostRelistened albums={stats.mostRelistened} onAlbumPress={goToAlbum} colors={colors} />

                </ReviewChapter>

                <ReviewChapter title="Ratings, reviews and songs" color={txt}>

                {rated.length > 0 && allTimeAvg !== null && (
                  <>
                    <PeriodAverage rated={rated} allTime={allTimeAvg} period={String(selectedYear)} theirs={theirs} colors={colors} />
                    <RatingsCard rated={rated} theirs={theirs} onAlbumPress={goToAlbum} colors={colors} />
                  </>
                )}
                <ReviewStats userId={viewedUserId} albums={loggedAlbums} within={inYear} onAlbumPress={goToAlbum} colors={colors} />
                <SongStats
                  userId={viewedUserId}
                  albums={loggedAlbums}
                  within={inYear}
                  minSongs={3}
                  onSongPress={song => openSongPage(router, { id: song.songId, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, albumId: song.albumId, albumTitle: song.albumTitle, durationMs: song.durationMs })}
                  colors={colors}
                />

                </ReviewChapter>

                </ProLockedSection>
              </>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}
