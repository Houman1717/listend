import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  FlatList,
  useWindowDimensions,
  ActivityIndicator,
  Animated,
  Linking,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams } from 'expo-router';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import Reanimated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import { useLikedArtists } from '@/context/LikedArtistsContext';
import { useAlbums } from '@/context/AlbumsContext';
import { formatDuration } from '@/lib/formatDuration';
import { supabase } from '@/lib/supabase';
import { byRelease } from '@/lib/releaseDate';
import { SortSheet, applySort, sortLabel, SortKey, COMMUNITY_SORTS, DURATION_SORTS } from '@/components/SortSheet';
import { fetchCommunityStats, communityStatsKey, CommunityStats } from '@/lib/communityStats';
import { isCreditedTo } from '@/lib/artistCredit';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { fetchArtistTopSongs, ArtistTopSongs } from '@/lib/songReviews';
import { openSongPage } from '@/lib/openSong';
import { CoverStatusBar, useInSheet } from '@/components/CoverStatusBar';
import { useCoverColors } from '@/hooks/useCoverColors';
import { coverBar } from '@/lib/coverColor';
import { ListendMark } from '@/components/AlbumGridCard';
import { useAppColors, useAppStyles } from '@/hooks/useAppColors';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function stripHtml(html: string): string {
  return html
    .replace(/<a[^>]*>.*?<\/a>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

// "Bleach (Deluxe Edition)", "In Utero (20th Anniversary Edition)",
// "Abbey Road (Remastered) [2019 Mix]" → the bare title, lowercased. Only
// bracket groups naming an edition are stripped, repeatedly (Apple stacks
// them); anything else — "(Blue Album)", "(Live)" — is part of the title.
const EDITION_GROUP_RE =
  /\s*[([][^()[\]]*\b(deluxe|edition|version|remaster(ed)?|anniversary|expanded|bonus|reissue|explicit|clean|\d{4}\s+(re)?mix)\b[^()[\]]*[)\]]\s*$/i;
function editionlessTitle(title: string): string {
  let t = title.trim();
  for (;;) {
    const next = t.replace(EDITION_GROUP_RE, '').trim();
    if (next === t || !next) return t.toLowerCase();
    t = next;
  }
}

function formatListeners(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M listeners`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K listeners`;
  return `${n} listeners`;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type ArtistAbout = {
  name: string;
  listeners: number;
  bio: string;
  tags: string[];
  source: string | null;
  sourceUrl: string | null;
  similar: { id?: string; name: string; url: string; imageUrl: string | null }[];
};

type CatalogTrack = {
  number: number;
  id: string;
  title: string;
  artworkUrl: string;
  albumTitle: string;
  durationMs: number;
};

type CatalogAlbum = {
  id: string;
  title: string;
  /** As credited, which can be a different name: DONDA 2 is by "Ye". */
  artist?: string;
  artworkUrl: string;
  year: number;
  releaseDate?: string;
  type: string;
  isSingle?: boolean | null;
  isCompilation?: boolean | null;
  trackCount?: number | null;
  url?: string;
};

type CatalogDiscography = {
  albums: CatalogAlbum[];
  epsAndMixtapes: CatalogAlbum[];
  collections: CatalogAlbum[];
  live: CatalogAlbum[];
};

const DISC_TABS = [
  { key: 'albums',        label: 'Albums' },
  { key: 'epsAndMixtapes', label: 'EPs & Mixtapes' },
  { key: 'collections',   label: 'Collections' },
  { key: 'live',          label: 'Live' },
] as const;
type DiscTab = typeof DISC_TABS[number]['key'];

// The discography sheet only offers sorts that mean something for one artist's
// catalogue — no Date Added, Artist or My Rating.
const DISC_EXCLUDED_SORTS: SortKey[] = ['date_new', 'artist_az', 'my_rating_high'];

// How far the panel slides up over the photo.
const PANEL_LAP = 28;

// Album bars: how tall a score stands. They start at 4, since nearly every
// album scores above that and from 0 they'd all look the same height.
const BAR_W = 78;
const BAR_GAP = 10;
const BAR_UNSCORED = 26;
const barHeight = (score: number | null) => (score === null ? BAR_UNSCORED : Math.round(36 + Math.max(score - 4, 0.2) * 31));

/** Apple serves any size asked for; the one passed in is often a thumbnail. */
const largePhoto = (url: string) =>
  /mzstatic\.com\//.test(url) ? url.replace(/\/\d+x\d+([a-z]*)\.(\w+)$/i, '/1200x1200$1.$2') : url;

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionHeader({ label, color }: { label: string; color: string }) {
  const sc = useAppStyles(scBase);
  return <Text style={[sc.sectionLabel, { color }]}>{label}</Text>;
}

// One release: its cover standing on a bar in its own colour, as tall as its
// score. The bar comes up from below; the box it's in cuts off the rest.
function AlbumBar({ index, title, year, artworkUrl, score, tallest, logged, colors, plain, onPress }: {
  index: number;
  title: string;
  year: number;
  artworkUrl: string;
  /** Null when too few people have rated it. */
  score: number | null;
  tallest: number;
  logged: boolean;
  colors: { text: string; subtext: string; background: string };
  /** Bar with no score, or whose cover colour isn't known. */
  plain: string;
  onPress: () => void;
}) {
  const sc = useAppStyles(scBase);
  const cover = useCoverColors(artworkUrl);
  const bar = score !== null && cover ? coverBar(cover, colors.background) : { bg: plain, text: colors.text };
  const height = barHeight(score);
  const down = useSharedValue(1);
  useEffect(() => {
    down.value = withDelay(120 + Math.min(index, 5) * 60, withTiming(0, { duration: 550, easing: Easing.out(Easing.cubic) }));
  }, [down, index]);
  const rise = useAnimatedStyle(() => ({ transform: [{ translateY: down.value * height }] }));

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}${year > 0 ? `, ${year}` : ''}, ${score === null ? 'not enough ratings yet' : `${score.toFixed(1)} out of 10`}${logged ? ', in your Listend' : ''}`}
      style={({ pressed }) => [sc.barCol, { opacity: pressed ? 0.7 : 1 }]}>
      <View style={[sc.barBox, { height: BAR_W + 5 + tallest }]}>
        <Reanimated.View style={rise}>
          {artworkUrl ? (
            <ExpoImage source={{ uri: artworkUrl }} style={sc.barArt} contentFit="cover" cachePolicy="disk" transition={200} />
          ) : (
            <View style={[sc.barArt, { backgroundColor: plain, justifyContent: 'center', alignItems: 'center' }]}>
              <FontAwesome name="music" size={20} color={colors.subtext} />
            </View>
          )}
          <View style={[sc.bar, { height, backgroundColor: bar.bg }]}>
            {score !== null && <Text style={[sc.barScore, { color: bar.text }]}>{score.toFixed(1)}</Text>}
          </View>
        </Reanimated.View>
      </View>
      <Text style={[sc.barTitle, { color: colors.text }]} numberOfLines={2}>{title}</Text>
      <Text style={[sc.barYear, { color: colors.subtext }]}>
        {logged && <ListendMark size={11} />}{year > 0 ? year : ''}
      </Text>
    </Pressable>
  );
}

function TrackRow({
  index, title, sub, artworkUrl, right, onPress, textColor, subColor,
}: {
  index: number;
  title: string;
  sub?: string;
  artworkUrl?: string;
  right: React.ReactNode;
  onPress?: () => void;
  textColor: string;
  subColor: string;
}) {
  const colors = useAppColors();
  const sc = useAppStyles(scBase);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [sc.trackRow, { opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[sc.trackNum, { color: index === 0 ? colors.tint : subColor }]}>{index + 1}</Text>
      {artworkUrl ? (
        <ExpoImage source={{ uri: artworkUrl }} style={sc.trackArt} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[sc.trackArt, { backgroundColor: colors.placeholder }]} />
      )}
      <View style={sc.trackInfo}>
        <Text style={[sc.trackTitle, { color: textColor }]} numberOfLines={1}>{title}</Text>
        {sub ? <Text style={[sc.trackSub, { color: subColor }]} numberOfLines={1}>{sub}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

type ArtistRating = {
  score: number | null;
  eligible: boolean;
  albumCount: number;
  ratingCount: number;
  ratedAlbumCount: number;
  minAlbums: number;
  minAlbumRatings: number;
  /** Average per release id, for those with enough ratings. */
  averages?: Record<string, number>;
  /** What to order them by: the average, held back when few people rated it. */
  ranking?: Record<string, number>;
};

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function ArtistDetailScreen() {
  const sc = useAppStyles(scBase);
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const isDark = colorScheme === 'dark';
  const router = useRouter();


  const params = useLocalSearchParams<{ id?: string; name?: string; artworkUrl?: string }>();

  const artistName      = (params.name ?? '').trim();
  const rawParamId      = (params.id   ?? '').trim();
  // Real AM artist IDs are always numeric — a `name:xxx` (or plain-name)
  // placeholder from an unresolved artist elsewhere in the app is NOT a real
  // ID, even though it's non-empty. Treating it as one skips this screen's
  // own search-resolution below and tries to use the fake value directly
  // against AM catalog routes, which reject it outright.
  const paramId         = /^\d+$/.test(rawParamId) ? rawParamId : '';
  const paramArtworkUrl = (params.artworkUrl ?? '').trim();

  // UI state
  const [artworkUrl, setArtworkUrl]     = useState(paramArtworkUrl);
  const [resolvedId, setResolvedId]     = useState(paramId);

  // Bio + similar artists
  const [about, setAbout]               = useState<ArtistAbout | null>(null);

  // Catalog state
  const [topTracks, setTopTracks]         = useState<CatalogTrack[] | null>(null);
  const [tracksLoading, setTracksLoading] = useState(true);
  const [tracksError, setTracksError]     = useState('');

  const [discography, setDiscography]     = useState<CatalogDiscography | null>(null);
  const [albumsLoading, setAlbumsLoading] = useState(true);
  const [albumsError, setAlbumsError]     = useState('');

  const [artistRating, setArtistRating]   = useState<ArtistRating | null>(null);
  const [ratingDone, setRatingDone]       = useState(false);

  // Top songs from Listend logs. Apple Music's top songs are only the
  // fallback, for an artist with too few songs logged on Listend.
  const [listendTopSongs, setListendTopSongs] = useState<ArtistTopSongs | null>(null);
  const [tracksView, setTracksView]           = useState<'listend' | 'rated'>('rated');

  const [songsWaited, setSongsWaited]         = useState(false);

  const [bioExpanded, setBioExpanded]     = useState(false);
  const [activeDiscTab, setActiveDiscTab] = useState<DiscTab>('albums');
  const [discSortKey, setDiscSortKey]     = useState<SortKey>('release_old');
  const [discSortOpen, setDiscSortOpen]   = useState(false);
  const [discStats, setDiscStats]         = useState<Map<string, CommunityStats> | null>(null);
  const [discDurations, setDiscDurations] = useState<Record<string, number> | null>(null);
  const [toastMsg, setToastMsg]         = useState('');
  const toastOpacity                    = useRef(new Animated.Value(0)).current;
  const { isLiked, toggleLike }         = useLikedArtists();
  const liked                           = isLiked(resolvedId || artistName);
  const [artistLikeCount, setArtistLikeCount] = useState<number | null>(null);

  useEffect(() => {
    const id = resolvedId || artistName;
    if (!id) return;
    // RPC so likes from private accounts still count (their liked_artists rows
    // aren't readable to non-followers).
    supabase
      .rpc('artist_like_count', { p_artist_id: id })
      .then(({ data, error }) => {
        if (error) console.error('[ArtistDetail] artist_like_count error:', error.message);
        else if (data != null) setArtistLikeCount(Number(data));
      });
  }, [resolvedId, artistName]);
  const { loggedAlbums }               = useAlbums();

  // Prevent double-firing if effect runs twice (Strict Mode / nav back)
  const catalogFetched = useRef(false);

  // ── Listened % — derived from already-fetched discography + logged albums ────
  const albumsOnly   = discography?.albums ?? [];
  const totalAlbums  = albumsOnly.length;
  // By id, or by title for the same album logged under another catalog id —
  // edition tags stripped on both sides, so a "Bleach (Deluxe Edition)" log
  // counts for "Bleach" (Apple only added the plain one later, and every
  // earlier log is on the deluxe). Only edition tags go: "Weezer (Blue
  // Album)" and "(Green Album)" stay two albums.
  const loggedMatch = useMemo(() => {
    const ids = new Set<string>();
    const titles = new Set<string>();
    for (const logged of loggedAlbums) {
      ids.add(logged.id);
      if (isCreditedTo(logged.artist, artistName)) titles.add(editionlessTitle(logged.title));
    }
    return (album: { id: string; title: string }) => ids.has(album.id) || titles.has(editionlessTitle(album.title));
  }, [loggedAlbums, artistName]);
  const listenedCount = albumsOnly.filter(loggedMatch).length;
  const listenedPct  = totalAlbums === 0 ? null : Math.round((listenedCount / totalAlbums) * 100);

  const hasScore    = !!artistRating?.eligible && artistRating.score !== null;
  const hasListened = listenedPct !== null;

  const sectionBg   = colors.surface;
  const borderColor = colors.placeholder;
  const mutedText   = colors.subtext;
  const GRID_PAD = 20;

  // ── Discography sort data — same sources as My Listend / Want to Listen ────
  // Every release across all four tabs, so switching tab never re-asks.
  const allReleases = useMemo(() => discography
    ? [...discography.albums, ...discography.epsAndMixtapes, ...discography.collections, ...discography.live]
    : [], [discography]);

  // The bars' scores come with the artist's rating. If that failed, or the
  // server is too old to send them, they're worked out here with the stats below.
  const averages = artistRating?.averages;
  const ranking = artistRating?.ranking;
  const statsWanted = COMMUNITY_SORTS.has(discSortKey) || (ratingDone && !averages);

  // Community avg rating + popularity, loaded the first time one of those sorts
  // is picked (or the bars need it). Keyed on the discography so pushing a new artist re-asks.
  const statsFor = useRef<CatalogDiscography | null>(null);
  useEffect(() => {
    if (!statsWanted || !discography || statsFor.current === discography) return;
    if (allReleases.length === 0) return;
    statsFor.current = discography;
    let cancelled = false, done = false;
    fetchCommunityStats(allReleases.map(a => ({ title: a.title, artist: a.artist || artistName })))
      .then(map => { done = true; if (!cancelled) setDiscStats(map); })
      // Unscored bars rather than none at all.
      .catch(() => { statsFor.current = null; if (!cancelled) setDiscStats(new Map()); });
    // Only a fetch cut off mid-flight needs to run again.
    return () => { cancelled = true; if (!done) statsFor.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsWanted, discography]);

  const durationsFor = useRef<CatalogDiscography | null>(null);
  useEffect(() => {
    if (!DURATION_SORTS.has(discSortKey) || !discography || durationsFor.current === discography) return;
    if (allReleases.length === 0) return;
    durationsFor.current = discography;
    let cancelled = false, done = false;
    fetchAlbumDurations(allReleases.map(a => a.id), () => cancelled).then(found => {
      done = true;
      if (cancelled) return;
      // Nothing back usually means the lookup failed — let the next pick retry.
      if (Object.keys(found).length === 0) durationsFor.current = null;
      setDiscDurations(found);
    });
    return () => { cancelled = true; if (!done) durationsFor.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discSortKey, discography]);

  // A new artist starts from the default order with no stale numbers.
  useEffect(() => {
    setDiscStats(null);
    setDiscDurations(null);
    setDiscSortKey('release_old');
  }, [artistName]);

  const discSortLoading =
    (COMMUNITY_SORTS.has(discSortKey) && discStats === null) ||
    (DURATION_SORTS.has(discSortKey) && discDurations === null);

  const sortedDiscItems = useMemo(() => {
    const items = (discography?.[activeDiscTab] ?? []).map(a => {
      const stats = discStats?.get(communityStatsKey(a.title, a.artist || artistName));
      return {
        ...a,
        artist: artistName,
        durationMs: discDurations?.[a.id],
        // One source or the other: a release only the second knows would be
        // ordered on its plain average among held-back ones.
        communityAvgRating: averages ? averages[a.id] : stats?.avg,
        communityRank: ranking?.[a.id],
        communityRatingCount: stats?.count,
      };
    });
    // Newest first underneath, so ties (and releases with no data, which every
    // stat sort puts last) still read in release order.
    items.sort((a, b) => byRelease(b, a));
    return applySort(items, discSortKey);
  }, [discography, activeDiscTab, discSortKey, discStats, discDurations, averages, ranking, artistName]);
  const barsReady = !!averages || discStats !== null;
  const tallestBar = Math.max(...sortedDiscItems.map(a => barHeight(a.communityAvgRating || null)));

  // ── Listend top songs (only needs artistName) ──────────────────────────────
  useEffect(() => {
    if (!artistName) return;
    let cancelled = false;
    setListendTopSongs(null);
    setTracksView('rated');
    setSongsWaited(false);
    // Hold Apple Music's list back briefly so it doesn't swap under a finger.
    const wait = setTimeout(() => { if (!cancelled) setSongsWaited(true); }, 3000);
    fetchArtistTopSongs(artistName).then(songs => {
      if (!cancelled) setListendTopSongs(songs ?? { mostListend: [], topRated: [] });
    });
    return () => { cancelled = true; clearTimeout(wait); };
  }, [artistName]);

  // Three ranked songs is the least that reads as a "top" list.
  const trackTabs = ([
    ['rated',   'Top Rated',    listendTopSongs?.topRated ?? []],
    ['listend', 'Most Listend', listendTopSongs?.mostListend ?? []],
  ] as const).filter(([, , songs]) => songs.length >= 3);
  const activeTrackTab = trackTabs.find(([key]) => key === tracksView) ?? trackTabs[0];
  const listendSongs = activeTrackTab?.[2] ?? null;

  // ── Bio + similar artists (independent — only needs artistName) ────────────────────
  useEffect(() => {
    if (!artistName) return;
    let cancelled = false;
    const url = `${API_URL}/lastfm/artist?artist=${encodeURIComponent(artistName)}${paramId ? `&id=${paramId}` : ''}`;
    fetch(url)
      .then(r => {
        return r.ok ? r.json() : r.json().then(b => Promise.reject(`HTTP ${r.status}: ${JSON.stringify(b)}`));
      })
      .then(data => {
        if (cancelled) return;
        setAbout({
          name:     data.name ?? artistName,
          listeners: data.listeners ?? 0,
          bio:      stripHtml(data.bio ?? ''),
          tags:     data.tags ?? [],
          source:   data.source ?? null,
          sourceUrl: data.sourceUrl ?? null,
          similar:  data.similar ?? [],
        });
      })
      .catch(err => console.warn('[artist-detail] about error:', String(err)));
    return () => { cancelled = true; };
  }, [artistName]);

  // ── Resolve ID then fetch catalog data (sequential, single effect) ─────────
  useEffect(() => {
    if (!artistName) return;
    let cancelled = false;
    catalogFetched.current = false;

    async function loadCatalogData() {
      // ── Step 1: resolve catalog artist ID ───────────────────────────────────
      let artistId = paramId;

      if (!artistId) {
        const searchUrl = `${API_URL}/search?q=${encodeURIComponent(artistName)}&type=artist`;
        console.log('[artist-detail] resolving ID via search:', searchUrl);
        try {
          const r = await fetch(searchUrl);
          console.log('[artist-detail] search HTTP', r.status);
          if (!r.ok) throw new Error(`Search HTTP ${r.status}`);
          const results: { id: string; name: string; artworkUrl: string }[] = await r.json();
          console.log('[artist-detail] search results:', results.length, results[0]?.id, results[0]?.name);
          if (!results.length) throw new Error(`No search results for "${artistName}"`);
          artistId = results[0].id;
          if (cancelled) return;
          setResolvedId(artistId);
          if (!paramArtworkUrl && results[0].artworkUrl) setArtworkUrl(results[0].artworkUrl);
        } catch (err) {
          if (!cancelled) {
            const msg = String(err);
            console.warn('[artist-detail] ID resolution failed:', msg);
            setTracksError(`Could not find artist: ${msg}`);
            setAlbumsError(`Could not find artist: ${msg}`);
            setTracksLoading(false);
            setAlbumsLoading(false);
            setRatingDone(true);
          }
          return;
        }
      } else {
        console.log('[artist-detail] artistId provided directly:', artistId);
        // Opened by id (from an album or song page) with no picture passed in,
        // so the name search above that would have found one never ran.
        if (!paramArtworkUrl) {
          fetch(`${API_URL}/catalog/artist/${artistId}`)
            .then(r => (r.ok ? r.json() : null))
            .then((a: { artworkUrl?: string | null } | null) => { if (!cancelled && a?.artworkUrl) setArtworkUrl(a.artworkUrl); })
            .catch(() => {});
        }
      }

      if (cancelled || !artistId) return;
      if (catalogFetched.current) return;
      catalogFetched.current = true;

      // ── Step 2: fetch top-tracks and albums in parallel ──────────────────────
      const tracksUrl = `${API_URL}/catalog/artist/${artistId}/top-tracks`;
      const albumsUrl = `${API_URL}/catalog/artist/${artistId}/albums`;
      const ratingUrl = `${API_URL}/api/artist/${artistId}/rating?name=${encodeURIComponent(artistName)}`;
      console.log('[artist-detail] fetching top-tracks:', tracksUrl);
      console.log('[artist-detail] fetching albums:    ', albumsUrl);

      // Top tracks
      fetch(tracksUrl)
        .then(r => {
          console.log('[artist-detail] top-tracks HTTP', r.status);
          return r.ok ? r.json() : r.json().then(b => Promise.reject(`HTTP ${r.status}: ${JSON.stringify(b)}`));
        })
        .then(data => {
          console.log('[artist-detail] top-tracks:', Array.isArray(data) ? `${data.length} tracks` : String(data));
          if (!cancelled) setTopTracks(Array.isArray(data) ? data : []);
        })
        .catch(err => {
          const msg = String(err);
          console.warn('[artist-detail] top-tracks error:', msg);
          if (!cancelled) { setTopTracks([]); setTracksError(msg); }
        })
        .finally(() => { if (!cancelled) setTracksLoading(false); });

      // Artist rating — derived server-side from community ratings of this
      // artist's albums and EPs. A failed try is asked again twice, since a
      // missing score looks like the artist has none; after that it stays hidden.
      const askRating = (triesLeft: number): Promise<any> =>
        fetch(ratingUrl)
          .then(r => (r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`)))
          .catch(err => {
            if (cancelled || triesLeft === 0) throw err;
            return new Promise(res => setTimeout(res, 2000)).then(() => askRating(triesLeft - 1));
          });
      askRating(2)
        .then(data => {
          console.log('[artist-detail] rating:', data?.score, 'from', data?.albumCount, 'albums /', data?.ratingCount, 'ratings');
          if (!cancelled && data && typeof data === 'object') setArtistRating(data as ArtistRating);
        })
        .catch(err => console.warn('[artist-detail] rating error:', String(err)))
        .finally(() => { if (!cancelled) setRatingDone(true); });

      // Albums (grouped discography)
      fetch(albumsUrl)
        .then(r => {
          console.log('[artist-detail] albums HTTP', r.status);
          return r.ok ? r.json() : r.json().then(b => Promise.reject(`HTTP ${r.status}: ${JSON.stringify(b)}`));
        })
        .then(data => {
          const disc: CatalogDiscography = {
            albums:         Array.isArray(data?.albums)         ? data.albums         : [],
            epsAndMixtapes: Array.isArray(data?.epsAndMixtapes) ? data.epsAndMixtapes : [],
            collections:    Array.isArray(data?.collections)    ? data.collections    : [],
            live:           Array.isArray(data?.live)           ? data.live           : [],
          };
          console.log('[artist-detail] discography — albums:', disc.albums.length, 'eps:', disc.epsAndMixtapes.length, 'collections:', disc.collections.length, 'live:', disc.live.length);
          if (!cancelled) setDiscography(disc);
        })
        .catch(err => {
          const msg = String(err);
          console.warn('[artist-detail] albums error:', msg);
          if (!cancelled) { setDiscography({ albums: [], epsAndMixtapes: [], collections: [], live: [] }); setAlbumsError(msg); }
        })
        .finally(() => { if (!cancelled) setAlbumsLoading(false); });
    }

    loadCatalogData();
    return () => { cancelled = true; };
  }, [artistName, paramId]); // paramId is stable from route; artistName drives re-run when pushing a new artist

  function showToast(msg: string) {
    setToastMsg(msg);
    Animated.sequence([
      Animated.timing(toastOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.delay(1600),
      Animated.timing(toastOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
    ]).start();
  }

  function handleToggleLike() {
    // resolvedId falls back to the raw artist name until the real AM catalog
    // ID resolves — liking before (or after a failed) resolution would
    // permanently store the name as the "id", breaking this artist's page
    // forever afterward. Real AM artist IDs are always numeric.
    if (!resolvedId || !/^\d+$/.test(resolvedId)) {
      showToast('Still loading — try again in a moment');
      return;
    }
    toggleLike({ id: resolvedId, name: artistName, artworkUrl: artworkUrl || null });
    setArtistLikeCount(prev => prev === null ? null : liked ? Math.max(0, prev - 1) : prev + 1);
    showToast(!liked ? 'Artist liked' : 'Artist removed');
  }

  function handleAlbumPress(album: CatalogAlbum) {
    router.push({
      pathname: '/album-detail',
      params: { id: album.id, title: album.title, artist: artistName, year: String(album.year), releaseDate: album.releaseDate ?? '', artworkUrl: album.artworkUrl },
    });
  }

  function renderAlbumRow(items: typeof sortedDiscItems) {
    return (
      <FlatList
        // Remount on a new tab or order so the row starts back at the first bar.
        key={`${activeDiscTab}:${discSortKey}`}
        horizontal
        data={items}
        keyExtractor={album => album.id}
        showsHorizontalScrollIndicator={false}
        initialNumToRender={7}
        getItemLayout={(_, index) => ({ length: BAR_W + BAR_GAP, offset: GRID_PAD + (BAR_W + BAR_GAP) * index, index })}
        contentContainerStyle={{ paddingLeft: GRID_PAD, paddingRight: GRID_PAD - BAR_GAP }}
        renderItem={({ item: album, index }) => (
          <AlbumBar
            index={index}
            title={album.title}
            year={album.year}
            artworkUrl={album.artworkUrl}
            score={album.communityAvgRating || null}
            tallest={tallestBar}
            logged={loggedMatch(album)}
            colors={colors}
            plain={borderColor}
            onPress={() => handleAlbumPress(album)}
          />
        )}
      />
    );
  }

  function handleSimilarArtistPress(sim: ArtistAbout['similar'][number]) {
    router.push({
      pathname: '/artist-detail',
      params: { name: sim.name, ...(sim.id ? { id: sim.id } : {}), ...(sim.imageUrl ? { artworkUrl: sim.imageUrl } : {}) },
    });
  }

  // The photo stretches when pulled down, and once it has scrolled away a bar
  // with the name takes its place, so the page doesn't run under the clock.
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const inSheet = useInSheet();
  const photoH = Math.min(Math.round(width * 0.9), 460);
  const barTop = inSheet ? 10 : insets.top;
  const barH = barTop + 52;
  const photoGone = photoH - PANEL_LAP - barH;
  const scrollY = useRef(new Animated.Value(0)).current;
  const [pastPhoto, setPastPhoto] = useState(false);
  const photoColors = useCoverColors(artworkUrl);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    {/* A photo whose colour can't be read is more often dark than light. */}
    <CoverStatusBar cover={pastPhoto || !artworkUrl ? { isDark } : photoColors ?? { isDark: true }} />
    <Animated.ScrollView
      contentContainerStyle={sc.container}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
        listener: (e: any) => setPastPhoto(e.nativeEvent.contentOffset.y > photoGone),
      })}>

      {/* ── 1. Photo, name and score ─────────────────────────────────────────── */}
      <Animated.View
        style={{
          height: photoH,
          backgroundColor: photoColors?.bg ?? borderColor,
          transform: [
            { translateY: scrollY.interpolate({ inputRange: [-photoH, 0], outputRange: [-photoH / 2, 0], extrapolateRight: 'clamp' }) },
            { scale: scrollY.interpolate({ inputRange: [-photoH, 0], outputRange: [2, 1], extrapolateRight: 'clamp' }) },
          ],
        }}>
        {artworkUrl ? (
          <ExpoImage
            source={{ uri: largePhoto(artworkUrl) }}
            placeholder={{ uri: artworkUrl }}
            placeholderContentFit="cover"
            style={{ flex: 1 }}
            contentFit="cover"
            cachePolicy="disk"
            transition={200}
            accessibilityLabel={`Photo of ${artistName}`}
          />
        ) : (
          <View style={sc.noPhoto}>
            <Text style={[sc.noPhotoInitial, { color: colors.subtext }]}>{(artistName || '?').charAt(0)}</Text>
          </View>
        )}
      </Animated.View>

      <View style={[sc.panel, { backgroundColor: colors.background }]}>
      <View style={sc.nameRow}>
        <Text style={[sc.name, { color: colors.text }]} numberOfLines={3}>{artistName}</Text>
        <Pressable
          style={sc.heartBtn}
          onPress={handleToggleLike}
          accessibilityRole="button"
          accessibilityState={{ selected: liked }}
          accessibilityLabel={liked ? 'Unlike this artist' : 'Like this artist'}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FontAwesome name={liked ? 'heart' : 'heart-o'} size={22} color={liked ? colors.tint : colors.text} />
          {artistLikeCount !== null && (
            <Text style={[sc.heartCount, { color: colors.text }]}>{artistLikeCount}</Text>
          )}
        </Pressable>
      </View>

      {/* What the community thinks of them on the left, how much of them you've
          heard on the right. Holds its height while loading. */}
      {(hasScore || hasListened || !ratingDone) && (
        <View style={[sc.statsRow, (hasScore || !ratingDone) && { minHeight: 82 }]}>
          {hasScore && (
            <View>
              <Text style={[sc.score, { color: colors.text }]}>{artistRating!.score!.toFixed(1)}</Text>
              <Text style={[sc.statLabel, { color: colors.subtext }]}>Discography score</Text>
            </View>
          )}
          {hasListened && (
            <View
              style={[sc.listened, !hasScore && ratingDone && { width: '100%' }]}
              accessible
              accessibilityLabel={`You've Listend ${listenedCount} of their ${totalAlbums} albums`}>
              <Text style={[sc.listenedCount, { color: colors.text }]}>{listenedCount} of {totalAlbums}</Text>
              {totalAlbums <= 16 ? (
                <View style={sc.dashes}>
                  {albumsOnly.map((a, i) => (
                    <View key={a.id} style={[sc.dash, { backgroundColor: i < listenedCount ? colors.text : borderColor }]} />
                  ))}
                </View>
              ) : (
                <View style={[sc.progressTrack, { backgroundColor: borderColor }]}>
                  <View style={[sc.progressFill, { width: `${listenedPct ?? 0}%`, backgroundColor: colors.text }]} />
                </View>
              )}
              <Text style={[sc.statLabel, { color: colors.subtext }]}>You've Listend</Text>
            </View>
          )}
        </View>
      )}
      {!hasScore && artistRating && artistRating.ratedAlbumCount > 0 ? (
        <Text style={[sc.ratingLocked, { color: colors.subtext }]}>
          {`Discography score unlocks once ${artistRating.minAlbums} of their albums have ${artistRating.minAlbumRatings}+ ratings`}
        </Text>
      ) : null}

      {/* ── 2. Discography ───────────────────────────────────────────────────── */}
      <View style={sc.openSection}>
        <View style={[sc.discHeader, { paddingHorizontal: GRID_PAD }]}>
          <SectionHeader label="Discography" color={colors.text} />
          {!albumsLoading && !albumsError && allReleases.length > 0 && (
            <Pressable
              onPress={() => setDiscSortOpen(true)}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Sorted by ${discSortKey === 'release_old' ? 'oldest first' : sortLabel(discSortKey)}. Change the order`}
              style={({ pressed }) => [sc.discSortBtn, { opacity: pressed ? 0.6 : 1 }]}>
              {discSortLoading && <ActivityIndicator size="small" color={colors.subtext} style={{ transform: [{ scale: 0.6 }], width: 12, height: 12 }} />}
              <Text style={[sc.discSortText, { color: colors.subtext }]} numberOfLines={1}>{discSortKey === 'release_old' ? 'Oldest first' : sortLabel(discSortKey)}</Text>
              <Ionicons name="chevron-down" size={12} color={colors.subtext} />
            </Pressable>
          )}
        </View>
        {albumsLoading ? (
          <ActivityIndicator size="small" color={colors.tint} style={{ marginVertical: 16 }} />
        ) : albumsError ? (
          <Text style={[sc.empty, { color: mutedText, paddingHorizontal: GRID_PAD }]}>Couldn't load this discography</Text>
        ) : (
          <>
            {/* Tab pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[sc.discTabBar, { paddingHorizontal: GRID_PAD }]}
              style={{ marginBottom: 14 }}>
              {DISC_TABS.map(tab => {
                const active = activeDiscTab === tab.key;
                return (
                  <Pressable
                    key={tab.key}
                    style={[sc.discTab, { backgroundColor: sectionBg }, active && sc.discTabActive]}
                    onPress={() => setActiveDiscTab(tab.key)}>
                    <Text style={[sc.discTabText, { color: colors.text }, active && sc.discTabTextActive]}>
                      {tab.label}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            {/* Content for active tab */}
            {sortedDiscItems.length > 0
              ? barsReady
                ? renderAlbumRow(sortedDiscItems)
                : <View style={sc.barsWaiting}><ActivityIndicator size="small" color={colors.tint} /></View>
              : <Text style={[sc.empty, { color: mutedText, paddingHorizontal: GRID_PAD }]}>Nothing here yet</Text>}
          </>
        )}
      </View>

      {/* ── 3. Top tracks ────────────────────────────────────────────────────── */}
      <SectionHeader label="Top tracks" color={colors.text} />
      <View style={sc.section}>
        {trackTabs.length > 0 && (
          <View style={[sc.discTabBar, { marginBottom: 4 }]}>
            {trackTabs.map(([key, label]) => {
              const active = activeTrackTab?.[0] === key;
              return (
                <Pressable key={key} style={[sc.discTab, { backgroundColor: sectionBg }, active && sc.discTabActive]} onPress={() => setTracksView(key)}>
                  <Text style={[sc.discTabText, { color: colors.text }, active && sc.discTabTextActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        {listendSongs ? (
          listendSongs.map((song, i) => (
            <TrackRow
              key={song.songId}
              index={i}
              title={song.title}
              sub={song.albumTitle}
              artworkUrl={song.artworkUrl}
              right={activeTrackTab?.[0] === 'rated'
                ? <Text style={[sc.trackRating, { color: colors.text }]} accessibilityLabel={`${song.avg.toFixed(1)} out of 10`}>{song.avg.toFixed(1)}</Text>
                : <Text style={[sc.trackDuration, { color: colors.subtext }]}>{song.durationMs ? formatDuration(song.durationMs) : ''}</Text>}
              onPress={() => openSongPage(router, {
                id:         song.songId,
                title:      song.title,
                artist:     song.artist,
                albumId:    song.albumId,
                albumTitle: song.albumTitle,
                artworkUrl: song.artworkUrl,
                durationMs: song.durationMs,
              })}
              textColor={colors.text}
              subColor={colors.subtext}
            />
          ))
        ) : tracksLoading || (listendTopSongs === null && !songsWaited) ? (
          <ActivityIndicator size="small" color={colors.tint} style={{ marginVertical: 16 }} />
        ) : tracksError ? (
          <Text style={[sc.empty, { color: mutedText }]}>No tracks available</Text>
        ) : topTracks && topTracks.length > 0 ? (
          topTracks.slice(0, 5).map((track, i) => (
            <TrackRow
              key={track.id}
              index={i}
              title={track.title}
              sub={track.albumTitle}
              artworkUrl={track.artworkUrl}
              right={<Text style={[sc.trackDuration, { color: colors.subtext }]}>{formatDuration(track.durationMs)}</Text>}
              onPress={() => openSongPage(router, {
                id:         track.id,
                title:      track.title,
                artist:     artistName,
                albumTitle: track.albumTitle,
                artworkUrl: track.artworkUrl,
                durationMs: track.durationMs,
              })}
              textColor={colors.text}
              subColor={colors.subtext}
            />
          ))
        ) : (
          <Text style={[sc.empty, { color: mutedText }]}>No tracks available</Text>
        )}
      </View>

      {/* ── 4. About (collapsible bio) ────────────────────────────────────────── */}
      {about?.bio ? (
        <View style={sc.section}>
          <SectionHeader label="About" color={colors.text} />
          <Text
            style={[sc.bioText, { color: colors.text }]}
            numberOfLines={bioExpanded ? undefined : 3}>
            {about.bio}
          </Text>
          <View style={sc.bioFoot}>
            <Pressable onPress={() => setBioExpanded(v => !v)} hitSlop={8}>
              <Text style={[sc.bioToggle, { color: colors.subtext }]}>{bioExpanded ? 'Show less' : 'Read more'}</Text>
            </Pressable>
            {bioExpanded && about.source && (
              <Pressable disabled={!about.sourceUrl} onPress={() => about.sourceUrl && Linking.openURL(about.sourceUrl)} hitSlop={8}>
                <Text style={{ fontSize: 12, color: colors.subtext }}>From {about.source}</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      {/* ── 5. Similar Artists ────────────────────────────────────────────────── */}
      {about?.similar && about.similar.length > 0 ? (
        <View style={sc.openSection}>
          <View style={{ paddingHorizontal: GRID_PAD }}><SectionHeader label="Similar artists" color={colors.text} /></View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={sc.similarScroll}>
            {about.similar.map(sim => {
              const appleImageUrl = sim.imageUrl && !sim.imageUrl.includes('scdn.co') ? sim.imageUrl : null;
              return (
                <Pressable
                  key={sim.id ?? sim.name}
                  style={({ pressed }) => [sc.similarChip, { opacity: pressed ? 0.6 : 1 }]}
                  onPress={() => handleSimilarArtistPress(sim)}>
                  {appleImageUrl ? (
                    <ExpoImage source={{ uri: appleImageUrl }} style={sc.similarAvatar} contentFit="cover" cachePolicy="disk" transition={150} />
                  ) : (
                    <View style={[sc.similarAvatar, { backgroundColor: colors.placeholder, justifyContent: 'center', alignItems: 'center' }]}>
                      <Text style={[sc.similarInitial, { color: colors.subtext }]}>{sim.name.charAt(0)}</Text>
                    </View>
                  )}
                  <Text style={[sc.similarName, { color: colors.text }]} numberOfLines={2}>{sim.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      </View>
    </Animated.ScrollView>

    <Animated.View
      pointerEvents="none"
      style={[sc.topBar, {
        height: barH,
        paddingTop: barTop,
        backgroundColor: colors.background,
        opacity: scrollY.interpolate({ inputRange: [photoGone, photoGone + 24], outputRange: [0, 1], extrapolate: 'clamp' }),
      }]}>
      <Text style={[sc.topBarName, { color: colors.text }]} numberOfLines={1}>{artistName}</Text>
    </Animated.View>
    <Pressable
      onPress={() => router.back()}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={({ pressed }) => [sc.backBtn, { top: barTop + 4, backgroundColor: colors.themed ? colors.surface : isDark ? '#3a2820' : '#FBF6EE', opacity: pressed ? 0.7 : 1 }]}>
      <Ionicons name="chevron-back" size={24} color={colors.text} style={{ marginLeft: -2 }} />
    </Pressable>

    <SortSheet
      colors={colors}
      visible={discSortOpen}
      activeKey={discSortKey}
      onSelect={setDiscSortKey}
      onClose={() => setDiscSortOpen(false)}
      isDark={isDark}
      excludeKeys={DISC_EXCLUDED_SORTS}
      showShuffle={false}
    />

    <Animated.View style={[sc.toast, { opacity: toastOpacity }]} pointerEvents="none">
      <Text style={sc.toastText}>{toastMsg}</Text>
    </Animated.View>
    </View>
  );
}

const scBase = StyleSheet.create({
  container: { paddingBottom: 48 },

  // Photo, and the panel over it
  noPhoto: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  noPhotoInitial: { fontSize: 120, fontWeight: '900' },
  panel: { marginTop: -PANEL_LAP, borderTopLeftRadius: PANEL_LAP, borderTopRightRadius: PANEL_LAP, paddingHorizontal: 20, paddingTop: 22 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  name: { flex: 1, fontSize: 32, lineHeight: 37, fontWeight: '900', letterSpacing: -1.2 },
  heartBtn: { padding: 4, flexDirection: 'row', alignItems: 'center', gap: 7 },
  heartCount: { fontSize: 15, fontWeight: '700' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 72, alignItems: 'center', justifyContent: 'center' },
  topBarName: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  backBtn: { position: 'absolute', left: 16, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },

  // Toast
  toast: {
    position: 'absolute',
    bottom: 40,
    alignSelf: 'center',
    backgroundColor: '#2e2018',
    borderRadius: 20,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3a2818',
  },
  toastText: { color: '#f5e6c8', fontSize: 14, fontWeight: '500' },

  // Score and how much of them you've heard
  statsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 14 },
  score: { fontSize: 62, lineHeight: 64, fontWeight: '900', letterSpacing: -3 },
  statLabel: { fontSize: 14, fontWeight: '600' },
  listened: { width: 168, marginLeft: 'auto' },
  listenedCount: { fontSize: 22, fontWeight: '800', letterSpacing: -0.6 },
  dashes: { flexDirection: 'row', gap: 4, marginTop: 7, marginBottom: 7 },
  dash: { flex: 1, height: 7, borderRadius: 3.5 },
  progressTrack: { height: 7, borderRadius: 3.5, marginTop: 7, marginBottom: 7, overflow: 'hidden' },
  progressFill: { height: 7, borderRadius: 3.5 },
  ratingLocked: { fontSize: 13, marginTop: 12, lineHeight: 18 },

  // Error
  errorText: { fontSize: 12, paddingVertical: 8, lineHeight: 17 },

  // Sections
  section: { width: '100%' },
  // Rows run off the edge of the screen.
  openSection: { marginHorizontal: -20 },
  sectionLabel: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 32, marginBottom: 12 },
  empty: { fontSize: 13, paddingVertical: 12 },

  // Tracks
  trackRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  trackNum: { width: 18, fontSize: 15, fontWeight: '800', marginRight: 10 },
  trackArt: { width: 46, height: 46, borderRadius: 9, marginRight: 12 },
  trackInfo: { flex: 1, gap: 2 },
  trackTitle: { fontSize: 15, fontWeight: '700' },
  trackSub: { fontSize: 12 },
  trackDuration: { fontSize: 13, marginLeft: 8 },
  trackRating: { fontSize: 15, fontWeight: '800', marginLeft: 8 },

  // Discography tabs
  discTabBar: { flexDirection: 'row', gap: 8 },
  discTab: { paddingHorizontal: 14, height: 34, justifyContent: 'center', borderRadius: 17 },
  discTabActive: { backgroundColor: '#D4A017' },
  discTabText: { fontSize: 13, fontWeight: '700' },
  discTabTextActive: { color: '#1A0F0A' },

  // Album bars
  barCol: { width: BAR_W, marginRight: BAR_GAP },
  barBox: { justifyContent: 'flex-end', overflow: 'hidden', borderRadius: 12 },
  barArt: { width: BAR_W, height: BAR_W, borderRadius: 12 },
  bar: { marginTop: 5, borderRadius: 12, alignItems: 'center', paddingTop: 7 },
  barScore: { fontSize: 19, lineHeight: 23, fontWeight: '900', letterSpacing: -0.5 },
  barTitle: { fontSize: 12.5, lineHeight: 15.5, height: 31, fontWeight: '700', marginTop: 7 },
  barYear: { fontSize: 12, marginTop: 2 },
  barsWaiting: { height: 300, justifyContent: 'center' },

  // Discography sort button — sits on the section label's line
  discHeader: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  discSortBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 14 },
  discSortText: { fontSize: 14, fontWeight: '700', maxWidth: 190 },

  // Bio
  bioText: { fontSize: 15, lineHeight: 22 },
  bioFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  bioToggle: { fontSize: 13, fontWeight: '700' },

  // Similar artists
  similarScroll: { paddingHorizontal: 12 },
  similarChip: { width: 96, alignItems: 'center', marginHorizontal: 4, gap: 8 },
  similarAvatar: { width: 88, height: 88, borderRadius: 44 },
  similarInitial: { fontSize: 30, fontWeight: '700' },
  similarName: { fontSize: 13, fontWeight: '600', textAlign: 'center', lineHeight: 17 },
});
