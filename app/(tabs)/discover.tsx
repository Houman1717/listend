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

const CARD_SIZE   = 120;
const ARTIST_SIZE = 90;
const FALLBACK_BG = '#2e2018';

const PLACEHOLDER_COLORS = ['#2e2018', '#3a2818', '#2a1e14', '#1c1410', '#241808', '#1e1610', '#2c2015', '#2a1c12', '#321e14', '#281a10'];

// ─── Featured Playlist card ───────────────────────────────────────────────────

function FeaturedPlaylistMosaic({ urls, size }: { urls: string[]; size: number }) {
  const half = size / 2;
  const slots = Array.from({ length: 4 }, (_, i) => urls[i] ?? null);
  return (
    <View style={{ width: size, height: size, borderRadius: 10, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap' }}>
      {slots.map((url, i) => (
        <View key={i} style={{ width: half, height: half }}>
          {url ? (
            <ExpoImage source={{ uri: url }} style={{ width: half, height: half }} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={{ width: half, height: half, backgroundColor: FALLBACK_BG }} />
          )}
        </View>
      ))}
    </View>
  );
}

function FeaturedPlaylistCard({ playlist, isDark, onPress }: { playlist: FeaturedPlaylist; isDark: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [
        fp.card,
        {
          backgroundColor: isDark ? '#241811' : '#FFFFFF',
          borderColor: isDark ? '#3A2818' : '#DDD5C8',
          opacity: pressed ? 0.85 : 1,
        },
      ]}>
      <FeaturedPlaylistMosaic urls={playlist.artworkUrls} size={88} />
      <View style={fp.info}>
        <Text style={[fp.name, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={1}>
          {playlist.name}
        </Text>
        <Text style={[fp.desc, { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={2}>
          {playlist.description}
        </Text>
        <Text style={[fp.albumCount, { color: isDark ? '#6B4C35' : '#A08060' }]}>
          {playlist.albumCount} albums
        </Text>
      </View>
    </Pressable>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  return (
    <View style={s.section}>
      <Text style={[s.sectionLabel, { color: colors.text }]}>{title}</Text>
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

function AlbumCard({ item, isDark, isLogged, onPress }: { item: CatalogAlbum; isDark: boolean; isLogged?: boolean; onPress?: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: CARD_SIZE, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: CARD_SIZE, height: CARD_SIZE, borderRadius: 6 }} 
            contentFit="cover" cachePolicy="disk"
          />
        ) : (
          <ArtFallback size={CARD_SIZE} radius={6} label={item.title} />
        )}
      </View>
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={1}>
        {isLogged && <ListendMark />}{item.title}
      </Text>
      <Text style={[s.cardSub,   { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={1}>{item.artist}</Text>
    </Pressable>
  );
}

function SongCard({ item, index, isDark, onPress }: { item: CatalogTrack; index: number; isDark: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: CARD_SIZE, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: CARD_SIZE, height: CARD_SIZE, borderRadius: 6 }} 
            contentFit="cover" cachePolicy="disk"
          />
        ) : (
          <ArtFallback size={CARD_SIZE} radius={6} label={item.title} />
        )}
      </View>
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={1}>{item.title}</Text>
      <Text style={[s.cardSub,   { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={1}>{item.artist}</Text>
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

// ─── See More button ──────────────────────────────────────────────────────────

function SeeMoreButton({ onPress, isDark, size = CARD_SIZE, circular = false }: { onPress: () => void; isDark: boolean; size?: number; circular?: boolean }) {
  return (
    <Pressable
      style={({ pressed }) => [
        s.seeMoreBtn,
        {
          width: size,
          height: size,
          borderRadius: circular ? size / 2 : 6,
          backgroundColor: isDark ? '#241811' : '#EDE8E0',
          opacity: pressed ? 0.7 : 1,
        },
      ]}
      onPress={onPress}>
      <Text style={[s.seeMoreText, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>See{'\n'}More</Text>
    </Pressable>
  );
}

// ─── Placeholder row ─────────────────────────────────────────────────────────

function PlaceholderRow({ isDark, onSeeMore }: { isDark: boolean; onSeeMore: () => void }) {
  return (
    <FlatList
      horizontal
      data={PLACEHOLDER_COLORS}
      keyExtractor={(_, i) => String(i)}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      renderItem={({ index }) => (
        <View style={[s.placeholderCard, { backgroundColor: isDark ? PLACEHOLDER_COLORS[index] : '#EDE8E0' }]} />
      )}
      ListFooterComponent={<SeeMoreButton onPress={onSeeMore} isDark={isDark} />}
      ListFooterComponentStyle={{ marginLeft: 12 }}
    />
  );
}

// ─── Album row (real data) ────────────────────────────────────────────────────

// A row whose request failed. An empty AlbumRow draws the loading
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

function AlbumRow({
  data,
  isDark,
  loggedIds,
  onAlbumPress,
  onSeeMore,
}: {
  data: CatalogAlbum[];
  isDark: boolean;
  loggedIds: Set<string>;
  onAlbumPress: (album: CatalogAlbum) => void;
  onSeeMore: () => void;
}) {
  if (data.length === 0) return <PlaceholderRow isDark={isDark} onSeeMore={onSeeMore} />;
  return (
    <FlatList
      horizontal
      data={data.slice(0, 10)}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.row}
      renderItem={({ item }) => (
        <AlbumCard item={item} isDark={isDark} isLogged={loggedIds.has(item.id)} onPress={() => onAlbumPress(item)} />
      )}
      ListFooterComponent={<SeeMoreButton onPress={onSeeMore} isDark={isDark} />}
      ListFooterComponentStyle={{ marginLeft: 12 }}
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

// ─── Bird's-eye turntable icon ────────────────────────────────────────────────

// White lines vanish on the light card, so light mode draws in warm brown.
// The record's label is one of the ten highest rated albums, a new one each day.
function dailyLabel(topRated: CatalogAlbum[]): string | undefined {
  // Not #1: it already heads the Highest Rated row just below.
  const pool = topRated.slice(1, 15).filter(a => a.artworkUrl);
  const now = new Date();
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return pool.length ? pool[day % pool.length].artworkUrl : undefined;
}

// Gold in both themes. The record hangs off the right edge with a cover for its
// label; gold label until there is one. Cream vinyl in dark mode, where the
// black one melted into the page.
function FlipEntryCard({ isDark, onPress, labelUrl }: { isDark: boolean; onPress: () => void; labelUrl?: string }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Flip a Record"
      style={({ pressed }) => [se.card, { opacity: pressed ? 0.88 : 1 }]}>
      <View style={[se.record, isDark && se.recordDark]}>
        <View style={[se.groove, isDark && se.grooveDark, { width: 118, height: 118 }]} />
        <View style={[se.groove, isDark && se.grooveDark, { width: 98, height: 98 }]} />
        <View style={[se.groove, isDark && se.grooveDark, { width: 78, height: 78 }]} />
        {labelUrl
          ? <ExpoImage source={{ uri: labelUrl }} style={se.label} contentFit="cover" cachePolicy="disk" transition={200} />
          : <View style={se.label} />}
        <View style={se.hole} />
      </View>

      <Text style={se.title}>Flip a Record</Text>
      <Text style={se.subtitle}>One of {FLIP_POOL.length.toLocaleString()} must hears</Text>
      <View style={se.pill}>
        <Text style={se.pillText}>Flip</Text>
      </View>
    </Pressable>
  );
}

const se = StyleSheet.create({
  card: { backgroundColor: '#D4A017', borderRadius: 18, overflow: 'hidden', paddingHorizontal: 16, paddingVertical: 14, alignItems: 'flex-start' },
  title:    { fontSize: 20, fontWeight: '800', letterSpacing: -0.5, color: '#1A0F0A' },
  subtitle: { fontSize: 13, fontWeight: '500', color: '#1A0F0A', marginTop: 1 },
  pill:     { marginTop: 10, backgroundColor: '#1A0F0A', borderRadius: 15, height: 30, paddingHorizontal: 18, justifyContent: 'center' },
  pillText: { fontSize: 14, fontWeight: '700', color: '#F5ECD8' },
  record: {
    position: 'absolute', right: -28, top: '50%', marginTop: -56,
    width: 138, height: 138, borderRadius: 69,
    backgroundColor: '#1A0F0A', alignItems: 'center', justifyContent: 'center',
  },
  groove: { position: 'absolute', borderRadius: 60, borderWidth: 1, borderColor: '#3A2820' },
  recordDark: { backgroundColor: '#F5ECD8' },
  grooveDark: { borderColor: '#D9CBB0' },
  label:  { width: 54, height: 54, borderRadius: 27, backgroundColor: '#D4A017' },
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
        <FlipEntryCard isDark={isDark} onPress={() => router.push('/flip-a-record' as any)} labelUrl={dailyLabel(topRated)} />
      </View>

      {/* ── New Releases ── */}
      <Section title="New Releases">
        {pending.has('newReleases') && newReleases.length === 0 ? (
          <PlaceholderRow isDark={isDark} onSeeMore={() => router.push('/discover-new-releases' as any)} />
        ) : failed.has('newReleases') && newReleases.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['newReleases'])} />
        ) : (
          <AlbumRow
            data={newReleases}
            isDark={isDark}
            loggedIds={loggedIds}
            onAlbumPress={goToAlbum}
            onSeeMore={() => router.push('/discover-new-releases' as any)}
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
      <Section title="Highest Rated Albums">
        {pending.has('topRated') && topRated.length === 0 ? (
          <PlaceholderRow isDark={isDark} onSeeMore={() => router.push('/discover-top-rated' as any)} />
        ) : failed.has('topRated') && topRated.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['topRated'])} />
        ) : (
          <AlbumRow
            data={topRated}
            isDark={isDark}
            loggedIds={loggedIds}
            onAlbumPress={goToAlbum}
            onSeeMore={() => router.push('/discover-top-rated' as any)}
          />
        )}
      </Section>

      {/* ── Most Listend Albums ── */}
      <Section title="Most Listend Albums">
        {pending.has('popular') && popular.length === 0 ? (
          <PlaceholderRow isDark={isDark} onSeeMore={() => router.push('/discover-most-popular' as any)} />
        ) : failed.has('popular') && popular.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['popular'])} />
        ) : (
          <AlbumRow
            data={popular}
            isDark={isDark}
            loggedIds={loggedIds}
            onAlbumPress={goToAlbum}
            onSeeMore={() => router.push('/discover-most-popular' as any)}
          />
        )}
      </Section>

      {/* ── Top Artists ── */}
      <Section title="Top Artists">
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
            ListFooterComponent={<SeeMoreButton onPress={() => router.push('/discover-top-artists' as any)} isDark={isDark} size={ARTIST_SIZE} circular />}
            ListFooterComponentStyle={{ marginLeft: 12 }}
          />
        )}
      </Section>

      {/* ── Featured Playlists ── */}
      <View style={s.section}>
        <View style={fp.sectionHeader}>
          <Text style={[s.sectionLabel, { color: colors.text, paddingHorizontal: 0 }]}>Featured Playlists</Text>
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
      <Section title="Highest Rated Songs">
        {pending.has('highestRatedSongs') && highestRatedSongs.length === 0 ? (
          <View style={s.loader}><ActivityIndicator color="#D4A017" /></View>
        ) : failed.has('highestRatedSongs') && highestRatedSongs.length === 0 ? (
          <RetryRow isDark={isDark} onRetry={() => loadSections(['highestRatedSongs'])} />
        ) : (
          <FlatList
            horizontal
            data={highestRatedSongs.slice(0, 10)}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.row}
            renderItem={({ item, index }) => (
              <SongCard
                item={item}
                index={index}
                isDark={isDark}
                onPress={() => openSong(item)}
              />
            )}
            ListFooterComponent={<SeeMoreButton onPress={() => router.push({ pathname: '/discover-top-songs', params: { kind: 'rated' } } as any)} isDark={isDark} />}
            ListFooterComponentStyle={{ marginLeft: 12 }}
          />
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
  sectionLabel: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, paddingHorizontal: 16 },
  loader:       { height: CARD_SIZE, justifyContent: 'center', alignItems: 'center' },
  row:          { paddingHorizontal: 16, gap: 12 },

  card: { gap: 5 },

  fallback:     { backgroundColor: FALLBACK_BG, justifyContent: 'center', alignItems: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.4)', fontWeight: '700' },

  cardTitle: { fontSize: 12, fontWeight: '600' },
  cardSub:   { fontSize: 11 },

  rankBadge: { position: 'absolute', bottom: 6, left: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4, paddingHorizontal: 5, paddingVertical: 2 },
  rankText:  { color: '#fff', fontSize: 10, fontWeight: '700' },

  placeholderCard:   { width: CARD_SIZE, height: CARD_SIZE, borderRadius: 6 },
  artistPlaceholder: { width: ARTIST_SIZE, height: ARTIST_SIZE, borderRadius: ARTIST_SIZE / 2 },

  seeMoreBtn:  { justifyContent: 'center', alignItems: 'center' },
  seeMoreText: { fontSize: 13, fontWeight: '700', textAlign: 'center', letterSpacing: -0.2 },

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
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 18,
    gap: 14,
    width: 272,
  },
  info:       { flex: 1 },
  name:       { fontSize: 16, fontWeight: '700', marginBottom: 3 },
  desc:       { fontSize: 13, lineHeight: 18, marginBottom: 6 },
  albumCount: { fontSize: 12 },
  badge: {
    backgroundColor: '#D4A017',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: { color: '#1A0F0A', fontSize: 10, fontWeight: '700' },
});

// ─── Flip entry card styles ───────────────────────────────────────────────────
