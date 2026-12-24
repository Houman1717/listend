import { useState, useCallback, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  FlatList,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  AppState,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { CatalogAlbum, CatalogTrack, CatalogArtist } from '@/context/CatalogService';
import { discoverSections } from '@/context/discoverSections';
import { openSongPage } from '@/lib/openSong';
import { useAlbums } from '@/context/AlbumsContext';
import { FLIP_POOL } from '@/constants/FlipPool';
import { ListendMark } from '@/components/AlbumGridCard';
import { SongChartList } from '@/components/SongChartList';
import { RankCorner } from '@/components/ListChrome';
import { useCoverCard } from '@/hooks/useCoverColors';

// ─── Backend URL ──────────────────────────────────────────────────────────────

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

// ─── Types ────────────────────────────────────────────────────────────────────

interface FeaturedPlaylist {
  id: string;
  name: string;
  emoji: string;
  description: string;
  albumCount: number;
  artworkUrls: string[];
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface FeaturedPlaylist {
  id: string;
  name: string;
  emoji: string;
  description: string;
  albumCount: number;
  artworkUrls: string[];
}

// ─── Static lists ─────────────────────────────────────────────────────────────

const DECADES = ['2020s', '2010s', '2000s', '1990s', '1980s', '1970s', '1960s', '1950s'];
const GENRES = [
  'Pop', 'Hip-Hop / Rap', 'R&B / Soul', 'Rock', 'Electronic',
  'Reggaeton', 'Indie / Alternative', 'Country', 'Metal',
  'Afrobeats', 'Reggae', 'Jazz', 'Folk / Singer-Songwriter', 'Classical', 'Blues',
];

const GENRE_DISPLAY_NAMES: Record<string, string> = {
  'Reggaeton': 'Latin',
};

// Each row loads on its own. They used to share one Promise.all with no
// timeouts, so a single stalled request — a slow server, or a connection that
// died while the app was in the background — left every row on placeholders,
// and the tab only re-asked once New Releases came back empty.
type SectionKey = 'newReleases' | 'popular' | 'topRated' | 'topArtists' | 'highestRatedSongs';
const SECTION_PATHS: Record<SectionKey, string> = {
  newReleases:       '/discover/new-releases',
  popular:           '/api/discover/community-popular',
  topRated:          '/api/discover/community-top-rated',
  topArtists:        '/api/discover/community-top-artists',
  highestRatedSongs: '/api/discover/community-highest-rated-songs',
};
const SECTION_KEYS = Object.keys(SECTION_PATHS) as SectionKey[];
const REQUEST_TIMEOUT_MS = 15000;

async function fetchJsonWithTimeout(path: string): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const r = await fetch(`${API_URL}${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`${path} → ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

// One request per row at a time, shared by focus loads and pull-to-refresh.
// Two tries; true if the row now has fresh data.
const sectionLoads = new Map<SectionKey, Promise<boolean>>();
function loadSection(key: SectionKey): Promise<boolean> {
  let p = sectionLoads.get(key);
  if (!p) {
    p = (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const data = await fetchJsonWithTimeout(SECTION_PATHS[key]);
          if (Array.isArray(data)) { (discoverSections as any)[key] = data; return true; }
        } catch (err: any) {
          console.warn(`[Discover] ${key} attempt ${attempt + 1} failed:`, err?.message ?? err);
        }
      }
      return false;
    })().finally(() => sectionLoads.delete(key));
    sectionLoads.set(key, p);
  }
  return p;
}

// ─── Card sizes ───────────────────────────────────────────────────────────────

const CARD_SIZE   = 150;
const NEW_COVER   = 136;
const NEW_CARD    = NEW_COVER + 16;
const STACK_COVER = 92;
const STACK_STEP  = 65; // the third cover ends flush with the card's padding
const ARTIST_SIZE = 90;
const FALLBACK_BG = '#2e2018';

const PLACEHOLDER_COLORS = ['#2e2018', '#3a2818', '#2a1e14', '#1c1410', '#241808', '#1e1610', '#2c2015', '#2a1c12', '#321e14', '#281a10'];

// ─── Featured Playlist card ───────────────────────────────────────────────────

