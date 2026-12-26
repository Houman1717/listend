import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Dimensions,
  Easing,
  FlatList,
  Linking,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useNavigation, Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { preloadCoverColors } from '@/hooks/useCoverColors';
import { useCoverPage } from '@/hooks/useCoverPage';
import { MyRating } from '@/components/CoverPageParts';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { contrast, rgb, textOn } from '@/lib/coverColor';
import { useDailyCover } from '@/lib/dailyRecord';
import { fetchFlipInfo, type FlipInfo } from '@/lib/flipInfo';
import { libraryFinder, libraryMatcher } from '@/lib/albumMatch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LOG_SETTLES_MS, useFlip, FlipStatus, FlippedRecord } from '@/context/FlipContext';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { usePro } from '@/context/ProContext';
import { supabase } from '@/lib/supabase';
import { handleOrName } from '@/lib/userHandle';
import { FLIP_POOL, FlipAlbum } from '@/constants/FlipPool';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { StreakCard as StreakShareCard, useOwnCardColors } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { getStreakTier, STREAK_META, currentFlipStreak, nextTierProgress, readableTierColor } from '@/lib/flipStreak';
import { StreakMedal } from '@/components/StreakMedal';
import { useAppColors, vinylOn, type AppColors } from '@/hooks/useAppColors';

// Votes before a score shows, as on the album page.
const MIN_RATINGS_TO_SHOW = 5;
const API_URL   = process.env.EXPO_PUBLIC_API_URL ?? '';
const { width: SCREEN_W } = Dimensions.get('window');
const PAGE_PAD  = 20;
const COVER     = Math.min(SCREEN_W * 0.66, 340);
const COVER_DISC = COVER * 0.94;
// The record before a flip: wider than the screen, with its top cut off.
const BIG_DISC  = Math.min(SCREEN_W, 440) * 1.2;
const THUMB     = (SCREEN_W - PAGE_PAD * 2 - 20) / 3;

// ─── Shared fetch helper ──────────────────────────────────────────────────────

type AlbumData = {
  spotifyId: string;
  artworkUrl: string;
  /** The catalog's own version is the plain album, not a live, deluxe or other record. */
  sameAlbum?: boolean;
};

const OTHER_EDITION = /\b(deluxe|expanded|anniversary|super|collector|complete|bonus|legacy|box set|single|EP)\b/i;

// Loose match so punctuation/case/spacing differences between the pool entry
// and the catalog don't count as a mismatch ("Blood, Sweat & Tears" vs
// "Blood Sweat & Tears").
const searchKey = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function fetchAlbumDataOnce(title: string, artist: string, names: string[]): Promise<AlbumData> {
  // Starred-out words find nothing: "KE*A*H** (Psalm 69)".
  const plain = title.replace(/\S*\*\S*/g, '').trim() || title;
  const q   = encodeURIComponent(`${plain} ${artist}`);
  const res = await fetch(`${API_URL}/search?q=${q}&type=album`);
  if (!res.ok) return { spotifyId: '', artworkUrl: '' };
  const data: { id: string; artist?: string; title?: string; artworkUrl: string }[] = await res.json();

  // Album titles are not unique — "Blood, Sweat & Tears" is a 1969 record by
  // Blood, Sweat & Tears and a 2011 one by Ace Hood, and Apple's ranking can
  // put either first. Taking data[0] blindly pinned the wrong album's ID and
  // artwork onto the flip. Trust the artist, and only fall back to the top hit
  // when nothing in the results is by them.
  const ak = searchKey(artist);
  const tk = searchKey(title);
  const byArtist = data.filter(r => searchKey(r.artist ?? '') === ak);
  const hit =
    byArtist.find(r => searchKey(r.title ?? '') === tk) ??
    byArtist.find(r => searchKey(r.title ?? '').startsWith(tk)) ??
    byArtist[0] ??
    data[0];

  // Bracketed extras are what the matcher ignores: "(Deluxe Edition)", "[Live]".
  const found = hit?.title ?? '';
  const extra = found.match(/[([].*$/)?.[0] ?? '';
  const isOther = OTHER_EDITION.test(extra) || (/\blive\b/i.test(extra) && !/\blive\b/i.test(title));
  return {
    spotifyId:  hit?.id ?? '',
    artworkUrl: hit?.artworkUrl ?? '',
    sameAlbum:  !!hit && !isOther && names.some(n => libraryMatcher([{ title: found, artist: hit.artist }])({ title: n, artist })),
  };
}

// A transient network blip here previously meant a permanent fake `flip-XXXX`
// ID + no artwork got written to the log with no way to recover — retry once
// before giving up.
async function fetchAlbumData(title: string, artist: string, names: string[] = [title]): Promise<AlbumData> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const result = await fetchAlbumDataOnce(title, artist, names);
      if (result.spotifyId) return result;
    } catch {
      // fall through to retry
    }
  }
  return { spotifyId: '', artworkUrl: '' };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatCountdown(ms: number): string {
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

// ─── Streak tier system ───────────────────────────────────────────────────────
// Tiers and streak maths live in lib/flipStreak so My Stats counts the same way.

// `onCover`: sitting on an album's colour, where the tier's own can't be relied on.
function StreakCard({ streak, isDark, colors, onCover }: { streak: number; isDark: boolean; colors: AppColors; onCover: boolean }) {
  const tier = getStreakTier(streak);
  if (tier === 0) return null;
  const meta = STREAK_META[tier];
  const next = nextTierProgress(streak);

  const dimText = colors.subtext;
  // The bright golds vanish on the light card — darken them for text.
  const ink     = onCover ? colors.text : readableTierColor(meta.color, !isDark);
  const nextInk = next && !onCover ? readableTierColor(STREAK_META[next.next].color, !isDark) : ink;

  return (
    <View style={[ssc.card, { backgroundColor: colors.surface }]}>
      <StreakMedal streak={streak} size={56} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 7 }}>
          <Text style={[ssc.count, { color: ink }]}>{streak}</Text>
          <Text style={[ssc.label, { color: ink }]} numberOfLines={1}>{meta.label}</Text>
        </View>
        <Text style={[ssc.caption, { color: dimText }]}>{meta.caption}</Text>
        {next ? (
          <View style={{ gap: 5, marginTop: 4 }}>
            <View style={[ssc.track, { backgroundColor: onCover ? colors.background : meta.color + '22' }]}>
              <View style={[ssc.fill, { backgroundColor: onCover ? colors.text : meta.color, width: `${Math.max(4, Math.round(next.progress * 100))}%` as `${number}%` }]} />
            </View>
            <Text style={[ssc.next, { color: dimText }]}>
              {next.remaining} more to <Text style={{ color: nextInk, fontWeight: '700' }}>{STREAK_META[next.next].label}</Text>
            </Text>
          </View>
        ) : (
          <Text style={[ssc.next, { color: ink, marginTop: 4 }]}>Top tier reached</Text>
        )}
      </View>
    </View>
  );
}

