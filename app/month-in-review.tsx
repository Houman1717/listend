import { useState, useEffect, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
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
import { ActivityCard, FirstAndLast, HighestRated, PeriodAlbums, PeriodAverage, peakIndexes, type ActivityBucket } from '@/components/stats/PeriodStats';
import { RatingsCard } from '@/components/stats/RatingsStats';
import { SongStats } from '@/components/stats/SongStats';
import { DecadesCard, GenreTiles, TopArtists } from '@/components/stats/TasteStats';
import { plural } from '@/components/stats/StatsKit';
import { hasReview } from '@/lib/albumReview';
import { openSongPage } from '@/lib/openSong';
import { MAIN_GENRES } from '@/lib/genres';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { PeriodCard, periodCardImages, useOwnCardColors } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { textOn } from '@/lib/coverColor';

// Top artists, then this many more per "See more".
const ARTISTS_SHOWN = 6;
const ARTISTS_MORE  = 9;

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

// ─── Screen ───────────────────────────────────────────────────────────────────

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

  const cardBg = colors.surface;
  const tint = colors.tint;
  const txt = colors.text;
  const sub = colors.subtext;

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
  const [artistView, setArtistView] = useState<'listend' | 'rated'>('listend');
  // Top Artists starts at two rows; each "See more" adds three. Resets on a new month.
  const [artistsShown, setArtistsShown] = useState(ARTISTS_SHOWN);
  useEffect(() => { setArtistsShown(ARTISTS_SHOWN); }, [selectedYear, selectedMonth]);
  // Artist photos are one lookup each, so only fetch the ones on screen.
  const requestedArtists = useRef(new Set<string>());
  const [modal, setModal] = useState<{ title: string; albums: LoggedAlbum[] } | null>(null);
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

  // Kept the same between renders, so the review and song sums aren't redone each time.
  const inMonth = useCallback(
    (d: Date) => d.getFullYear() === selectedYear && d.getMonth() === selectedMonth,
    [selectedYear, selectedMonth],
  );
  const theirs = !!viewedUserId;
  const logged = useLoggedPage(viewedUserId ?? undefined, colors);
  const monthName = MONTH_NAMES[selectedMonth];
  const showAlbums = (title: string, albums: LoggedAlbum[]) => setModal({ title, albums });
  const reviewed = monthAlbums.filter(hasReview);
  const rated = monthAlbums.filter(a => effectiveRating(a) > 0);
  const everRated = loggedAlbums.filter(a => effectiveRating(a) > 0);
  const allTimeAvg = everRated.reduce((n, a) => n + effectiveRating(a), 0) / Math.max(everRated.length, 1);

  // Their rating and review of it (or yours); the album itself when there's neither.
  function goToAlbum(a: LoggedAlbum) {
    if (logged.show(a)) return;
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

      <AlbumListSheet
        title={modal?.title ?? null}
        albums={modal?.albums ?? []}
        onClose={() => setModal(null)}
        onAlbumPress={goToAlbum}
        reviews={!!modal?.title.includes('Reviews')}
        colors={colors}
      />

      {logged.page}

      <ScrollView
        ref={pageRef}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 48, gap: 14 }}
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
                    }}>
                    <Text style={{ color: isSelected ? textOn(tint) : txt, fontSize: 14, fontWeight: '700' }}>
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
                  colors={colors}
                />

                <OverviewNumbers
                  hours={hoursPending ? '…' : (stats.hours || '—')}
                  reviews={{
                    count: stats.reviewCount,
                    sub: `${Math.round((stats.reviewCount / monthAlbums.length) * 100)}% of albums`,
                    onPress: stats.reviewCount > 0 ? () => showAlbums(`${monthName} Reviews`, reviewed) : undefined,
                  }}
                  artistCount={stats.artistCount}
                  // Who came first is part of what Pro unlocks.
                  topArtists={recapLocked ? [] : stats.topArtists.map(a => a.artist)}
                  tied={stats.topArtists.length > 1 && stats.topArtists[0].count === stats.topArtists[1].count}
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
                    <Text style={{ color: textOn(tint), fontSize: 15.5, fontWeight: '800' }}>Share your {MONTH_NAMES[selectedMonth]}</Text>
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

                <ReviewChapter title={viewedUserId ? 'Their month' : 'Your month'} color={txt}>

                {(() => {
                  const buckets: ActivityBucket[] = DOW_LABELS.map((label, i) => ({
                    label,
                    albums: monthAlbums.filter(a => (new Date(a.dateLogged).getDay() + 6) % 7 === i),
                  }));
                  const peaks = peakIndexes(buckets);
                  const peakCount = peaks.length > 0 ? buckets[peaks[0]].albums.length : 0;
                  const names = peaks.map(i => DOW_LABELS[i]);
                  const title = peaks.length === 2 && peaks[0] === 5 && peaks[1] === 6 ? 'Weekends are for listening'
                    : peaks.length === 1 ? `${DOW_FULL[peaks[0]]}s are ${theirs ? 'their' : 'your'} listening day`
                    : `Most listening on ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
                  return (
                    <ActivityCard
                      buckets={buckets}
                      title={title}
                      sub={peaks.length === 1 ? `${peakCount} of ${plural(monthAlbums.length, 'album')}` : `${plural(peakCount, 'album')} each`}
                      onBar={i => showAlbums(`${DOW_FULL[i]}s in ${monthName}`, buckets[i].albums)}
                      colors={colors}
                    />
                  );
                })()}

                {stats.firstAlbum && <FirstAndLast first={stats.firstAlbum} last={stats.lastAlbum} onAlbumPress={goToAlbum} colors={colors} />}

                </ReviewChapter>

                <ReviewChapter title={theirs ? 'Their favourites' : 'Your favourites'} color={txt}>

                <HighestRated
                  key={`${selectedYear}-${selectedMonth}`}
                  year={selectedYear}
                  released={stats.highestRatedThisYear}
                  older={stats.highestRatedPrevious}
                  theirs={theirs}
                  onAlbumPress={goToAlbum}
                  colors={colors}
                />
                <TopArtists
                  listend={stats.topArtists.map(a => [a.artist, a.count])}
                  listendTotal={stats.topArtists.length}
                  rated={stats.topArtistsByRating.map(a => [a.artist, a.avg])}
                  ratedTotal={stats.topArtistsByRating.length}
                  view={artistView}
                  onView={setArtistView}
                  images={artistImages}
                  onArtist={(artist, ratedOnly) => showAlbums(artist, (ratedOnly ? rated : monthAlbums).filter(a => a.artist === artist))}
                  shown={artistsShown}
                  onSeeAll={() => setArtistsShown(n => (n >= (artistView === 'listend' ? stats.topArtists : stats.topArtistsByRating).length ? ARTISTS_SHOWN : n + ARTISTS_MORE))}
                  theirs={theirs}
                  colors={colors}
                />
                {stats.topGenres.length > 0 && <GenreTiles first={false} albums={monthAlbums} onShowAlbums={showAlbums} colors={colors} />}
                {monthAlbums.some(a => a.year) && <DecadesCard key={`decades-${selectedYear}-${selectedMonth}`} albums={monthAlbums} theirs={theirs} onShowAlbums={showAlbums} colors={colors} />}

                </ReviewChapter>

                <ReviewChapter title="Ratings, reviews and songs" color={txt}>

                {rated.length > 0 && (
                  <>
                    <PeriodAverage rated={rated} allTime={allTimeAvg} period={monthName} theirs={theirs} colors={colors} />
                    <RatingsCard rated={rated} theirs={theirs} onAlbumPress={goToAlbum} colors={colors} />
                  </>
                )}
                <ReviewStats userId={viewedUserId} albums={loggedAlbums} within={inMonth} minReviews={2} onAlbumPress={goToAlbum} colors={colors} />
                <SongStats
                  userId={viewedUserId}
                  albums={loggedAlbums}
                  within={inMonth}
                  minSongs={3}
                  onSongPress={song => openSongPage(router, { id: song.songId, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, albumId: song.albumId, albumTitle: song.albumTitle, durationMs: song.durationMs })}
                  colors={colors}
                />

                </ReviewChapter>

                <PeriodAlbums albums={monthAlbums} onAlbumPress={goToAlbum} onSeeAll={() => showAlbums(`${monthName} Albums`, monthAlbums)} colors={colors} />

                </ProLockedSection>
              </>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}