// Three covers fanned across the card, each behind the last, on the front cover's colour.
function CoverStack({ urls }: { urls: string[] }) {
  return (
    <View style={{ height: STACK_COVER }}>
      {urls.slice(0, 3).map((url, i) => {
        const size = STACK_COVER - i * 12;
        return (
          <ExpoImage
            key={i}
            source={{ uri: url }}
            style={{ position: 'absolute', left: i * STACK_STEP, top: i * 6, zIndex: 3 - i, width: size, height: size, borderRadius: 10, backgroundColor: FALLBACK_BG }}
            contentFit="cover"
            cachePolicy="disk"
          />
        );
      })}
    </View>
  );
}

function FeaturedPlaylistCard({ playlist, isDark, onPress }: { playlist: FeaturedPlaylist; isDark: boolean; onPress: () => void }) {
  const c = useCoverCard(playlist.artworkUrls[0], isDark);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [fp.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <CoverStack urls={playlist.artworkUrls} />
      <Text style={[fp.name, { color: c.text }]} numberOfLines={1}>{playlist.name}</Text>
      <Text style={[fp.albumCount, { color: c.subtext }]}>{playlist.albumCount} albums</Text>
    </Pressable>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function Section({ title, onSeeAll, children }: { title: string; onSeeAll?: () => void; children: React.ReactNode }) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <Text style={[s.sectionLabel, { color: colors.text }]}>{title}</Text>
        {onSeeAll && (
          <Pressable onPress={onSeeAll} hitSlop={12} accessibilityRole="button" accessibilityLabel={`See all ${title}`} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Text style={[s.seeAll, { color: colorScheme === 'dark' ? '#D4A017' : '#805E00' }]}>See all</Text>
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

function ArtFallback({ size, radius, label }: { size: number; radius: number; label: string }) {
  return (
    <View style={[s.fallback, { width: size, height: size, borderRadius: radius }]}>
      <Text style={[s.fallbackText, { fontSize: size * 0.32 }]}>{label[0]?.toUpperCase()}</Text>
    </View>
  );
}

// ─── Cards ────────────────────────────────────────────────────────────────────

// Highest Rated and Most Listend: big covers with their place in the chart.
function RankedAlbumCard({ item, rank, isDark, isLogged, onPress }: { item: CatalogAlbum; rank: number; isDark: boolean; isLogged?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: CARD_SIZE, opacity: pressed ? 0.7 : 1 }]}>
      <View style={s.rankedCover}>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: CARD_SIZE, height: CARD_SIZE }} contentFit="cover" cachePolicy="disk" />
        ) : (
          <ArtFallback size={CARD_SIZE} radius={0} label={item.title} />
        )}
        <RankCorner rank={rank} />
      </View>
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={1}>
        {isLogged && <ListendMark />}{item.title}
      </Text>
      <Text style={[s.cardSub,   { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={1}>{item.artist}</Text>
    </Pressable>
  );
}

// New Releases: a card in the album's own colour, cover on top.
function NewReleaseCard({ item, isDark, isLogged, onPress }: { item: CatalogAlbum; isDark: boolean; isLogged?: boolean; onPress: () => void }) {
  const c = useCoverCard(item.artworkUrl, isDark);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.newCard, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={s.newCover} contentFit="cover" cachePolicy="disk" />
      ) : (
        <ArtFallback size={NEW_COVER} radius={12} label={item.title} />
      )}
      <View style={s.newInfo}>
        <Text style={[s.newTitle, { color: c.text }]} numberOfLines={1}>{isLogged && <ListendMark color={c.text} />}{item.title}</Text>
        <Text style={[s.newArtist, { color: c.subtext }]} numberOfLines={1}>{item.artist}</Text>
      </View>
    </Pressable>
  );
}

function ArtistCard({ item, isDark, onPress }: { item: CatalogArtist; isDark: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: ARTIST_SIZE, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: ARTIST_SIZE, height: ARTIST_SIZE, borderRadius: ARTIST_SIZE / 2 }} 
            contentFit="cover" cachePolicy="disk"
          />
      ) : (
        <ArtFallback size={ARTIST_SIZE} radius={ARTIST_SIZE / 2} label={item.name} />
      )}
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A', textAlign: 'center' }]} numberOfLines={1}>{item.name}</Text>
      <Text style={[s.cardSub,   { color: isDark ? '#a07850'   : '#7a5535', textAlign: 'center' }]} numberOfLines={1}>{item.genre}</Text>
    </Pressable>
  );
}

// ─── Placeholder row ─────────────────────────────────────────────────────────

function PlaceholderRow({ isDark, width = CARD_SIZE, height = CARD_SIZE }: { isDark: boolean; width?: number; height?: number }) {
  return (
    <FlatList
      horizontal
      data={PLACEHOLDER_COLORS}
      keyExtractor={(_, i) => String(i)}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      renderItem={({ index }) => (
        <View style={{ width, height, borderRadius: 14, backgroundColor: isDark ? PLACEHOLDER_COLORS[index] : '#EDE8E0' }} />
      )}
    />
  );
}

