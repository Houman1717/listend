import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Animated,
  Linking,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { useLikedArtists } from '@/context/LikedArtistsContext';
import { useAlbums } from '@/context/AlbumsContext';
import { supabase } from '@/lib/supabase';
import { SortSheet, applySort, sortLabel, SortKey, COMMUNITY_SORTS, DURATION_SORTS } from '@/components/SortSheet';
import { fetchCommunityStats, communityStatsKey, CommunityStats } from '@/lib/communityStats';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { fetchArtistTopSongs, ArtistTopSongs } from '@/lib/songReviews';
import { openSongPage } from '@/lib/openSong';
import { CompactRating } from '@/components/CompactRating';
import { ListendMark } from '@/components/AlbumGridCard';
import { useCoverColors } from '@/hooks/useCoverColors';
import { CoverStatusBar } from '@/components/CoverStatusBar';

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

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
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
  artworkUrl: string;
  year: number;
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

// ─── Sub-components ───────────────────────────────────────────────────────────

function SectionHeader({ label, color }: { label: string; color: string }) {
  return <Text style={[sc.sectionLabel, { color }]}>{label}</Text>;
}

function TrackRow({
  index, last, title, sub, artworkUrl, right, onPress, borderColor, textColor, subColor,
}: {
  index: number;
  last?: boolean;
  title: string;
  sub?: string;
  artworkUrl?: string;
  right: React.ReactNode;
  onPress?: () => void;
  borderColor: string;
  textColor: string;
  subColor: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => [sc.trackRow, last && { borderBottomWidth: 0 }, { borderBottomColor: borderColor, opacity: pressed ? 0.6 : 1 }]}>
      <Text style={[sc.trackNum, { color: index === 0 ? '#D4A017' : subColor }]}>{index + 1}</Text>
      {artworkUrl ? (
        <ExpoImage source={{ uri: artworkUrl }} style={sc.trackArt} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[sc.trackArt, { backgroundColor: '#2a1e14' }]} />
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
};

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function ArtistDetailScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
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
  const [aboutLoading, setAboutLoading] = useState(true);

  // Catalog state
  const [topTracks, setTopTracks]         = useState<CatalogTrack[] | null>(null);
  const [tracksLoading, setTracksLoading] = useState(true);
  const [tracksError, setTracksError]     = useState('');

  const [discography, setDiscography]     = useState<CatalogDiscography | null>(null);
  const [albumsLoading, setAlbumsLoading] = useState(true);
  const [albumsError, setAlbumsError]     = useState('');

  const [artistRating, setArtistRating]   = useState<ArtistRating | null>(null);

  // Top songs from Listend logs. Apple Music's top songs are only the
  // fallback, for an artist with too few songs logged on Listend.
  const [listendTopSongs, setListendTopSongs] = useState<ArtistTopSongs | null>(null);
  const [tracksView, setTracksView]           = useState<'listend' | 'rated'>('rated');

  const [songsWaited, setSongsWaited]         = useState(false);

  const [bioExpanded, setBioExpanded]     = useState(false);
  const [activeDiscTab, setActiveDiscTab] = useState<DiscTab>('albums');
  const [discSortKey, setDiscSortKey]     = useState<SortKey>('release_new');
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
    const artistLower = artistName.toLowerCase();
    for (const logged of loggedAlbums) {
      ids.add(logged.id);
      if (logged.artist.toLowerCase() === artistLower) titles.add(editionlessTitle(logged.title));
    }
    return (album: { id: string; title: string }) => ids.has(album.id) || titles.has(editionlessTitle(album.title));
  }, [loggedAlbums, artistName]);
  const listenedCount = albumsOnly.filter(loggedMatch).length;
  const listenedPct  = totalAlbums === 0 ? null : Math.round((listenedCount / totalAlbums) * 100);

  const hasScore    = !!artistRating?.eligible && artistRating.score !== null;
  const hasListened = listenedPct !== null;

  const sectionBg   = isDark ? '#241811' : '#fff';
  const borderColor = isDark ? '#3a2820' : '#E6DDCF';
  const mutedText   = colors.subtext;
  // The top takes its colour from the artist photo; until that's known (or if
  // the photo isn't Apple's) it's just the normal background.
  const photoColors = useCoverColors(artworkUrl);
  const hero = photoColors ?? {
    bg: colors.background, text: colors.text, subtext: colors.subtext, chip: sectionBg, off: borderColor, isDark,
  };

  const GRID_PAD = 20;
  const CARD_SIZE = 120;

  // ── Discography sort data — same sources as My Listend / Want to Listen ────
  // Every release across all four tabs, so switching tab never re-asks.
  const allReleases = useMemo(() => discography
    ? [...discography.albums, ...discography.epsAndMixtapes, ...discography.collections, ...discography.live]
    : [], [discography]);

  // Community avg rating + popularity, loaded the first time one of those sorts
  // is picked. Keyed on the discography so pushing a new artist re-asks.
  const statsFor = useRef<CatalogDiscography | null>(null);
  useEffect(() => {
    if (!COMMUNITY_SORTS.has(discSortKey) || !discography || statsFor.current === discography) return;
    if (allReleases.length === 0) return;
    statsFor.current = discography;
    let cancelled = false, done = false;
    fetchCommunityStats(allReleases.map(a => ({ title: a.title, artist: artistName })))
      .then(map => { done = true; if (!cancelled) setDiscStats(map); })
      .catch(() => { statsFor.current = null; });
    // Only a fetch cut off mid-flight needs to run again.
    return () => { cancelled = true; if (!done) statsFor.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discSortKey, discography]);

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
    setDiscSortKey('release_new');
  }, [artistName]);

  const discSortLoading =
    (COMMUNITY_SORTS.has(discSortKey) && discStats === null) ||
    (DURATION_SORTS.has(discSortKey) && discDurations === null);

  const sortedDiscItems = useMemo(() => {
    const items = (discography?.[activeDiscTab] ?? []).map(a => {
      const stats = discStats?.get(communityStatsKey(a.title, artistName));
      return {
        ...a,
        artist: artistName,
        durationMs: discDurations?.[a.id],
        communityAvgRating: stats?.avg,
        communityRatingCount: stats?.count,
      };
    });
    // Newest first underneath, so ties (and releases with no data, which every
    // stat sort puts last) still read in release order.
    items.sort((a, b) => b.year - a.year);
    return applySort(items, discSortKey);
  }, [discography, activeDiscTab, discSortKey, discStats, discDurations, artistName]);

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
    setAboutLoading(true);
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
      .catch(err => console.warn('[artist-detail] about error:', String(err)))
      .finally(() => { if (!cancelled) setAboutLoading(false); });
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
        .catch(err => console.warn('[artist-detail] rating error:', String(err)));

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
      params: { id: album.id, title: album.title, artist: artistName, year: String(album.year), artworkUrl: album.artworkUrl },
    });
  }

  function renderAlbumRow(items: typeof sortedDiscItems) {
    if (!items.length) return null;
    return (
      <ScrollView
        // Remount on a new tab or order so the row starts back at the first card.
        key={`${activeDiscTab}:${discSortKey}`}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={sc.albumRowContent}>
        {items.map(album => (
          <Pressable
            key={album.id}
            style={({ pressed }) => [sc.albumCard, { opacity: pressed ? 0.7 : 1 }]}
            onPress={() => handleAlbumPress(album)}>
            {album.artworkUrl ? (
              <ExpoImage source={{ uri: album.artworkUrl }} style={sc.albumArt} contentFit="cover" cachePolicy="disk" transition={200} />
            ) : (
              <View style={[sc.albumArt, { backgroundColor: '#2a1e14', justifyContent: 'center', alignItems: 'center' }]}>
                <FontAwesome name="music" size={24} color="#4a3020" />
              </View>
            )}
            <Text style={[sc.albumTitle, { color: colors.text }]} numberOfLines={2}>
              {loggedMatch(album) && <ListendMark size={12} />}{album.title}
            </Text>
            <Text style={[sc.albumYear, { color: colors.subtext }]}>{album.year > 0 ? album.year : ''}</Text>
          </Pressable>
        ))}
      </ScrollView>
    );
  }

  function handleSimilarArtistPress(sim: ArtistAbout['similar'][number]) {
    router.push({
      pathname: '/artist-detail',
      params: { name: sim.name, ...(sim.id ? { id: sim.id } : {}), ...(sim.imageUrl ? { artworkUrl: sim.imageUrl } : {}) },
    });
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    <CoverStatusBar cover={photoColors} />
    <Stack.Screen options={{ headerStyle: { backgroundColor: hero.bg }, headerTintColor: hero.text, headerShadowVisible: false }} />
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[sc.container, { paddingHorizontal: GRID_PAD }]}
      showsVerticalScrollIndicator={false}>

      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[sc.heroOverscroll, { backgroundColor: hero.bg }]} />

      {/* ── 1. Artist header ─────────────────────────────────────────────────── */}
      <View style={[sc.header, { backgroundColor: hero.bg }]}>
        <Pressable
          style={sc.heartBtn}
          onPress={handleToggleLike}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FontAwesome
            name={liked ? 'heart' : 'heart-o'}
            size={22}
            color={hero.text}
          />
          {artistLikeCount !== null && (
            <Text style={[sc.heartCount, { color: hero.text }]}>
              {artistLikeCount}
            </Text>
          )}
        </Pressable>
        {artworkUrl ? (
          <ExpoImage source={{ uri: artworkUrl }} style={sc.avatar} contentFit="cover" cachePolicy="disk" transition={200} />
        ) : (
          <View style={[sc.avatar, sc.avatarPlaceholder]}>
            <Text style={sc.avatarInitial}>{(artistName || '?').charAt(0)}</Text>
          </View>
        )}
        <Text style={[sc.name, { color: hero.text }]}>{artistName}</Text>
        {/* Two stats side by side: what the community thinks of this artist on
            the left, how much of them you've heard on the right. Stacked, the
            two figures read as the same kind of number. The bar under them is
            how far through their albums you are. */}
        {(hasScore || hasListened) && (
          <View style={sc.statsRow}>
            {hasScore && (
              <View style={sc.statCol}>
                <Text style={[sc.statValue, { color: hero.text }]}>{artistRating!.score!.toFixed(1)}</Text>
                <Text style={[sc.statLabel, { color: hero.subtext }]}>Discography score</Text>
              </View>
            )}
            {hasScore && hasListened && <View style={[sc.statDivider, { backgroundColor: hero.off }]} />}
            {hasListened && (
              <View style={sc.statCol}>
                <Text style={[sc.statValue, { color: hero.text }]}>{listenedCount} of {totalAlbums}</Text>
                <Text style={[sc.statLabel, { color: hero.subtext }]}>You've Listend</Text>
              </View>
            )}
          </View>
        )}
        {hasListened && (
          <View
            style={[sc.progressTrack, { backgroundColor: hero.off }]}
            accessibilityLabel={`You've listened to ${listenedPct}% of their albums`}>
            <View style={[sc.progressFill, { width: `${listenedPct}%`, backgroundColor: hero.text }]} />
          </View>
        )}
        {!hasScore && artistRating && artistRating.ratedAlbumCount > 0 ? (
          <Text style={[sc.ratingLocked, { color: hero.subtext }]}>
            {`Discography score unlocks once ${artistRating.minAlbums} of their albums have ${artistRating.minAlbumRatings}+ ratings`}
          </Text>
        ) : null}
        {aboutLoading ? (
          <ActivityIndicator size="small" color={hero.text} style={{ marginTop: 8 }} />
        ) : null}
      </View>

      {/* ── 2. About (collapsible bio) ────────────────────────────────────────── */}
      {about?.bio ? (
        <View style={[sc.section, { backgroundColor: sectionBg }]}>
          <SectionHeader label="About" color={colors.text} />
          <Text
            style={[sc.bioText, { color: colors.text }]}
            numberOfLines={bioExpanded ? undefined : 3}>
            {about.bio}
          </Text>
          <View style={sc.bioFoot}>
            <Pressable onPress={() => setBioExpanded(v => !v)} hitSlop={8}>
              <Text style={[sc.bioToggle, { color: isDark ? '#D4A017' : '#805E00' }]}>{bioExpanded ? 'Show less' : 'Read more'}</Text>
            </Pressable>
            {bioExpanded && about.source && (
              <Pressable disabled={!about.sourceUrl} onPress={() => about.sourceUrl && Linking.openURL(about.sourceUrl)} hitSlop={8}>
                <Text style={{ fontSize: 12, color: colors.subtext }}>From {about.source}</Text>
              </Pressable>
            )}
          </View>
        </View>
      ) : null}

      {/* ── 3. Top Tracks ────────────────────────────────────────────────────── */}
      <SectionHeader label="Top Tracks" color={colors.text} />
      <View style={[sc.section, { backgroundColor: sectionBg, paddingVertical: 6 }]}>
        {trackTabs.length > 0 && (
          <View style={[sc.discTabBar, { marginTop: 8, marginBottom: 4 }]}>
            {trackTabs.map(([key, label]) => {
              const active = activeTrackTab?.[0] === key;
              return (
                <Pressable key={key} style={[sc.discTab, { backgroundColor: isDark ? '#3a2820' : '#EFE7DA' }, active && sc.discTabActive]} onPress={() => setTracksView(key)}>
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
              last={i === listendSongs.length - 1}
              title={song.title}
              sub={song.albumTitle}
              artworkUrl={song.artworkUrl}
              right={activeTrackTab?.[0] === 'rated'
                ? <View style={sc.trackRating}><CompactRating value={song.avg} average /></View>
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
              borderColor={borderColor}
              textColor={colors.text}
              subColor={colors.subtext}
            />
          ))
        ) : tracksLoading || (listendTopSongs === null && !songsWaited) ? (
          <ActivityIndicator size="small" color="#D4A017" style={{ marginVertical: 16 }} />
        ) : tracksError ? (
          <Text style={[sc.empty, { color: mutedText }]}>No tracks available</Text>
        ) : topTracks && topTracks.length > 0 ? (
          topTracks.slice(0, 5).map((track, i) => (
            <TrackRow
              key={track.id}
              index={i}
              last={i === Math.min(topTracks.length, 5) - 1}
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
              borderColor={borderColor}
              textColor={colors.text}
              subColor={colors.subtext}
            />
          ))
        ) : (
          <Text style={[sc.empty, { color: mutedText }]}>No tracks available</Text>
        )}
      </View>

      {/* ── 4. Discography ───────────────────────────────────────────────────── */}
      <View style={sc.openSection}>
        <View style={[sc.discHeader, { paddingHorizontal: GRID_PAD }]}>
          <SectionHeader label="Discography" color={colors.text} />
          {!albumsLoading && !albumsError && allReleases.length > 0 && (
            <Pressable
              onPress={() => setDiscSortOpen(true)}
              hitSlop={8}
              style={({ pressed }) => [sc.discSortBtn, { backgroundColor: sectionBg, opacity: pressed ? 0.7 : 1 }]}>
              {discSortLoading
                ? <ActivityIndicator size="small" color="#D4A017" style={{ transform: [{ scale: 0.6 }], width: 12, height: 12 }} />
                : <Ionicons name="funnel-outline" size={12} color="#D4A017" />}
              <Text style={[sc.discSortText, { color: colors.text }]} numberOfLines={1}>{sortLabel(discSortKey)}</Text>
              <Ionicons name="chevron-down" size={10} color={colors.subtext} />
            </Pressable>
          )}
        </View>
        {albumsLoading ? (
          <ActivityIndicator size="small" color="#D4A017" style={{ marginVertical: 16 }} />
        ) : albumsError ? (
          <Text style={[sc.empty, { color: mutedText, paddingHorizontal: GRID_PAD }]}>Couldn't load this discography</Text>
        ) : (
          <>
            {/* Tab pills */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[sc.discTabBar, { paddingHorizontal: GRID_PAD }]}
              style={{ marginBottom: 12 }}>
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
              ? renderAlbumRow(sortedDiscItems)
              : <Text style={[sc.empty, { color: mutedText, paddingHorizontal: GRID_PAD }]}>Nothing here yet</Text>}
          </>
        )}
      </View>

      {/* ── 5. Similar Artists ────────────────────────────────────────────────── */}
      {about?.similar && about.similar.length > 0 ? (
        <View style={sc.openSection}>
          <View style={{ paddingHorizontal: GRID_PAD }}><SectionHeader label="Similar Artists" color={colors.text} /></View>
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
                    <View style={[sc.similarAvatar, { backgroundColor: isDark ? '#2a1e14' : '#e0e0e0', justifyContent: 'center', alignItems: 'center' }]}>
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

    </ScrollView>

    <SortSheet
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

const sc = StyleSheet.create({
  container: { paddingTop: 0, paddingBottom: 48 },

  // Header
  header: { alignItems: 'center', marginHorizontal: -20, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 24, marginBottom: 22 },
  heroOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },
  heartBtn: { position: 'absolute', top: 4, right: 20, zIndex: 10, padding: 4, flexDirection: 'row', alignItems: 'center', gap: 7 },
  heartCount: { fontSize: 15, fontWeight: '700' },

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

  avatar: { width: 150, height: 150, borderRadius: 75 },
  avatarPlaceholder: { backgroundColor: '#2a1e14', justifyContent: 'center', alignItems: 'center' },
  avatarInitial: { color: '#D4A017', fontSize: 44, fontWeight: '700' },
  name: { marginTop: 14, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, textAlign: 'center' },
  // Each column takes exactly half the row via flex, rather than sizing to its
  // own label — "DISCOGRAPHY SCORE" is much wider than "YOU'VE LISTEND", so
  // content-sized columns put the divider off-centre and the whole header
  // reads lopsided.
  statsRow: { flexDirection: 'row', alignItems: 'flex-start', alignSelf: 'stretch', marginTop: 14, paddingHorizontal: 8 },
  statCol:      { flex: 1, alignItems: 'center', gap: 3 },
  statLabel: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  statValue: { fontSize: 26, fontWeight: '800', letterSpacing: -0.8 },
  progressTrack: { width: 270, maxWidth: '100%', height: 6, borderRadius: 3, marginTop: 14, overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  // Fixed height, vertically centred: stretching it made it overhang the
  // two-line left column with nothing beside it.
  statDivider: { width: 1, height: 42, alignSelf: 'center' },
  ratingLocked: { fontSize: 12, marginTop: 10, textAlign: 'center', paddingHorizontal: 24, lineHeight: 17 },
  listeners: { marginTop: 4, fontSize: 13 },

  // Error
  errorText: { fontSize: 12, paddingVertical: 8, lineHeight: 17 },

  // Sections
  section: { width: '100%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 14, marginBottom: 24 },
  // No card: rows run off the edge of the screen.
  openSection: { marginHorizontal: -20, marginBottom: 24 },
  sectionLabel: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, marginBottom: 10 },
  empty: { fontSize: 13, paddingVertical: 12 },

  // Tracks
  trackRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  trackNum: { width: 18, fontSize: 15, fontWeight: '800', marginRight: 10 },
  trackArt: { width: 42, height: 42, borderRadius: 5, marginRight: 12 },
  trackInfo: { flex: 1, gap: 2 },
  trackTitle: { fontSize: 15, fontWeight: '700' },
  trackSub: { fontSize: 12 },
  trackDuration: { fontSize: 13, marginLeft: 8 },
  trackRating: { marginLeft: 8 },

  // Discography tabs
  discTabBar: { flexDirection: 'row', gap: 8 },
  discTab: { paddingHorizontal: 14, height: 34, justifyContent: 'center', borderRadius: 17 },
  discTabActive: { backgroundColor: '#D4A017' },
  discTabText: { fontSize: 13, fontWeight: '700' },
  discTabTextActive: { color: '#1A0F0A' },

  // Discography carousel
  discGroupLabel: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 },
  albumRowContent: { paddingLeft: 20, paddingRight: 8 },
  albumCard: { width: 120, marginRight: 12 },
  albumArt: { width: 120, height: 120, borderRadius: 8 },
  // Same headset mark as the Listend badge on every other album grid.
  albumTitle: { fontSize: 13, fontWeight: '700', marginTop: 7, lineHeight: 17 },
  albumYear: { fontSize: 12, marginTop: 2 },

  // Discography sort button — sits on the section label's line
  discHeader:   { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  discSortBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, height: 28, borderRadius: 14, marginTop: -3 },
  discSortText: { fontSize: 12, fontWeight: '600', maxWidth: 170 },

  // Bio
  bioText: { fontSize: 14, lineHeight: 22 },
  bioFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8 },
  bioToggle: { fontSize: 13, fontWeight: '700' },

  // Similar artists
  similarScroll: { paddingHorizontal: 16 },
  similarChip: { width: 80, alignItems: 'center', marginHorizontal: 4, gap: 6 },
  similarAvatar: { width: 56, height: 56, borderRadius: 28 },
  similarInitial: { fontSize: 20, fontWeight: '700' },
  similarName: { fontSize: 11, textAlign: 'center', lineHeight: 14 },
});