const ssc = StyleSheet.create({
  card: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  count:   { fontSize: 26, fontWeight: '800', letterSpacing: -0.8 },
  label:   { fontSize: 16, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1 },
  caption: { fontSize: 12, letterSpacing: -0.1 },
  track:   { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill:    { height: 8, borderRadius: 4 },
  next:    { fontSize: 11, fontWeight: '500' },
});

// ─── Album art: real image with vinyl fallback ────────────────────────────────

function AlbumArt({
  artworkUrl,
  coverColor,
  letter,
  size,
}: {
  artworkUrl: string;
  coverColor: string;
  letter: string;
  size: number;
}) {
  const [errored, setErrored] = useState(false);

  useEffect(() => { setErrored(false); }, [artworkUrl]);

  return (
    <View style={{ width: size, height: size, backgroundColor: coverColor }}>
      {/* Vinyl placeholder */}
      <View style={StyleSheet.absoluteFill}>
        <View style={[va.ring, { width: size * 0.88, height: size * 0.88, borderRadius: size * 0.44, top: size * 0.06, left: size * 0.06 }]} />
        <View style={[va.ring, { width: size * 0.68, height: size * 0.68, borderRadius: size * 0.34, top: size * 0.16, left: size * 0.16 }]} />
        <View style={[va.ring, { width: size * 0.48, height: size * 0.48, borderRadius: size * 0.24, top: size * 0.26, left: size * 0.26 }]} />
        <View style={[va.center, { width: size * 0.3, height: size * 0.3, borderRadius: size * 0.15, top: (size - size * 0.3) / 2, left: (size - size * 0.3) / 2 }]}>
          <Text style={[va.letter, { fontSize: size * 0.11 }]}>{letter.toUpperCase()}</Text>
        </View>
      </View>

      {!!artworkUrl && !errored && (
        <ExpoImage
          source={{ uri: artworkUrl }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="disk"
          onError={() => setErrored(true)}
        />
      )}
    </View>
  );
}

const va = StyleSheet.create({
  ring:   { position: 'absolute', borderWidth: 1, borderColor: 'rgba(0,0,0,0.25)' },
  center: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center' },
  letter: { color: 'rgba(255,255,255,0.85)', fontWeight: '800', letterSpacing: 1 },
});

// ─── Pool artwork cache + loader ─────────────────────────────────────────────

const POOL_ARTWORK_KEY = '@listend:poolArtworks';
const poolCache: Record<string, string> = {};
const poolInFlight = new Set<string>();
const poolListeners: Record<string, Array<(u: string) => void>> = {};
let poolCacheLoaded = false;
let poolFlushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleStorageFlush() {
  if (poolFlushTimer) return;
  poolFlushTimer = setTimeout(() => {
    poolFlushTimer = null;
    AsyncStorage.setItem(POOL_ARTWORK_KEY, JSON.stringify(poolCache)).catch(() => {});
  }, 1500);
}

async function ensurePoolCacheLoaded() {
  if (poolCacheLoaded) return;
  poolCacheLoaded = true;
  try {
    const raw = await AsyncStorage.getItem(POOL_ARTWORK_KEY);
    if (raw) Object.assign(poolCache, JSON.parse(raw));
  } catch {}
}

function requestPoolArtwork(id: string, title: string, artist: string, onReady: (url: string) => void) {
  if (poolCache[id]) { onReady(poolCache[id]); return; }
  if (poolInFlight.has(id)) { (poolListeners[id] ??= []).push(onReady); return; }
  poolInFlight.add(id);
  (poolListeners[id] ??= []).push(onReady);
  fetchAlbumData(title, artist)
    .then(({ artworkUrl }) => {
      poolInFlight.delete(id);
      if (artworkUrl) { poolCache[id] = artworkUrl; scheduleStorageFlush(); }
      const url = artworkUrl || '';
      (poolListeners[id] ?? []).forEach(fn => fn(url));
      delete poolListeners[id];
    })
    .catch(() => { poolInFlight.delete(id); delete poolListeners[id]; });
}

// ─── Listened row ─────────────────────────────────────────────────────────────

type ListenedStatus = FlipStatus | 'library';

function ListenedRow({
  id, title, artist, year, coverColor, status, colors, onClose,
}: {
  id: string;
  title: string;
  artist: string;
  year: number;
  coverColor: string;
  status: ListenedStatus;
  colors: AppColors;
  onClose?: () => void;
}) {
  const [artworkUrl, setArtworkUrl] = useState(poolCache[id] ?? '');
  const router = useRouter();

  useEffect(() => {
    let live = true;
    requestPoolArtwork(id, title, artist, (url) => { if (live && url) setArtworkUrl(url); });
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  function handleAlbumPress() {
    onClose?.();
    router.push({ pathname: '/album-detail', params: { id, title, artist, year: String(year), artworkUrl } } as any);
  }

  function handleArtistPress() {
    onClose?.();
    router.push({ pathname: '/artist-detail', params: { name: artist } } as any);
  }

  return (
    <Pressable
      style={({ pressed }) => [sfl.row, { opacity: pressed ? 0.7 : 1 }]}
      onPress={handleAlbumPress}>
      <View style={[sfl.thumb, { backgroundColor: coverColor }]}>
        {artworkUrl ? (
          <ExpoImage source={{ uri: artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
        ) : (
          <Text style={sfl.thumbLetter}>{title.charAt(0).toUpperCase()}</Text>
        )}
      </View>
      <View style={sfl.info}>
        <Text style={[sfl.itemTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
          <Pressable onPress={handleArtistPress} hitSlop={8}>
            <Text style={[sfl.itemSub, { color: colors.subtext }]} numberOfLines={1}>{artist}</Text>
          </Pressable>
          <Text style={[sfl.itemSub, { color: colors.subtext }]}> · {year}</Text>
        </View>
      </View>
      {status === 'logged' && (
        <View style={{ width: 28, height: 28 }}>
          <View style={[sfl.statusDot, { backgroundColor: colors.tint }]}>
            <Ionicons name="checkmark" size={14} color={colors.onTint} />
          </View>
          {/* Marks this as an album you actually flipped (not just a library match) */}
          <View style={[sfl.flipBadge, { backgroundColor: colors.text, borderColor: colors.background }]}>
            <FontAwesome name="random" size={8} color={colors.background} />
          </View>
        </View>
      )}
      {status === 'library' && (
        <View style={[sfl.statusDot, { backgroundColor: colors.tint }]}>
          <Ionicons name="checkmark" size={14} color={colors.onTint} />
        </View>
      )}
      {status === 'pending' && (
        <View style={[sfl.statusDot, { backgroundColor: colors.elevated }]}>
          <Ionicons name="time-outline" size={14} color={colors.text} />
        </View>
      )}
      {status === 'didnt_listen' && (
        <View style={[sfl.statusDot, { backgroundColor: colors.surface }]}>
          <Ionicons name="close" size={14} color={colors.subtext} />
        </View>
      )}
    </Pressable>
  );
}

// ─── PoolRow — pool list item on main screen ─────────────────────────────────

type PoolItem = { id: string; title: string; artist: string; year: number; coverColor: string };

function PoolRow({ item, status, libraryLogged, colors, onClose }: {
  item: PoolItem;
  status: FlipStatus | null;
  libraryLogged: boolean;
  colors: AppColors;
  onClose?: () => void;
}) {
  const resolvedStatus: ListenedStatus | null = status ?? (libraryLogged ? 'library' : null);
  if (!resolvedStatus) return null;
  return (
    <ListenedRow
      id={item.id}
      title={item.title}
      artist={item.artist}
      year={item.year}
      coverColor={item.coverColor}
      status={resolvedStatus}
      colors={colors}
      onClose={onClose}
    />
  );
}

// ─── HistoryThumb ─────────────────────────────────────────────────────────────

function HistoryThumb({ artworkUrl, coverColor, letter }: { artworkUrl: string; coverColor?: string; letter: string }) {
  const colors = useAppColors();
  return (
    <View style={[sfl.thumb, { backgroundColor: coverColor ?? colors.placeholder }]}>
      {artworkUrl
        ? <ExpoImage source={{ uri: artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
        : <Text style={sfl.thumbLetter}>{letter.toUpperCase()}</Text>
      }
    </View>
  );
}

// ─── ProgressModal — alias for FullPoolModal ──────────────────────────────────

function ProgressModal(props: { visible: boolean; onClose: () => void; history: any[] }) {
  return <FullPoolModal {...props} />;
}

// ─── Full Pool Modal ──────────────────────────────────────────────────────────

function FullPoolModal({
  visible, onClose, history,
}: {
  visible: boolean;
  onClose: () => void;
  history: FlippedRecord[];
}) {
  const colorScheme = useColorScheme();
  const colors      = useAppColors();

  const { libraryLoggedIds } = useFlip();

  // Deduplicate history by id, keeping most recent entry per album
  const seenIds = new Set<string>();
  const dedupedHistory: FlippedRecord[] = [];
  for (const r of history) {
    if (!seenIds.has(r.id)) { seenIds.add(r.id); dedupedHistory.push(r); }
  }

  const total            = FLIP_POOL.length;
  const loggedCount      = libraryLoggedIds.size;
  const listenedPct      = total > 0 ? Math.round(loggedCount / total * 100) : 0;
  const flippedCount     = dedupedHistory.length;
  const flipLoggedCount  = dedupedHistory.filter(r => r.status === 'logged').length;

  // Pool albums logged some other way (search, etc.) without ever being
  // flipped — shown below the real flips so you can see the full picture of
  // what's covered, but they don't count toward the flipped %/count above.
  const libraryOnlyEntries: FlippedRecord[] = FLIP_POOL
    .filter(a => libraryLoggedIds.has(a.id) && !seenIds.has(a.id))
    .map(a => ({ id: a.id, title: a.title, artist: a.artist, year: a.year, coverColor: a.coverColor, genre: a.genre, flippedAt: 0, status: 'logged' as FlipStatus }));

  const rows = [...dedupedHistory, ...libraryOnlyEntries];

  const bg        = colors.background;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[sfl.container, { backgroundColor: bg }]}>
        <View style={sfl.header}>
          <Text style={[sfl.title, { color: colors.text }]}>My Flipped Records</Text>
          <TouchableOpacity onPress={onClose} hitSlop={12}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>

        {rows.length > 0 ? (
          <>
            <View style={sfl.summary}>
              <View style={sfl.summaryRow}>
                <Text style={[sfl.summaryCount, { color: colors.subtext }]}>
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{flippedCount}</Text>
                  {' flipped, '}
                  <Text style={{ color: colors.text, fontWeight: '800' }}>{flipLoggedCount}</Text>
                  {' logged'}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <FontAwesome name="headphones" size={13} color={colors.tint} />
                <Text style={[sfl.summaryCount, sfl.summarySubCount, { color: colors.subtext }]}>
                  {loggedCount}/{total} listened ({listenedPct}%)
                </Text>
              </View>
              <View style={[sfl.track, { backgroundColor: colors.surface }]}>
                <View style={[sfl.fill, { backgroundColor: colors.tint }, { width: `${Math.max(listenedPct, listenedPct > 0 ? 2 : 0)}%` as any }]} />
              </View>
            </View>

            <FlatList
              data={rows}
              keyExtractor={item => item.id}
              showsVerticalScrollIndicator={false}
              renderItem={({ item }) => (
                <PoolRow
                  item={item}
                  status={seenIds.has(item.id) ? item.status : null}
                  libraryLogged={libraryLoggedIds.has(item.id)}
                  colors={colors}
                  onClose={onClose}
                />
              )}
            />
          </>
        ) : (
          <View style={sfl.emptyWrap}>
            <FontAwesome name="random" size={36} color={colors.tint} />
            <Text style={[sfl.emptyText, { color: colors.subtext }]}>
              Flip your first record to start building your history.
            </Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const sfl = StyleSheet.create({
  container:   { flex: 1 },
  header:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16 },
  title:       { fontSize: 22, fontWeight: '800', letterSpacing: -0.6 },
  summary:     { paddingHorizontal: 20, paddingVertical: 14, gap: 10 },
  summaryRow:  { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  summaryCount:{ fontSize: 13 },
  summarySubCount:{ fontSize: 11, opacity: 0.75 },
  track:       { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill:        { height: 8, borderRadius: 4, backgroundColor: '#D4A017' },
  row:         { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 11 },
  thumb:       { width: 52, height: 52, borderRadius: 10, overflow: 'hidden', flexShrink: 0, justifyContent: 'center', alignItems: 'center' },
  thumbLetter: { color: 'rgba(255,255,255,0.75)', fontSize: 18, fontWeight: '700' },
  info:        { flex: 1, gap: 3 },
  itemTitle:   { fontSize: 15, fontWeight: '700' },
  itemSub:     { fontSize: 13 },
  statusDot:   { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center', flexShrink: 0 },
  flipBadge:   { position: 'absolute', bottom: -2, right: -2, width: 14, height: 14, borderRadius: 7, justifyContent: 'center', alignItems: 'center', borderWidth: 1.5 },
  emptyWrap:   { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 40 },
  emptyText:   { fontSize: 14, textAlign: 'center', lineHeight: 22 },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function FlipARecordScreen() {
  const colorScheme = useColorScheme();
  const colors      = useAppColors();
  const vinyl       = vinylOn(colors);
  const isDark      = colorScheme === 'dark';
  const router      = useRouter();
  const navigation  = useNavigation();
  // The record on the Discover card, which is the one spinning here.
  const discoverCover = useDailyCover();

  const { history, cooldownUntil, currentFlip: pendingFlip, poolExhausted, isLoaded, libraryLoggedIds, flip, markLogged, markDidntListen } = useFlip();
  const { setPendingAlbum, addToWantToListen, removeFromWantToListen, wantToListen, loggedAlbums } = useAlbums();
  const { user } = useAuth();
  const { isPro, proLoaded, showPaywall } = usePro();

  const [now, setNow]                          = useState(Date.now());
  const cooldownActive = cooldownUntil !== null && now < cooldownUntil;
  const remainingMs    = cooldownActive ? cooldownUntil - now : 0;
  // The album stays up once it's logged, until the next flip is ready.
  const currentFlip = pendingFlip ?? (cooldownActive && history[0]?.status === 'logged' ? history[0] : null);
  const [fullListVisible, setFullListVisible]  = useState(false);
  const [artworkUrl, setArtworkUrl]            = useState('');
  const { page, colors: pg, card, sheet: pageSheet } = useCoverPage(artworkUrl);
  const insets = useSafeAreaInsets();
  const [info, setInfo] = useState<{ id: string; data: FlipInfo } | null>(null);
  // The flip whose cover and colour have arrived. Until then the record keeps
  // spinning, so the page never opens blank and then changes colour.
  const [readyId, setReadyId] = useState<string | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [spotifyId,  setSpotifyId]             = useState('');
  const [recentCache, setRecentCache]          = useState<Record<string, AlbumData>>({});
  const [streakShareOpen, setStreakShareOpen] = useState(false);
  const streakCardColors = useOwnCardColors();
  const [friendFlips, setFriendFlips]          = useState<{ userId: string; username: string; handle: string; avatarUrl: string | null; albumTitle: string; albumArtist: string; streak: number }[]>([]);

  // Streaming sheet
  const [showStreamSheet, setShowStreamSheet] = useState(false);
  const [amazonMusicUrl, setAmazonMusicUrl]   = useState<string | null>(null);
  // The server's word on Apple's link: re-issued albums have a new one, and null
  // means Apple has dropped the record. Undefined until it answers.
  const [appleMusicUrl, setAppleMusicUrl] = useState<string | null | undefined>(undefined);
  const [amazonFetching, setAmazonFetching]   = useState(false);
  const [amazonFetched, setAmazonFetched]     = useState(false);
  const [amazonTapped, setAmazonTapped]       = useState(false);

  // ── Countdown ticker ──────────────────────────────────────────────────────
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);



  // ── Fetch data when a new album is revealed ───────────────────────────────
  useEffect(() => {
    if (!currentFlip) { setArtworkUrl(''); setSpotifyId(''); return; }
    setArtworkUrl('');
    setSpotifyId('');
    setAmazonMusicUrl(null);
    setAppleMusicUrl(undefined);
    setAmazonFetched(false);
    const savedFlip = currentFlip;
    // A slower lookup for a previous flip must not land on this one — that
    // put one album's cover and "Listen on" link under another's title.
    let stale = false;
    const show = () => { if (!stale) setReadyId(savedFlip.id); };
    const giveUp = setTimeout(show, 4000);
    let painted = '';
    const paint = (url: string) => {
      if (stale || url === painted) return;
      painted = url;
      setArtworkUrl(url);
      Promise.allSettled([preloadCoverColors([url]), ExpoImage.prefetch(url, 'disk')]).then(show);
    };
    // The White Album is really called The Beatles; the pool knows both.
    const names = [savedFlip.title, ...(FLIP_POOL.find(a => a.id === savedFlip.id)?.matchTitles ?? [])];
    // A flip that's been opened before already has its cover on the phone.
    ensurePoolCacheLoaded().then(() => { if (!painted && poolCache[savedFlip.id]) paint(poolCache[savedFlip.id]); });
    fetchAlbumData(savedFlip.title, savedFlip.artist, names).then(({ artworkUrl: url, spotifyId: sid, sameAlbum }) => {
      if (!stale) {
        setSpotifyId(sid);
        if (!url) show();
        else paint(url);
      }
      if (url && url !== poolCache[savedFlip.id]) { poolCache[savedFlip.id] = url; scheduleStorageFlush(); }
      fetchFlipInfo({ names, artist: savedFlip.artist, year: savedFlip.year, albumId: sid, sameAlbum: !!sameAlbum }, user?.id)
        .then(data => { if (!stale) setInfo({ id: savedFlip.id, data }); });
      // Backfill artwork onto the row flip() already inserted. Must be a plain
      // update (not upsert) — an upsert here can race flip()'s insert and win,
      // creating a row with no pool_id/status that silently falls out of every
      // future history query (which filters pool_id IS NOT NULL), losing the
      // flip entirely even though the album itself was logged fine.
      if (user) {
        supabase.from('flip_records')
          .update({ artwork_url: url || null })
          .eq('user_id', user.id)
          .eq('pool_id', savedFlip.id)
          .eq('flipped_at', new Date(savedFlip.flippedAt).toISOString())
          .then(() => {});
      }
    });
    return () => { stale = true; clearTimeout(giveUp); };
  }, [currentFlip?.id]);

  // ── Fetch data for the last few history items ───────────────────────────────
  useEffect(() => {
    const recent  = history.slice(0, 6);
    const missing = recent.filter(r => !recentCache[r.id]);
    if (missing.length === 0) return;
    Promise.allSettled(
      missing.map(async r => {
        const data = await fetchAlbumData(r.title, r.artist);
        return { flipId: r.id, ...data };
      }),
    ).then(results => {
      const updates: Record<string, AlbumData> = {};
      for (const res of results) {
        if (res.status === 'fulfilled') updates[res.value.flipId] = { spotifyId: res.value.spotifyId, artworkUrl: res.value.artworkUrl };
      }
      if (Object.keys(updates).length > 0) setRecentCache(prev => ({ ...prev, ...updates }));
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [history.length]);

  // ── Friend flips today ────────────────────────────────────────────────────
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function load() {
      const { data: follows } = await supabase
        .from('follows')
        .select('following_id')
        .eq('follower_id', user!.id);
      if (cancelled || !follows?.length) return;

      const ids = follows.map((f: any) => f.following_id);
      const today = new Date(); today.setHours(0, 0, 0, 0);

      const { data: flips } = await supabase
        .from('flip_records')
        .select('user_id, album_title, album_artist')
        .in('user_id', ids)
        .gte('flipped_at', today.toISOString())
        .order('flipped_at', { ascending: false });
      if (cancelled || !flips?.length) return;

      const uniqueIds = [...new Set((flips as any[]).map(f => f.user_id))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url')
        .in('id', uniqueIds);
      if (cancelled) return;

      // Pull each friend's recent flip history to derive their current streak —
      // same definition as your own Ember Run: consecutive logged flips at the
      // top of their history, skipping a leading pending one.
      const { data: historyRows } = await supabase
        .from('flip_records')
        .select('user_id, flipped_at, status')
        .in('user_id', uniqueIds)
        .not('pool_id', 'is', null)
        .order('flipped_at', { ascending: false });
      if (cancelled) return;

      const rowsByUser = new Map<string, { status: string }[]>();
      for (const row of (historyRows ?? []) as any[]) {
        if (!rowsByUser.has(row.user_id)) rowsByUser.set(row.user_id, []);
        rowsByUser.get(row.user_id)!.push({ status: row.status });
      }
      function computeStreak(userId: string): number {
        const rows = rowsByUser.get(userId);
        if (!rows) return 0;
        let count = 0;
        for (const r of rows) {
          if (r.status === 'pending') continue;
          if (r.status === 'logged') count++;
          else break;
        }
        return count;
      }

      const pm = new Map((profiles ?? []).map((p: any) => [p.id, p]));
      const seen = new Set<string>();
      const result: typeof friendFlips = [];
      for (const flip of flips as any[]) {
        if (seen.has(flip.user_id)) continue;
        seen.add(flip.user_id);
        const p = pm.get(flip.user_id);
        result.push({
          userId:      flip.user_id,
          username:    p?.username ?? 'Someone',
          handle:      handleOrName(p?.username, p?.display_name, p?.id, 'Someone'),
          avatarUrl:   p?.avatar_url ?? null,
          albumTitle:  flip.album_title,
          albumArtist: flip.album_artist ?? '',
          streak:      computeStreak(flip.user_id),
        });
        if (result.length >= 3) break;
      }
      setFriendFlips(result);
    }
    load().catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id]);

  // ── Reveal animation ──────────────────────────────────────────────────────
  const revealAnim = useRef(new Animated.Value(0)).current;
  const discAnim   = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!readyId) return;
    revealAnim.setValue(0);
    discAnim.setValue(0);
    // The sleeve lands, then its record slides out.
    const reveal = Animated.sequence([
      Animated.timing(revealAnim, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(discAnim,   { toValue: 1, duration: 620, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]);
    reveal.start();
    return () => reveal.stop();
  }, [readyId]);

  const revealScale      = revealAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });
  const revealTranslateY = revealAnim.interpolate({ inputRange: [0, 1], outputRange: [40, 0] });
  // It rolls out, and stops with the cover on its label the right way up.
  const discTurn         = discAnim.interpolate({ inputRange: [0, 1], outputRange: ['-150deg', '0deg'] });
  const discX            = discAnim.interpolate({ inputRange: [0, 1], outputRange: [COVER - COVER_DISC - 6, SCREEN_W - PAGE_PAD - COVER_DISC + 14] });

  // ── Vinyl animations ──────────────────────────────────────────────────────
  // Idle: slow continuous rotation
  const vinylIdleSpin = useRef(new Animated.Value(0)).current;
  // On press: fast spin before reveal
  const vinylFlipSpin = useRef(new Animated.Value(0)).current;

  const vinylIdleRotate = vinylIdleSpin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const vinylFlipRotate = vinylFlipSpin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '1080deg'] });

  const showAlbumCard  = cooldownActive && !!currentFlip;
  const showHowWas     = !cooldownActive && !!currentFlip;
  const showFlipButton = !poolExhausted && !showAlbumCard && !showHowWas;
  const hasPending     = showAlbumCard || showHowWas;
  const hasAlbum       = hasPending && readyId === currentFlip?.id;
  // Still spinning while a new flip's cover arrives.
  const showRecord     = showFlipButton || (hasPending && !hasAlbum && spinning);

  useEffect(() => {
    if (!showRecord) {
      vinylIdleSpin.stopAnimation();
      return;
    }
    vinylIdleSpin.setValue(0);
    const loop = Animated.loop(
      Animated.timing(vinylIdleSpin, {
        toValue: 1,
        duration: 9000,
        easing: Easing.linear,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [showRecord]);

  // A second tap mid-spin used to restart the animation, which fires the first
  // one's completion callback early — and the restarted one is then cut short
  // when the vinyl unmounts, firing again. Each called flip(), so one tap
  // landed two different records ~35ms apart.
  const flipSpinningRef = useRef(false);
  function handleFlipPress() {
    if (flipSpinningRef.current) return;
    flipSpinningRef.current = true;
    setSpinning(true);
    vinylFlipSpin.setValue(0);
    Animated.timing(vinylFlipSpin, {
      toValue: 1,
      duration: 560,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      flipSpinningRef.current = false;
      vinylFlipSpin.setValue(0);
      if (!finished) { setSpinning(false); return; }
      flip();
      Animated.loop(
        Animated.timing(vinylFlipSpin, { toValue: 1, duration: 1500, easing: Easing.linear, useNativeDriver: true })
      ).start();
    });
  }
  useEffect(() => {
    if (!hasAlbum) return;
    vinylFlipSpin.stopAnimation();
    vinylFlipSpin.setValue(0);
    setSpinning(false);
  }, [hasAlbum]);

  // ── State flags ───────────────────────────────────────────────────────────
  const detailId = spotifyId || currentFlip?.id || '';

  const isWanted = currentFlip
    ? wantToListen.some(a => a.id === detailId || a.id === currentFlip.id)
    : false;

  const ownLog = currentFlip
    ? loggedAlbums.find(a => a.id === detailId || a.id === currentFlip.id)
      ?? libraryFinder(loggedAlbums)({ title: currentFlip.title, artist: currentFlip.artist })
    : undefined;

  // FlipContext does this by title and artist. Here the catalog id is known too,
  // which catches albums whose title there is spelled differently.
  useEffect(() => {
    if (!pendingFlip || !ownLog) return;
    const timer = setTimeout(() => markLogged(pendingFlip.id), LOG_SETTLES_MS);
    return () => clearTimeout(timer);
  }, [pendingFlip?.id, !!ownLog]);
  const isDone = !!currentFlip && (!pendingFlip || !!ownLog);

  async function startLog() {
    if (!currentFlip) return;
    let amId = spotifyId;
    let art  = artworkUrl;
    if (!amId) {
      const fetched = await fetchAlbumData(currentFlip.title, currentFlip.artist);
      amId = fetched.spotifyId;
      if (fetched.artworkUrl) art = fetched.artworkUrl;
    }
    setPendingAlbum({ spotifyId: amId || currentFlip.id, title: currentFlip.title, artist: currentFlip.artist, year: currentFlip.year, artworkUrl: art, flipId: currentFlip.id });
    router.push('/log-album');
  }

  function toggleWanted() {
    if (!currentFlip) return;
    if (isWanted) {
      removeFromWantToListen(wantToListen.find(a => a.id === detailId || a.id === currentFlip.id)?.id ?? detailId);
    } else {
      addToWantToListen({ id: detailId || currentFlip.id, title: currentFlip.title, artist: currentFlip.artist, year: currentFlip.year, artworkUrl });
    }
  }

  const flipStreamLinks = currentFlip ? {
    appleMusic:   appleMusicUrl !== undefined ? appleMusicUrl : detailId ? `https://music.apple.com/us/album/${detailId}` : null,
    spotify:      `https://open.spotify.com/search/${encodeURIComponent(`${currentFlip.title} ${currentFlip.artist}`)}`,
    youtubeMusic: `https://music.youtube.com/search?q=${encodeURIComponent(`${currentFlip.title} ${currentFlip.artist}`)}`,
    // Server link, else a search — see album-detail's streamLinks.
    amazonMusic:  amazonMusicUrl ?? `https://music.amazon.com/search/${encodeURIComponent(`${currentFlip.title} ${currentFlip.artist}`)}`,
  } : null;

  function handleStream() {
    setShowStreamSheet(true);
    if (amazonFetched || amazonFetching || !detailId) return;
    setAmazonFetching(true);
    fetch(`${API_URL}/api/albums/streaming-links?appleId=${encodeURIComponent(detailId)}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.amazonMusic) setAmazonMusicUrl(data.amazonMusic);
        if (data) setAppleMusicUrl(data.appleMusic);
      })
      .catch(err => console.warn('[flip-a-record] amazon music link error:', err))
      .finally(() => { setAmazonFetched(true); setAmazonFetching(false); });
  }

  const flipAmazonUrl = flipStreamLinks?.amazonMusic ?? null;

  function handleAmazonPressFlip() {
    if (amazonFetching) { setAmazonTapped(true); return; }
    if (flipAmazonUrl) { Linking.openURL(flipAmazonUrl); setShowStreamSheet(false); }
  }

  useEffect(() => {
    if (amazonTapped && !amazonFetching && flipAmazonUrl) {
      Linking.openURL(flipAmazonUrl);
      setShowStreamSheet(false);
      setAmazonTapped(false);
    }
  }, [amazonTapped, amazonFetching, flipAmazonUrl]);

  // Derive streak: consecutive logged flips — skip the pending one at the top
  const streak = currentFlipStreak(history);

  // Everything below the album sits on its colour; before a flip it's the app's.
  const look = hasAlbum ? pg : colors;
  const albumInfo = info && info.id === currentFlip?.id ? info.data : null;
  const ownRating = ownLog?.rating ?? 0;
  const ratings   = albumInfo ? [...(ownRating > 0 ? [ownRating] : []), ...albumInfo.ratings] : [];
  const score     = ratings.length >= MIN_RATINGS_TO_SHOW ? ratings.reduce((a, b) => a + b, 0) / ratings.length : null;
  // Kept on the page while they load, so the buttons under them don't jump.
  const showStats = !albumInfo || albumInfo.minutes !== null || score !== null;
  const showAbout = !albumInfo || !!albumInfo.blurb;

  // Black record on the gold page, cream in dark mode, matching the Discover card.
  const discColor  = vinyl.disc?.backgroundColor ?? (isDark ? '#F5ECD8' : '#1A0F0A');
  const grooveCol  = vinyl.groove?.borderColor ?? (isDark ? '#D9CBB0' : '#3A2820');
  const labelColor = colors.themed || isDark ? colors.solid : '#F5ECD8';
  const labelInk   = colors.themed || isDark ? colors.onSolid : '#1A0F0A';
  // On a cover too dark for a black record to show up against.
  const paleDisc   = contrast(rgb(pg.background), rgb('#1A0F0A')) < 1.5;

  const [pastRecord, setPastRecord] = useState(false);
  const barH = insets.top + 52;

  function openAlbum() {
    if (!currentFlip) return;
    router.push({
      pathname: '/album-detail',
      params: { id: ownLog?.id ?? (detailId || currentFlip.id), title: currentFlip.title, artist: currentFlip.artist, year: String(currentFlip.year), artworkUrl },
    } as any);
  }


  // Free users wait 12h, so say what Pro would do here.
  const wait = cooldownActive && (
    <>
      <Text style={[sf.countdown, { color: pg.subtext }, isDone && [sf.countdownBig, { color: pg.text }]]}>Next flip in {formatCountdown(remainingMs)}</Text>
      {proLoaded && !isPro && (
        <Pressable
          onPress={() => showPaywall('flip_cooldown')}
          style={({ pressed }) => [sf.cooldownUpsell, { opacity: pressed ? 0.7 : 1, backgroundColor: card.bg }]}>
          <Ionicons name="flash" size={13} color={pg.text} />
          <Text style={[sf.cooldownUpsellText, { color: pg.text }]}>Pro flips every hour</Text>
          <Ionicons name="chevron-forward" size={12} color={pg.text} />
        </Pressable>
      )}
    </>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Flip a Record', headerShown: false, contentStyle: { backgroundColor: look.background } }} />
      <CoverStatusBar cover={{ isDark: showRecord && !pastRecord ? textOn(discColor) !== '#1A0F0A' : look.isDark }} />

      {streak > 0 && (
        <ShareCardSheet
          visible={streakShareOpen}
          onClose={() => setStreakShareOpen(false)}
          kind="streak"
          images={[]}
          renderCard={handle => {
            const meta = STREAK_META[getStreakTier(streak)];
            return (
              <StreakShareCard
                streak={streak} tierLabel={meta.label} caption={meta.caption} tierColor={meta.color} icon={meta.icon}
                listened={libraryLoggedIds.size} poolSize={FLIP_POOL.length}
                colors={streakCardColors} handle={handle} />
            );
          }}
        />
      )}

      {/* ── Streaming sheet ────────────────────────────────────────────────── */}
      <Modal visible={showStreamSheet} transparent animationType="slide" onRequestClose={() => setShowStreamSheet(false)}>
        <Pressable style={sf.streamOverlay} onPress={() => setShowStreamSheet(false)}>
          <Pressable style={[sf.streamSheet, { backgroundColor: page ? pageSheet.background : colors.sheet }]} onPress={() => {}}>
            <View style={[sf.streamHandle, { backgroundColor: pg.border }]} />
            <Text style={[sf.streamTitle, { color: pg.text }]}>Listen on…</Text>
            {flipStreamLinks && ([
              { key: 'appleMusic'   as const, label: 'Apple Music',   icon: 'apple'        as const, color: '#FC3C44' },
              { key: 'spotify'      as const, label: 'Spotify',       icon: 'spotify'      as const, color: '#1DB954' },
              { key: 'youtubeMusic' as const, label: 'YouTube Music', icon: 'youtube-play' as const, color: '#FF0000' },
              { key: 'amazonMusic'  as const, label: 'Amazon Music',  icon: 'amazon'       as const, color: '#00A8E1' },
            ]).filter(p => p.key !== 'appleMusic' || !!flipStreamLinks.appleMusic).map(platform => {
              const isAmazon = platform.key === 'amazonMusic';
              const loading  = isAmazon && (amazonFetching || amazonTapped);
              return (
                <Pressable
                  key={platform.key}
                  style={({ pressed }) => [sf.streamRow, { opacity: pressed ? 0.6 : 1 }]}
                  onPress={isAmazon ? handleAmazonPressFlip : () => { Linking.openURL(flipStreamLinks[platform.key]!); setShowStreamSheet(false); }}>
                  <FontAwesome name={platform.icon} size={20} color={platform.color} />
                  <Text style={[sf.streamLabel, { color: pg.text }]}>{platform.label}</Text>
                  {loading
                    ? <ActivityIndicator size="small" color={platform.color} />
                    : <FontAwesome name="chevron-right" size={13} color={pg.subtext} />}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      <ProgressModal
        visible={fullListVisible}
        onClose={() => setFullListVisible(false)}
        history={history}
      />

      {!isLoaded || (hasPending && !hasAlbum && !spinning) ? (
        <View style={{ flex: 1, backgroundColor: colors.background }} />
      ) : (
      <ScrollView
        key={hasAlbum ? currentFlip?.id : 'record'}
        style={{ flex: 1, backgroundColor: look.background }}
        contentContainerStyle={{ paddingBottom: 40 + insets.bottom, paddingTop: showRecord ? 0 : barH + 8 }}
        bounces={!showRecord}
        overScrollMode="never"
        scrollEventThrottle={32}
        onScroll={e => setPastRecord(e.nativeEvent.contentOffset.y > BIG_DISC * 0.75 - barH)}
        showsVerticalScrollIndicator={false}>

        {/* ── Before a flip: the big record ───────────────────────────── */}
        {showRecord && (
          <View style={[sf.hero, { backgroundColor: colors.solid }]}>
            <Pressable onPress={handleFlipPress} disabled={spinning} accessible={false} style={sf.bigDiscWrap}>
              <Animated.View
                style={[sf.disc, { width: BIG_DISC, height: BIG_DISC, borderRadius: BIG_DISC / 2, backgroundColor: discColor }, { transform: [{ rotate: vinylIdleRotate }, { rotate: vinylFlipRotate }] }]}>
                {[0.92, 0.83, 0.74, 0.65, 0.56].map(f => (
                  <View key={f} style={[sf.groove, { borderColor: grooveCol, width: BIG_DISC * f, height: BIG_DISC * f, borderRadius: BIG_DISC * f / 2 }]} />
                ))}
                <View style={[sf.bigLabel, { backgroundColor: labelColor }]}>
                  {discoverCover
                    ? <ExpoImage source={{ uri: discoverCover }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                    : <Text style={[sf.bigLabelText, { color: labelInk }]} allowFontScaling={false}>LISTEND</Text>}
                </View>
                <View style={[sf.bigHole, { backgroundColor: discColor }]} />
              </Animated.View>
            </Pressable>

            <Text style={[sf.heroTitle, { color: colors.onSolid }]}>{'What will you\nhear next?'}</Text>
            <Text style={[sf.heroHint, { color: colors.onSolid }]}>One of {FLIP_POOL.length.toLocaleString()} albums to hear in your life</Text>
            <Pressable
              accessibilityRole="button"
              disabled={spinning}
              style={({ pressed }) => [sf.flipBtn, { backgroundColor: colors.onSolid, opacity: pressed ? 0.85 : 1 }]}
              onPress={handleFlipPress}>
              <Text style={[sf.flipBtnText, colors.themed && { color: colors.solid }]}>{spinning ? 'Flipping…' : 'Flip a Record'}</Text>
            </Pressable>
          </View>
        )}

        {/* ── Pool exhausted ──────────────────────────────────────────── */}
        {poolExhausted && !hasPending && (
          <View style={[sf.emptyCard, { backgroundColor: colors.surface }]}>
            <FontAwesome name="trophy" size={40} color={colors.tint} />
            <Text style={[sf.emptyTitle, { color: colors.text }]}>You've flipped every record!</Text>
            <Text style={[sf.emptySubtext, { color: colors.subtext }]}>
              Albums return to the pool once you dismiss or log them.
            </Text>
          </View>
        )}

        {/* ── After a flip: the album ─────────────────────────────────── */}
        {hasAlbum && currentFlip && (
          <Animated.View style={[sf.album, { opacity: revealAnim, transform: [{ translateY: revealTranslateY }] }]}>
            <Animated.View style={{ height: COVER, transform: [{ scale: revealScale }] }}>
              <Animated.View style={[sf.disc, sf.coverDisc, { backgroundColor: paleDisc ? '#F5ECD8' : '#1A0F0A', transform: [{ translateX: discX }, { rotate: discTurn }] }]}>
                {[0.88, 0.74, 0.6].map(f => (
                  <View key={f} style={[sf.groove, { borderColor: paleDisc ? '#D9CBB0' : '#3A2820', width: COVER_DISC * f, height: COVER_DISC * f, borderRadius: COVER_DISC * f / 2 }]} />
                ))}
                <View style={[sf.coverLabel, { backgroundColor: page ? pg.background : colors.solid }]}>
                  {!!artworkUrl && <ExpoImage source={{ uri: artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />}
                </View>
                <View style={[sf.coverHole, { backgroundColor: paleDisc ? '#F5ECD8' : '#1A0F0A' }]} />
              </Animated.View>
              <Pressable
                onPress={openAlbum}
                accessibilityRole="button"
                accessibilityLabel={`Open ${currentFlip.title}`}
                style={({ pressed }) => [sf.cover, { opacity: pressed ? 0.85 : 1 }]}>
                <AlbumArt artworkUrl={artworkUrl} coverColor={currentFlip.coverColor} letter={currentFlip.title.charAt(0)} size={COVER} />
              </Pressable>
            </Animated.View>

            <View style={sf.titleRow}>
              <Pressable onPress={openAlbum} style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.65 : 1 })}>
                <Text style={[sf.albumTitle, { color: pg.text }]} numberOfLines={3}>{currentFlip.title}</Text>
              </Pressable>
              {!isDone && (
                <Pressable
                  onPress={toggleWanted}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isWanted }}
                  accessibilityLabel={isWanted ? 'Remove from Want to Listen' : 'Add to Want to Listen'}
                  style={({ pressed }) => [sf.saveBtn, { backgroundColor: card.bg, opacity: pressed ? 0.7 : 1 }]}>
                  <FontAwesome name={isWanted ? 'bookmark' : 'bookmark-o'} size={17} color={pg.text} />
                </Pressable>
              )}
            </View>
            <View style={sf.byline}>
              <Pressable
                onPress={() => router.push({ pathname: '/artist-detail', params: { name: currentFlip.artist } } as any)}
                style={({ pressed }) => ({ flexShrink: 1, opacity: pressed ? 0.65 : 1 })}>
                <Text style={[sf.albumArtist, { color: pg.subtext }]} numberOfLines={1}>{currentFlip.artist}</Text>
              </Pressable>
              <Text style={[sf.albumArtist, { color: pg.subtext }]}>
                {showStats ? '' : ` · ${currentFlip.year}`}{currentFlip.genre ? ` · ${currentFlip.genre}` : ''}
              </Text>
            </View>
            {isDone && (
              <View style={sf.loggedBadge}>
                <Ionicons name="headset" size={14} color={pg.text} />
                <Text style={[sf.loggedBadgeText, { color: pg.text }]}>Listend</Text>
              </View>
            )}

            {/* Logged: your rating, until the next flip */}
            {isDone && ownRating > 0 && (
              <Pressable
                onPress={openAlbum}
                accessibilityRole="button"
                accessibilityLabel={`Your rating: ${ownRating} out of 10. Open the album`}
                style={({ pressed }) => [sf.infoCard, sf.mineCard, { backgroundColor: card.bg, opacity: pressed ? 0.75 : 1 }]}>
                <Text style={[sf.aboutHeading, { color: pg.text }]}>Your rating</Text>
                <MyRating rating={Math.round(ownRating)} color={pg.text} offColor={card.off} textColor={pg.text} />
              </Pressable>
            )}
            {isDone && wait}

            {showStats && (
              <View style={[sf.infoCard, sf.statRow, { backgroundColor: card.bg }]}>
                <Stat value={String(currentFlip.year)} label="Year" colors={pg} />
                {(!albumInfo || albumInfo.minutes !== null) && (
                  <Stat
                    value={albumInfo ? `${albumInfo.minutes} min` : '…'}
                    label={albumInfo ? `${albumInfo.songs} ${albumInfo.songs === 1 ? 'song' : 'songs'}` : 'Length'}
                    colors={pg} />
                )}
                {(!albumInfo || score !== null) && (
                  <Stat value={score !== null ? score.toFixed(1) : '…'} label="Listend score" colors={pg} />
                )}
              </View>
            )}

            {(showAbout || !!albumInfo?.friends.length) && (
              <View style={[sf.infoCard, { backgroundColor: card.bg, gap: 12 }]}>
                {showAbout && (
                  <View style={{ gap: 4, minHeight: 84 }}>
                    {albumInfo?.blurb && (
                      <>
                        <Text style={[sf.aboutHeading, { color: pg.text }]}>{albumInfo.blurb.matters ? 'Why it matters' : 'Good to know'}</Text>
                        <Text style={[sf.aboutText, { color: pg.text }]}>{albumInfo.blurb.text}</Text>
                        {albumInfo.blurb.source && (
                          <Pressable
                            disabled={!albumInfo.blurb.url}
                            hitSlop={8}
                            style={{ alignSelf: 'flex-start' }}
                            onPress={() => albumInfo.blurb?.url && Linking.openURL(albumInfo.blurb.url)}>
                            <Text style={[sf.aboutSource, { color: pg.subtext }]}>From {albumInfo.blurb.source}</Text>
                          </Pressable>
                        )}
                      </>
                    )}
                  </View>
                )}
                {!!albumInfo?.friends.length && (
                  <Pressable onPress={openAlbum} style={({ pressed }) => [sf.heardRow, { opacity: pressed ? 0.65 : 1 }]}>
                    <View style={{ flexDirection: 'row' }}>
                      {albumInfo.friends.slice(0, 3).map((f, i) => (
                        <View key={f.id} style={[sf.heardFace, { backgroundColor: pg.placeholder, borderColor: card.bg, marginLeft: i ? -9 : 0 }]}>
                          {f.avatarUrl
                            ? <ExpoImage source={{ uri: f.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                            : <Text style={[sf.heardLetter, { color: pg.text }]}>{f.handle.replace(/^@/, '').charAt(0).toUpperCase()}</Text>}
                        </View>
                      ))}
                    </View>
                    <Text style={[sf.heardText, { color: pg.text }]} numberOfLines={1}>
                      {albumInfo.friends.length === 1 ? `${albumInfo.friends[0].handle} has listened` : `${albumInfo.friends.length} friends have listened`}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}

            {!isDone && (
              <View style={sf.actionsBlock}>
                {showHowWas && (
                  <Text style={[sf.howWasHeading, { color: pg.text }]}>
                    {streak > 0 ? `Log it to keep your ${STREAK_META[getStreakTier(streak)].label} going` : 'Did you listen?'}
                  </Text>
                )}
                <View style={sf.howWasRow}>
                  {showAlbumCard ? (
                    <>
                      <Pressable
                        style={({ pressed }) => [sf.actionPrimary, sf.flex1, { backgroundColor: pg.text, opacity: pressed ? 0.8 : 1 }]}
                        onPress={handleStream}>
                        <Text style={[sf.actionPrimaryText, { color: pg.background }]}>Listen now</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [sf.actionSecondary, sf.flex1, { backgroundColor: card.bg, opacity: pressed ? 0.8 : 1 }]}
                        onPress={startLog}>
                        <Text style={[sf.actionSecondaryText, { color: pg.text }]}>Log It</Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <Pressable
                        style={({ pressed }) => [sf.actionPrimary, sf.flex1, { backgroundColor: pg.text, opacity: pressed ? 0.8 : 1 }]}
                        onPress={startLog}>
                        <Text style={[sf.actionPrimaryText, { color: pg.background }]}>Log It</Text>
                      </Pressable>
                      <Pressable
                        style={({ pressed }) => [sf.actionSecondary, sf.flex1, { backgroundColor: card.bg, opacity: pressed ? 0.8 : 1 }]}
                        onPress={() => markDidntListen(currentFlip.id)}>
                        <Text style={[sf.actionSecondaryText, { color: pg.text }]}>Didn't Listen</Text>
                      </Pressable>
                    </>
                  )}
                </View>
                {showHowWas && (
                  <Pressable onPress={handleStream} hitSlop={8} style={({ pressed }) => [sf.notYet, { opacity: pressed ? 0.6 : 1 }]}>
                    <Text style={[sf.notYetText, { color: pg.subtext }]}>
                      Not yet? <Text style={{ color: pg.text, fontWeight: '800' }}>Listen now</Text>
                    </Text>
                  </Pressable>
                )}
              </View>
            )}

            {!isDone && wait}
          </Animated.View>
        )}

        {/* ── Your flips ──────────────────────────────────────────────── */}
        <View style={[sf.lower, { backgroundColor: look.background }, showRecord && sf.lowerSheet]}>
          {streak > 0 && (
            <View style={{ marginBottom: 24 }}>
              <StreakCard streak={streak} isDark={look.isDark} colors={look} onCover={hasAlbum && !!page} />
              <Pressable
                onPress={() => setStreakShareOpen(true)}
                hitSlop={6}
                style={({ pressed }) => [sf.shareStreak, { opacity: pressed ? 0.6 : 1 }]}>
                <ShareIcon size={16} color={look.tint} />
                <Text style={{ color: look.tint, fontSize: 13.5, fontWeight: '700' }}>Share your streak</Text>
              </Pressable>
            </View>
          )}

          {!poolExhausted && (() => {
            const total           = FLIP_POOL.length;
            const flipped         = new Set(history.map(r => r.id)).size;
            const flipLoggedCount = new Set(history.filter(r => r.status === 'logged').map(r => r.id)).size;
            const listened        = libraryLoggedIds.size;
            // The one on the page now is already the biggest thing on it.
            const past            = history.filter((r, i) => !(hasPending && r.id === currentFlip?.id) && history.findIndex(x => x.id === r.id) === i).slice(0, 3);
            return (
              <>
                <Pressable
                  onPress={() => setFullListVisible(true)}
                  hitSlop={6}
                  accessibilityRole="button"
                  style={({ pressed }) => [sf.lowerHead, { opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={[sf.lowerTitle, { color: look.text }]}>Your flips</Text>
                  <Text style={[sf.lowerCount, { color: look.subtext }]}>{flipped} flipped, {flipLoggedCount} logged</Text>
                  <Ionicons name="chevron-forward" size={14} color={look.subtext} />
                </Pressable>
                {past.length > 0 && (
                  <View style={sf.thumbRow}>
                    {past.map(record => {
                      const hit = recentCache[record.id];
                      const cover = hit?.artworkUrl || poolCache[record.id];
                      return (
                        <Pressable
                          key={`${record.id}-${record.flippedAt}`}
                          accessibilityRole="button"
                          accessibilityLabel={`${record.title} by ${record.artist}`}
                          style={({ pressed }) => [sf.thumb, { backgroundColor: record.coverColor, opacity: pressed ? 0.8 : 1 }]}
                          onPress={() => router.push({
                            pathname: '/album-detail',
                            params: { id: hit?.spotifyId || record.id, title: record.title, artist: record.artist, year: String(record.year), artworkUrl: cover ?? '' },
                          } as any)}>
                          {cover
                            ? <ExpoImage source={{ uri: cover }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                            : <Text style={sf.thumbLetter}>{record.title.charAt(0).toUpperCase()}</Text>}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <Pressable onPress={() => setFullListVisible(true)} style={({ pressed }) => ({ marginTop: 16, gap: 8, opacity: pressed ? 0.7 : 1 })}>
                  <Text style={[sf.progressText, { color: look.text }]}>{listened.toLocaleString()} of {total.toLocaleString()} listened</Text>
                  <View style={[sf.track, { backgroundColor: look.surface }]}>
                    <View style={[sf.fill, { backgroundColor: look.tint, width: `${listened > 0 ? Math.max(2, listened / total * 100) : 0}%` }]} />
                  </View>
                </Pressable>
              </>
            );
          })()}

          {/* ── Friends discovering today ───────────────────────────── */}
          {friendFlips.length > 0 && (
            <View style={sf.friendsBlock}>
              <Text style={[sf.friendsHeading, { color: look.text }]}>
                {friendFlips.length === 1 ? '1 friend discovered today' : `${friendFlips.length} friends discovered today`}
              </Text>
              {friendFlips.map(f => (
                <View key={f.userId} style={[sf.friendRow, { backgroundColor: look.surface }]}>
                  {f.avatarUrl ? (
                    <ExpoImage source={{ uri: f.avatarUrl }} style={sf.friendAvatar} contentFit="cover" cachePolicy="disk" />
                  ) : (
                    <View style={[sf.friendAvatar, { backgroundColor: look.placeholder, justifyContent: 'center', alignItems: 'center' }]}>
                      <Text style={{ color: look.tint, fontSize: 13, fontWeight: '700' }}>{f.handle.replace(/^@/, '').charAt(0).toUpperCase()}</Text>
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={[sf.friendName, { color: look.text }]} numberOfLines={1}>{f.handle}</Text>
                    <Text style={[sf.friendAlbum, { color: look.subtext }]} numberOfLines={1}>
                      {f.albumTitle}{f.albumArtist ? ` · ${f.albumArtist}` : ''}
                    </Text>
                  </View>
                  {f.streak > 0 && (
                    <View style={sf.friendStreak}>
                      <FontAwesome name="fire" size={12} color={look.tint} />
                      <Text style={[sf.friendStreakNum, { color: look.tint }]}>{f.streak}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          )}
        </View>
      </ScrollView>
      )}

      {/* Over the record there's only the back button; once it's gone, a bar. */}
      {(!showRecord || pastRecord) && (
        <View pointerEvents="none" style={[sf.topBar, { height: barH, paddingTop: insets.top, backgroundColor: isLoaded ? look.background : colors.background }]}>
          <Text style={[sf.topBarTitle, { color: look.text }]}>Flip a Record</Text>
        </View>
      )}
      <Pressable
        onPress={() => router.back()}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={({ pressed }) => [sf.backBtn, { top: insets.top + 4, backgroundColor: hasAlbum ? card.bg : colors.surface, opacity: pressed ? 0.7 : 1 }]}>
        <Ionicons name="chevron-back" size={24} color={look.text} style={{ marginLeft: -2 }} />
      </Pressable>
    </>
  );
}

function Stat({ value, label, colors }: { value: string; label: string; colors: { text: string; subtext: string } }) {
  return (
    <View style={sf.stat}>
      <Text style={[sf.statValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      <Text style={[sf.statLabel, { color: colors.subtext }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const sf = StyleSheet.create({
  topBar:      { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  backBtn:     { position: 'absolute', left: 16, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },

  // Before a flip. The extra bottom padding is what the sheet below covers.
  hero:        { overflow: 'hidden', paddingHorizontal: PAGE_PAD, paddingBottom: 26 + 28 },
  bigDiscWrap: { alignSelf: 'center', marginTop: -BIG_DISC * 0.25 },
  disc:        { alignItems: 'center', justifyContent: 'center' },
  groove:      { position: 'absolute', borderWidth: 1 },
  bigLabel:    { width: BIG_DISC * 0.36, height: BIG_DISC * 0.36, borderRadius: BIG_DISC * 0.18, overflow: 'hidden', alignItems: 'center', paddingTop: BIG_DISC * 0.08 },
  bigLabelText:{ fontSize: 17, fontWeight: '800', letterSpacing: 4 },
  bigHole:     { position: 'absolute', width: 14, height: 14, borderRadius: 7 },
  heroTitle:   { fontSize: 32, lineHeight: 36, fontWeight: '800', letterSpacing: -1, marginTop: 20 },
  heroHint:    { fontSize: 15, fontWeight: '500', marginTop: 6 },
  flipBtn:     { alignItems: 'center', justifyContent: 'center', height: 52, borderRadius: 26, marginTop: 18 },
  flipBtnText: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3, color: '#F5ECD8' },

  // Pool exhausted
  emptyCard:    { borderRadius: 20, padding: 40, alignItems: 'center', gap: 14, marginHorizontal: PAGE_PAD },
  emptyTitle:   { fontSize: 20, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3 },
  emptySubtext: { fontSize: 14, textAlign: 'center', lineHeight: 20 },

  // After a flip
  album:      { paddingHorizontal: PAGE_PAD, overflow: 'visible' },
  cover:      { width: COVER, height: COVER, borderRadius: 14, overflow: 'hidden' },
  coverDisc:  { position: 'absolute', left: 0, top: (COVER - COVER_DISC) / 2, width: COVER_DISC, height: COVER_DISC, borderRadius: COVER_DISC / 2 },
  coverLabel: { width: COVER_DISC * 0.36, height: COVER_DISC * 0.36, borderRadius: COVER_DISC * 0.18, overflow: 'hidden' },
  coverHole:  { position: 'absolute', width: 9, height: 9, borderRadius: 4.5 },
  albumTitle: { fontSize: 30, fontWeight: '800', letterSpacing: -0.8, lineHeight: 35 },
  byline:     { flexDirection: 'row', marginTop: 4 },
  albumArtist:{ fontSize: 16, lineHeight: 21, fontWeight: '500' },
  loggedBadge:     { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 },
  loggedBadgeText: { fontSize: 13, fontWeight: '700' },
  infoCard:   { borderRadius: 18, paddingHorizontal: 16, paddingVertical: 14, marginTop: 10 },
  statRow:    { flexDirection: 'row', marginTop: 16, paddingHorizontal: 8 },
  stat:       { flex: 1, alignItems: 'center', gap: 1 },
  statValue:  { fontSize: 20, fontWeight: '800', letterSpacing: -0.4 },
  statLabel:  { fontSize: 12.5, fontWeight: '600' },
  aboutHeading:{ fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  aboutText:  { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  aboutSource:{ fontSize: 12, fontWeight: '600', marginTop: 2 },
  heardRow:   { flexDirection: 'row', alignItems: 'center', gap: 9 },
  heardFace:  { width: 30, height: 30, borderRadius: 15, borderWidth: 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  heardLetter:{ fontSize: 12, fontWeight: '800' },
  heardText:  { fontSize: 14, fontWeight: '700', flexShrink: 1 },

  actionsBlock:  { marginTop: 16, gap: 10 },
  howWasHeading: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  howWasRow:     { flexDirection: 'row', gap: 10 },

  actionPrimary:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 25, height: 50, paddingHorizontal: 16 },
  actionPrimaryText:  { fontSize: 15, fontWeight: '800' },
  actionSecondary:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 25, height: 50, paddingHorizontal: 16 },
  actionSecondaryText:{ fontSize: 15, fontWeight: '700' },
  flex1: { flex: 1 },

  titleRow:   { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 20 },
  saveBtn:    { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  mineCard:   { gap: 10 },
  notYet:     { alignSelf: 'center', paddingVertical: 4 },
  notYetText: { fontSize: 14, fontWeight: '600' },

  countdownBig: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginTop: 18, marginBottom: 4 },
  countdown:     { fontSize: 14, fontWeight: '600', textAlign: 'center', marginTop: 16 },
  cooldownUpsell: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    alignSelf: 'center', marginTop: 12,
    paddingVertical: 8, paddingHorizontal: 14,
    borderRadius: 999,
  },
  cooldownUpsellText: { fontSize: 12.5, fontWeight: '700', letterSpacing: -0.1 },

  // Your flips
  lower:       { paddingHorizontal: PAGE_PAD, paddingTop: 32 },
  lowerSheet:  { marginTop: -28, paddingTop: 24, borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  shareStreak: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, marginTop: 8 },
  lowerHead:   { flexDirection: 'row', alignItems: 'center', gap: 4 },
  lowerTitle:  { fontSize: 19, fontWeight: '800', letterSpacing: -0.4, flex: 1 },
  lowerCount:  { fontSize: 14, fontWeight: '600' },
  thumbRow:    { flexDirection: 'row', gap: 10, marginTop: 12 },
  thumb:       { width: THUMB, height: THUMB, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  thumbLetter: { color: 'rgba(255,255,255,0.75)', fontSize: 28, fontWeight: '700' },
  progressText:{ fontSize: 14, fontWeight: '700' },
  track:       { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill:        { height: 8, borderRadius: 4 },

  // Friends section
  friendsBlock:   { marginTop: 28, gap: 10 },
  friendsHeading: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  friendRow:      { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18 },
  friendAvatar:   { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', flexShrink: 0 },
  friendName:     { fontSize: 15, fontWeight: '700' },
  friendAlbum:    { fontSize: 13 },
  friendStreak:   { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  friendStreakNum:{ fontSize: 13, fontWeight: '700', color: '#D4A017' },

  // Streaming sheet
  streamOverlay: { flex: 1, justifyContent: 'flex-end' },
  streamSheet:   { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingBottom: 40 },
  streamHandle:  { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 16 },
  streamTitle:   { fontSize: 20, fontWeight: '800', letterSpacing: -0.5, paddingHorizontal: 20, marginBottom: 12 },
  streamRow:     { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16 },
  streamLabel:   { flex: 1, fontSize: 16, fontWeight: '700' },
});