// ─── Rows (real data) ────────────────────────────────────────────────────

// A row whose request failed. An empty row draws the loading
// placeholders, so a failed row used to look like it was loading forever.
function RetryRow({ isDark, onRetry }: { isDark: boolean; onRetry: () => void }) {
  return (
    <Pressable
      onPress={onRetry}
      style={({ pressed }) => [s.retryRow, {
        backgroundColor: isDark ? '#241811' : '#EDE8E0',
        opacity: pressed ? 0.7 : 1,
      }]}>
      <Text style={[s.retryText, { color: isDark ? '#a07850' : '#7a5535' }]}>Couldn't load this right now</Text>
      <Text style={s.retryAction}>Tap to retry</Text>
    </Pressable>
  );
}

function RankedAlbumRow({ data, isDark, loggedIds, onAlbumPress }: {
  data: CatalogAlbum[];
  isDark: boolean;
  loggedIds: Set<string>;
  onAlbumPress: (album: CatalogAlbum) => void;
}) {
  if (data.length === 0) return <PlaceholderRow isDark={isDark} />;
  return (
    <FlatList
      horizontal
      data={data.slice(0, 10)}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      renderItem={({ item, index }) => (
        <RankedAlbumCard item={item} rank={index + 1} isDark={isDark} isLogged={loggedIds.has(item.id)} onPress={() => onAlbumPress(item)} />
      )}
    />
  );
}

// ─── Chip ────────────────────────────────────────────────────────────────────

// `solid` = gold with dark text, so the decade row reads apart from the genres.
function Chip({ label, onPress, isDark, solid }: { label: string; onPress: () => void; isDark: boolean; solid?: boolean }) {
  return (
    <Pressable
      style={({ pressed }) => [
        s.chip,
        { backgroundColor: solid ? '#D4A017' : isDark ? '#241811' : '#FFFFFF', opacity: pressed ? 0.7 : 1 },
      ]}
      onPress={onPress}>
      <Text style={[s.chipText, { color: !solid && isDark ? '#f5e6c8' : '#1A0F0A' }]}>{label}</Text>
    </Pressable>
  );
}

// ─── Flip a Record card ───────────────────────────────────────────────────────

// The record is one of the highest rated albums, a new one each day.
function dailyCover(topRated: CatalogAlbum[]): string | undefined {
  // Not #1: it already heads the Highest Rated row further down.
  const pool = topRated.slice(1, 15).filter(a => a.artworkUrl);
  const now = new Date();
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return pool.length ? pool[day % pool.length].artworkUrl : undefined;
}

// Gold in both themes, with the record sliding out of its sleeve and off the
// right edge. Cream vinyl in dark mode, where the black one melted into the page.
function FlipEntryCard({ isDark, onPress, coverUrl }: { isDark: boolean; onPress: () => void; coverUrl?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Flip a Record"
      style={({ pressed }) => [se.card, { opacity: pressed ? 0.88 : 1 }]}>
      <View style={[se.record, isDark && se.recordDark]}>
        <View style={[se.groove, isDark && se.grooveDark, { width: 104, height: 104 }]} />
        <View style={[se.groove, isDark && se.grooveDark, { width: 88, height: 88 }]} />
        <View style={[se.groove, isDark && se.grooveDark, { width: 72, height: 72 }]} />
        <ExpoImage source={coverUrl ? { uri: coverUrl } : undefined} style={se.label} contentFit="cover" cachePolicy="disk" />
        <View style={se.hole} />
      </View>
      <ExpoImage source={coverUrl ? { uri: coverUrl } : undefined} style={se.sleeve} contentFit="cover" cachePolicy="disk" transition={200} />

      <Text style={se.title}>Flip a Record</Text>
      <Text style={se.subtitle}>One of {FLIP_POOL.length.toLocaleString()} must hears</Text>
      <View style={se.pill}>
        <Text style={se.pillText}>Flip</Text>
      </View>
    </Pressable>
  );
}

const se = StyleSheet.create({
  card: { backgroundColor: '#D4A017', borderRadius: 18, overflow: 'hidden', height: 146, paddingLeft: 16, justifyContent: 'center', alignItems: 'flex-start' },
  title:    { fontSize: 20, fontWeight: '800', letterSpacing: -0.5, color: '#1A0F0A' },
  subtitle: { fontSize: 13, fontWeight: '500', color: '#1A0F0A', marginTop: 1 },
  pill:     { marginTop: 10, backgroundColor: '#1A0F0A', borderRadius: 15, height: 30, paddingHorizontal: 18, justifyContent: 'center' },
  pillText: { fontSize: 14, fontWeight: '700', color: '#F5ECD8' },
  sleeve: { position: 'absolute', right: 50, top: 12, width: 122, height: 122, borderRadius: 8, backgroundColor: '#1A0F0A' },
  record: {
    position: 'absolute', right: -14, top: 13,
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: '#1A0F0A', alignItems: 'center', justifyContent: 'center',
  },
  groove: { position: 'absolute', borderRadius: 60, borderWidth: 1, borderColor: '#3A2820' },
  recordDark: { backgroundColor: '#F5ECD8' },
  grooveDark: { borderColor: '#D9CBB0' },
  label:  { width: 48, height: 48, borderRadius: 24, backgroundColor: '#D4A017' },
  hole:   { position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: '#1A0F0A' },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function DiscoverScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { loggedAlbums } = useAlbums();
  const loggedIds = new Set(loggedAlbums.map((a) => a.id));

  const [newReleases,  setNewReleases]  = useState<CatalogAlbum[]>(discoverSections.newReleases);
  const [popular,      setPopular]      = useState<CatalogAlbum[]>(discoverSections.popular);
  const [topRated,     setTopRated]     = useState<CatalogAlbum[]>(discoverSections.topRated);
  const [topArtists,   setTopArtists]   = useState<CatalogArtist[]>(discoverSections.topArtists);
  const [highestRatedSongs, setHighestRatedSongs] = useState<CatalogTrack[]>(discoverSections.highestRatedSongs);
  const [featuredPlaylists, setFeaturedPlaylists] = useState<FeaturedPlaylist[]>([]);
  const [featuredLoading,   setFeaturedLoading]   = useState(true);

  // Rows with a request in flight — the only ones that show placeholders.
  const [pending, setPending] = useState<Set<SectionKey>>(
    () => new Set(SECTION_KEYS.filter(k => discoverSections[k].length === 0)));
  // Rows whose last request failed and still have nothing to show.
  const [failed, setFailed] = useState<Set<SectionKey>>(new Set());
  const [refreshing, setRefreshing] = useState(false);

  const loadSections = useCallback((keys: SectionKey[]) => {
    const setters: Record<SectionKey, (v: any[]) => void> = {
      newReleases: setNewReleases, popular: setPopular, topRated: setTopRated,
      topArtists: setTopArtists, highestRatedSongs: setHighestRatedSongs,
    };
    setPending(prev => new Set([...prev, ...keys]));
    return Promise.all(keys.map(key => loadSection(key)
      .then(ok => {
        if (ok) setters[key]([...discoverSections[key]]);
        setFailed(prev => {
          const next = new Set(prev);
          if (ok) next.delete(key); else next.add(key);
          return next;
        });
      })
      .finally(() => setPending(prev => { const next = new Set(prev); next.delete(key); return next; }))));
  }, []);

  const loadFeatured = useCallback(() =>
    fetchJsonWithTimeout('/api/featured-playlists')
      .then((data: FeaturedPlaylist[]) => { if (Array.isArray(data)) setFeaturedPlaylists(data); })
      .catch((err) => console.error('[Discover] featured-playlists failed:', err?.message ?? err))
      .finally(() => setFeaturedLoading(false)), []);

  // Every visit re-asks for any row that's still empty — not just New Releases.
  useFocusEffect(
    useCallback(() => {
      const missing = SECTION_KEYS.filter(k => discoverSections[k].length === 0);
      if (missing.length > 0) loadSections(missing);
      if (featuredPlaylists.length === 0) loadFeatured();
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [featuredPlaylists.length])
  );

  // Coming back to the app re-asks for any row still empty — the usual way a
  // request dies is the phone suspending the app while it was in flight.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      const missing = SECTION_KEYS.filter(k => discoverSections[k].length === 0);
      if (missing.length > 0) loadSections(missing);
    });
    return () => sub.remove();
  }, [loadSections]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    Promise.allSettled([loadSections(SECTION_KEYS), loadFeatured()])
      .finally(() => setRefreshing(false));
  }, [loadSections, loadFeatured]);

  function goToAlbum(album: CatalogAlbum) {
    router.push({ pathname: '/album-detail', params: { id: album.id, title: album.title, artist: album.artist, year: String(album.year), artworkUrl: album.artworkUrl } } as any);
  }
  function openSong(item: CatalogTrack) {
    openSongPage(router, { id: item.id, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl, releaseDate: item.releaseDate, albumId: item.albumId, albumTitle: item.albumTitle, durationMs: item.durationMs });
  }


  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.tint} colors={[colors.tint]} />
      }>

      {/* ── Flip a Record entry ── */}
      <View style={{ paddingHorizontal: 16 }}>
        <FlipEntryCard isDark={isDark} onPress={() => router.push('/flip-a-record' as any)} coverUrl={dailyCover(topRated)} />
      </View>

      {/* ── New Releases ── */}
      <Section title="New Releases" onSeeAll={() => router.push('/discover-new-releases' as any)}>
        {pending.has('newReleases') && newReleases.length === 0 ? (
          <PlaceholderRow isDark={isDark} width={NEW_CARD} height={NEW_CARD + 44} />
        ) : failed.has('newReleases') && newReleases.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['newReleases'])} />
        ) : (
          <FlatList
            horizontal
            data={newReleases.slice(0, 10)}
            keyExtractor={item => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
            renderItem={({ item }) => (
              <NewReleaseCard item={item} isDark={isDark} isLogged={loggedIds.has(item.id)} onPress={() => goToAlbum(item)} />
            )}
          />
        )}
      </Section>

      {/* ── Browse: genre + decade chips under one compact heading ── */}
      <Section title="Browse">
        <View style={{ gap: 10 }}>
          <FlatList
            horizontal
            data={GENRES}
            keyExtractor={(item) => item}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chipRow}
            ListHeaderComponent={<Text style={[s.chipRowLabel, { color: colors.text }]}>Genre</Text>}
            renderItem={({ item }) => (
              <Chip label={GENRE_DISPLAY_NAMES[item] ?? item} isDark={isDark} onPress={() => router.push({ pathname: '/discover-genre-grid', params: { genre: item } } as any)} />
            )}
          />
          <FlatList
            horizontal
            data={DECADES}
            keyExtractor={(item) => item}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chipRow}
            ListHeaderComponent={<Text style={[s.chipRowLabel, { color: colors.text }]}>Decade</Text>}
            renderItem={({ item }) => (
              <Chip label={item} isDark={isDark} solid onPress={() => router.push({ pathname: '/discover-decade-grid', params: { decade: item } } as any)} />
            )}
          />
        </View>
      </Section>

      {/* ── Highest Rated Albums ── */}
      <Section title="Highest Rated Albums" onSeeAll={() => router.push('/discover-top-rated' as any)}>
        {pending.has('topRated') && topRated.length === 0 ? (
          <PlaceholderRow isDark={isDark} />
        ) : failed.has('topRated') && topRated.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['topRated'])} />
        ) : (
          <RankedAlbumRow
            data={topRated}
            isDark={isDark}
            loggedIds={loggedIds}
            onAlbumPress={goToAlbum}
          />
        )}
      </Section>

      {/* ── Most Listend Albums ── */}
      <Section title="Most Listend Albums" onSeeAll={() => router.push('/discover-most-popular' as any)}>
        {pending.has('popular') && popular.length === 0 ? (
          <PlaceholderRow isDark={isDark} />
        ) : failed.has('popular') && popular.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['popular'])} />
        ) : (
          <RankedAlbumRow
            data={popular}
            isDark={isDark}
            loggedIds={loggedIds}
            onAlbumPress={goToAlbum}
          />
        )}
      </Section>

      {/* ── Top Artists ── */}
      <Section title="Top Artists" onSeeAll={() => router.push('/discover-top-artists' as any)}>
        {pending.has('topArtists') && topArtists.length === 0 ? (
          <View style={s.loader}><ActivityIndicator color="#D4A017" /></View>
        ) : failed.has('topArtists') && topArtists.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['topArtists'])} />
        ) : (
          <FlatList
            horizontal
            data={topArtists.slice(0, 10)}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
            renderItem={({ item }) => (
              <ArtistCard
                item={item}
                isDark={isDark}
                onPress={() => router.push({ pathname: '/artist-detail', params: { id: item.id, name: item.name, artworkUrl: item.artworkUrl } } as any)}
              />
            )}
          />
        )}
      </Section>

      {/* ── Featured Playlists ── */}
      <View style={s.section}>
        <View style={fp.sectionHeader}>
          <Text style={[s.sectionLabel, { color: colors.text }]}>Featured Playlists</Text>
          <View style={fp.badge}><Text style={fp.badgeText}>✦ by Listend</Text></View>
        </View>
        {featuredLoading && featuredPlaylists.length === 0 ? (
          <View style={s.loader}><ActivityIndicator color="#D4A017" /></View>
        ) : (
          <FlatList
            horizontal
            data={featuredPlaylists}
            keyExtractor={pl => pl.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={fp.scrollContent}
            renderItem={({ item: pl }) => (
              <FeaturedPlaylistCard
                playlist={pl}
                isDark={isDark}
                onPress={() =>
                  router.push({
                    pathname: '/discover-featured-playlist',
                    params: { id: pl.id, name: pl.name, emoji: pl.emoji, description: pl.description, artworkUrlsJson: JSON.stringify(pl.artworkUrls) },
                  } as any)
                }
              />
            )}
          />
        )}
      </View>

      {/* ── Highest Rated Songs ── */}
      <Section title="Highest Rated Songs" onSeeAll={() => router.push({ pathname: '/discover-top-songs', params: { kind: 'rated' } } as any)}>
        {pending.has('highestRatedSongs') && highestRatedSongs.length === 0 ? (
          <View style={s.loader}><ActivityIndicator color="#D4A017" /></View>
        ) : failed.has('highestRatedSongs') && highestRatedSongs.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['highestRatedSongs'])} />
        ) : (
          <SongChartList songs={highestRatedSongs} isDark={isDark} onPress={openSong} />
        )}
      </Section>

      {/* Most Listend Songs was a row here too, under Highest Rated Songs — taken
          out 2026-10-20 as too much next to Home's weekly songs row. To bring it
          back: add mostListendSongs → /api/discover/community-most-listend-songs to
          SECTION_PATHS (and its state + setter), and copy the section above with
          that list and kind 'listend' (the server route and See More screen still
          support it). */}
    </ScrollView>
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  content: { paddingTop: 20, paddingBottom: 48, gap: 32 },


  section:      { gap: 12 },
  retryRow:     { marginHorizontal: 16, height: 88, borderRadius: 10, alignItems: 'center', justifyContent: 'center', gap: 4 },
  retryText:    { fontSize: 13 },
  retryAction:  { fontSize: 13, fontWeight: '700', color: '#D4A017' },
  sectionLabel: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  seeAll:       { fontSize: 14, fontWeight: '700' },
  loader:       { height: CARD_SIZE, justifyContent: 'center', alignItems: 'center' },
  row:          { paddingHorizontal: 16, gap: 12 },

  card: { gap: 5 },

  fallback:     { backgroundColor: FALLBACK_BG, justifyContent: 'center', alignItems: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.4)', fontWeight: '700' },

  cardTitle: { fontSize: 13, fontWeight: '600' },
  cardSub:   { fontSize: 12 },
  rankedCover: { width: CARD_SIZE, height: CARD_SIZE, borderRadius: 14, overflow: 'hidden' },

  newCard:   { width: NEW_CARD, padding: 8, borderRadius: 18 },
  newCover:  { width: NEW_COVER, height: NEW_COVER, borderRadius: 12 },
  newInfo:   { paddingHorizontal: 4, paddingTop: 9, paddingBottom: 4 },
  newTitle:  { fontSize: 14, fontWeight: '700' },
  newArtist: { fontSize: 13, marginTop: 1 },

  chip:         { paddingHorizontal: 16, height: 38, justifyContent: 'center', borderRadius: 19 },
  chipText:     { fontSize: 14, fontWeight: '700' },
  chipRow:      { paddingHorizontal: 16, gap: 8, alignItems: 'center' },
  // Fixed width so the Genre / Decade chips start on the same vertical line
  chipRowLabel: { width: 58, fontSize: 14, fontWeight: '700' },
});

// ─── Featured Playlist card styles ───────────────────────────────────────────

const fp = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 8,
  },
  scrollContent: { paddingHorizontal: 16, gap: 10 },
  card:       { width: 230, padding: 16, borderRadius: 18 },
  name:       { fontSize: 17, fontWeight: '800', letterSpacing: -0.3, marginTop: 12 },
  albumCount: { fontSize: 13, marginTop: 2 },
  badge: {
    backgroundColor: '#D4A017',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { color: '#1A0F0A', fontSize: 10, fontWeight: '700' },
});

// ─── Flip entry card styles ───────────────────────────────────────────────────
