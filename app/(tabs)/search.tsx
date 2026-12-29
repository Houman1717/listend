import {
  StyleSheet,
  View,
  Text,
  TextInput,
  FlatList,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Alert,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useRef, useCallback, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { CompactRating } from '@/components/CompactRating';
import { useSongReviews } from '@/context/SongReviewsContext';
import { useAlbums, PendingAlbum, WantToListenAlbum } from '@/context/AlbumsContext';
import { CatalogAlbum, CatalogTrack, CatalogArtist } from '@/context/CatalogService';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchPlaylistAlbums, fetchMosaicArtwork } from '@/lib/playlistArtwork';
import { SONG_PLAYLIST_LIKE_PREFIX, fetchSongPlaylistsByIds, isSongPlaylistLikeId, songPlaylistCovers } from '@/lib/songPlaylists';
import { handleText, handleOrName, nameOrHandle } from '@/lib/userHandle';
import { openSongPage } from '@/lib/openSong';
import { useSearchPicks } from '@/hooks/useSearchPicks';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { fetchMembers, rankMembers, memberQuery } from '@/lib/memberSearch';
import { useAppColors, useAppStyles, type AppColors } from '@/hooks/useAppColors';
import { closeKeyboardOnTap } from '@/lib/keyboard';

// ─── Backend URL ──────────────────────────────────────────────────────────────

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

// ─── Types ────────────────────────────────────────────────────────────────────

type SearchTab = 'albums' | 'songs' | 'artists' | 'users' | 'playlists';

type UserProfile = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  is_pro?: boolean | null;
};

type PlaylistSearchResult = {
  id: string;
  name: string;
  description?: string;
  albumCount: number;
  artworkUrls: string[];
  ownerId?: string;
  ownerUsername?: string;
  isFeatured: boolean;
  featuredEmoji?: string;
  rawFeaturedId?: string;
  /** Song playlist: id is 'song:{uuid}' and albumCount counts songs. */
  isSongPlaylist?: boolean;
};

type ResultItem =
  | (CatalogAlbum  & { kind: 'album'  })
  | (CatalogTrack  & { kind: 'song'   })
  | (CatalogArtist & { kind: 'artist' });

// A recent-search entry stores the full item so we can show artwork + subtitle.
type RecentItem = {
  kind: 'album' | 'song' | 'artist' | 'playlist' | 'user';
  id: string;
  title: string;
  subtitle: string;
  artworkUrl: string;
  circular: boolean;
  // album/song extras for direct navigation
  albumArtist?: string;
  albumYear?: string;
  // artist extras
  artistName?: string;
  // playlist extras
  artworkUrls?: string[];
  isFeatured?: boolean;
  rawFeaturedId?: string;
  featuredEmoji?: string;
  playlistDescription?: string;
  playlistOwnerId?: string;
  // user extras
  userId?: string;
};

const TABS: { key: SearchTab; label: string }[] = [
  { key: 'albums',    label: 'Albums'          },
  { key: 'songs',     label: 'Songs'           },
  { key: 'artists',   label: 'Artists'         },
  { key: 'users',     label: 'Listend Members' },
  { key: 'playlists', label: 'Playlists'       },
];

const RECENT_KEY = '@listend:recentItems_v2';
const MAX_RECENT = 10;

// ─── Backend search ───────────────────────────────────────────────────────────

async function searchBackend(tab: SearchTab, query: string): Promise<ResultItem[]> {
  if (tab === 'users') return [];

  const type = tab === 'albums' ? 'album' : tab === 'songs' ? 'track' : 'artist';
  const q = encodeURIComponent(query.trim());
  const res = await fetch(`${API_URL}/search?q=${q}&type=${type}`);
  if (!res.ok) throw new Error(`/search → ${res.status}`);
  const data = await res.json();

  if (tab === 'albums')  return (data as CatalogAlbum[]).map(a => ({ kind: 'album'  as const, ...a }));
  if (tab === 'songs')   return (data as CatalogTrack[]).map(t => ({ kind: 'song'   as const, ...t }));
  return                        (data as CatalogArtist[]).map(a => ({ kind: 'artist' as const, ...a }));
}

async function searchPlaylists(query: string): Promise<PlaylistSearchResult[]> {
  const q = query.trim().toLowerCase();
  const results: PlaylistSearchResult[] = [];

  // Featured playlists
  try {
    const resp = await fetch(`${API_URL}/api/featured-playlists`);
    if (resp.ok) {
      const featured: any[] = await resp.json();
      for (const p of featured) {
        if (
          (p.name ?? '').toLowerCase().includes(q) ||
          (p.description ?? '').toLowerCase().includes(q)
        ) {
          results.push({
            id: `featured:${p.id}`,
            rawFeaturedId: p.id,
            name: p.name,
            description: p.description ?? undefined,
            albumCount: (p.artworkUrls ?? []).length,
            artworkUrls: (p.artworkUrls ?? []).slice(0, 4),
            isFeatured: true,
            featuredEmoji: p.emoji,
          });
        }
      }
    }
  } catch {}

  // User playlists from Supabase
  const pattern = `%${query.trim()}%`;
  const { data: pls } = await supabase
    .from('playlists')
    .select('id, name, description, user_id, created_at')
    .or(`name.ilike.${pattern},description.ilike.${pattern}`)
    .order('created_at', { ascending: false })
    .limit(30);

  if (pls && pls.length > 0) {
    const playlistIds = (pls as any[]).map(p => p.id as string);
    const ownerIds    = [...new Set((pls as any[]).map(p => p.user_id as string))];

    const [pas, profilesResult] = await Promise.all([
      fetchPlaylistAlbums(playlistIds),
      supabase.from('profiles').select('id, username, display_name').in('id', ownerIds),
    ]);

    const albumIdsByPlaylist = new Map<string, string[]>(
      playlistIds.map(id => [id, pas.filter(a => a.playlist_id === id).map(a => a.spotify_id)])
    );
    const artworkMap = await fetchMosaicArtwork(
      playlistIds.map(id => ({ albumIds: albumIdsByPlaylist.get(id) ?? [] })),
      ownerIds,
    );

    const usernameById = new Map<string, string>(
      (profilesResult.data ?? []).map((p: any) => [p.id as string, (p.username ?? '') as string])
    );
    const handleById = new Map<string, string>(
      (profilesResult.data ?? []).map((p: any) => [p.id as string, handleOrName(p.username, p.display_name, p.id, '')])
    );

    for (const p of pls as any[]) {
      const albumIds    = albumIdsByPlaylist.get(p.id) ?? [];
      const artworkUrls = albumIds.slice(0, 4).map(id => artworkMap.get(id) ?? '').filter(Boolean);
      results.push({
        id:            p.id,
        name:          p.name,
        description:   p.description ?? undefined,
        albumCount:    albumIds.length,
        artworkUrls,
        ownerId:       p.user_id,
        ownerUsername: handleById.get(p.user_id) ?? '',
        isFeatured:    false,
      });
    }
  }

  // Song playlists (separate table; shown after album playlists)
  const { data: spls } = await supabase
    .from('song_playlists')
    .select('id, name, description, user_id, created_at')
    .or(`name.ilike.${pattern},description.ilike.${pattern}`)
    .order('created_at', { ascending: false })
    .limit(30);
  if (spls && spls.length > 0) {
    const [full, profilesResult] = await Promise.all([
      fetchSongPlaylistsByIds((spls as any[]).map(p => p.id as string)),
      supabase.from('profiles').select('id, username, display_name').in('id', [...new Set((spls as any[]).map(p => p.user_id as string))]),
    ]);
    const handleById = new Map<string, string>(
      (profilesResult.data ?? []).map((p: any) => [p.id as string, handleOrName(p.username, p.display_name, p.id, '')])
    );
    for (const pl of full ?? []) {
      results.push({
        id:             `${SONG_PLAYLIST_LIKE_PREFIX}${pl.id}`,
        name:           pl.name,
        description:    pl.description,
        albumCount:     pl.songs.length,
        artworkUrls:    songPlaylistCovers(pl),
        ownerId:        pl.userId,
        ownerUsername:  handleById.get(pl.userId) ?? '',
        isFeatured:     false,
        isSongPlaylist: true,
      });
    }
  }

  return results;
}


function resultToRecentItem(item: ResultItem): RecentItem {
  if (item.kind === 'album') {
    return {
      kind: 'album',
      id: item.id,
      title: item.title,
      subtitle: item.artist + (item.year ? ` · ${item.year}` : ''),
      artworkUrl: item.artworkUrl,
      circular: false,
      albumArtist: item.artist,
      albumYear: String(item.year ?? ''),
    };
  }
  if (item.kind === 'song') {
    return {
      kind: 'song',
      id: item.id,
      title: item.title,
      subtitle: item.artist,
      artworkUrl: item.artworkUrl,
      circular: false,
      albumArtist: item.artist,
    };
  }
  // artist
  return {
    kind: 'artist',
    id: item.id,
    title: item.name,
    subtitle: item.genre ?? '',
    artworkUrl: item.artworkUrl,
    circular: true,
  };
}

// ─── Row components ───────────────────────────────────────────────────────────

function AlbumRow({
  item, isDark, colors, isBookmarked, isLogged, onView, onLog, onBookmark, onSaveRecent,
}: {
  item: CatalogAlbum & { kind: 'album' };
  isDark: boolean;
  colors: AppColors;
  isBookmarked: boolean;
  isLogged: boolean;
  onView: () => void;
  onLog: () => void;
  onBookmark: () => void;
  onSaveRecent: () => void;
}) {
  const s = useAppStyles(sBase);
  return (
    <View style={s.resultRow}>
      <Pressable
        style={({ pressed }) => [
          s.resultMain,
          { backgroundColor: pressed ? colors.placeholder : 'transparent' },
        ]}
        onPress={() => { onSaveRecent(); onView(); }}>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={s.artwork} 
            contentFit="cover" cachePolicy="disk"
          />
        ) : (
          <View style={[s.artwork, s.artPlaceholder, { backgroundColor: colors.placeholder }]} />
        )}
        <View style={s.resultText}>
          <Text style={[s.resultTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
          <Text style={[s.resultSub, { color: colors.subtext }]} numberOfLines={1}>
            {item.artist}{item.year ? ` · ${item.year}` : ''}
          </Text>
          {isLogged && (
            <Text style={s.loggedLabel}>Listend</Text>
          )}
        </View>
      </Pressable>
      <Pressable onPress={onBookmark} hitSlop={12} style={s.actionBtn}>
        <FontAwesome
          name={isBookmarked ? 'bookmark' : 'bookmark-o'}
          size={17}
          color={isBookmarked ? colors.tint : colors.subtext}
        />
      </Pressable>
      <Pressable onPress={() => { onSaveRecent(); onLog(); }} hitSlop={8} style={s.actionBtn}>
        <Text style={[s.plusIcon, { color: colors.tint }]}>+</Text>
      </Pressable>
    </View>
  );
}

function SongRow({ item, isDark, colors, myRating, onSaveRecent, onPress }: {
  item: CatalogTrack & { kind: 'song' };
  isDark: boolean;
  colors: AppColors;
  /** The user's own rating, when they've logged this song (0 = listened, unrated). */
  myRating?: number;
  onSaveRecent: () => void;
  onPress: () => void;
}) {
  const s = useAppStyles(sBase);
  return (
    <Pressable
      style={({ pressed }) => [s.resultRow, { paddingRight: 16, backgroundColor: pressed ? colors.placeholder : 'transparent' }]}
      onPress={() => { onSaveRecent(); onPress(); }}>
      <View style={s.resultMain}>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={s.artwork} 
            contentFit="cover" cachePolicy="disk"
          />
        ) : (
          <View style={[s.artwork, s.artPlaceholder, { backgroundColor: colors.placeholder }]}>
            <FontAwesome name="music" size={18} color={colors.subtext} />
          </View>
        )}
        <View style={s.resultText}>
          <Text style={[s.resultTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
          <Text style={[s.resultSub, { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
        </View>
        {myRating !== undefined && (
          myRating > 0 ? (
            <View style={s.songRating}>
              <CompactRating value={myRating} />
            </View>
          ) : (
            <FontAwesome name="check" size={12} color={colors.tint} />
          )
        )}
      </View>
    </Pressable>
  );
}

function ArtistRow({ item, isDark, colors, onPress, onSaveRecent }: {
  item: CatalogArtist & { kind: 'artist' };
  isDark: boolean;
  colors: AppColors;
  onPress: () => void;
  onSaveRecent: () => void;
}) {
  const s = useAppStyles(sBase);
  return (
    <Pressable
      style={({ pressed }) => [s.resultRow, { paddingRight: 16, backgroundColor: pressed ? colors.placeholder : 'transparent' }]}
      onPress={() => { onSaveRecent(); onPress(); }}>
      <View style={s.resultMain}>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={[s.artwork, { borderRadius: 26 }]} 
            contentFit="cover" cachePolicy="disk"
          />
        ) : (
          <View style={[s.artwork, { borderRadius: 26, backgroundColor: colors.placeholder, justifyContent: 'center', alignItems: 'center' }]}>
            <Text style={[s.artistInitial, { color: colors.subtext }]}>{item.name.charAt(0).toUpperCase()}</Text>
          </View>
        )}
        <View style={s.resultText}>
          <Text style={[s.resultTitle, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
          {item.genre ? (
            <Text style={[s.resultSub, { color: colors.subtext }]} numberOfLines={1}>{item.genre}</Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

// ─── Playlist result row ──────────────────────────────────────────────────────

function PlaylistRow({
  item,
  isDark,
  colors,
  onPress,
  onSaveRecent,
}: {
  item: PlaylistSearchResult;
  isDark: boolean;
  colors: AppColors;
  onPress: () => void;
  onSaveRecent: () => void;
}) {
  const s = useAppStyles(sBase);
  const half       = 26;
  const emptyColor = colors.themed ? colors.border : isDark ? '#2e2018' : '#d4c4a8';

  return (
    <Pressable
      onPress={() => { onSaveRecent(); onPress(); }}
      style={({ pressed }) => [
        s.resultRow,
        { paddingRight: 16, backgroundColor: pressed ? colors.placeholder : 'transparent' },
      ]}>
      <View style={s.resultMain}>
        {/* 2×2 mosaic */}
        <View style={{ width: 52, height: 52, borderRadius: 4, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', flexShrink: 0 }}>
          {[0, 1, 2, 3].map(i => {
            const url = item.artworkUrls[i];
            return url ? (
              <ExpoImage key={i} source={{ uri: url }} style={{ width: half, height: half }} contentFit="cover" cachePolicy="disk" />
            ) : (
              <View key={i} style={{ width: half, height: half, backgroundColor: emptyColor }} />
            );
          })}
        </View>
        <View style={s.resultText}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={[s.resultTitle, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
            {item.isFeatured && (
              <View style={{ backgroundColor: colors.tint, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 }}>
                <Text style={{ color: colors.onTint, fontSize: 9, fontWeight: '700' }}>by Listend</Text>
              </View>
            )}
          </View>
          <Text style={[s.resultSub, { color: colors.subtext }]} numberOfLines={1}>
            {item.isFeatured
              ? (item.description ?? '')
              : `${item.albumCount === 1 ? `1 ${item.isSongPlaylist ? 'song' : 'album'}` : `${item.albumCount} ${item.isSongPlaylist ? 'songs' : 'albums'}`}${item.ownerUsername ? `  ·  ${item.ownerUsername}` : ''}`
            }
          </Text>
        </View>
      </View>
      <FontAwesome name="chevron-right" size={13} color={colors.textMuted} />
    </Pressable>
  );
}

// ─── Recent searches ──────────────────────────────────────────────────────────

const RECENT_TILE = 72;

// Tap to open it again, hold to take it off the row.
function RecentTile({ item, isDark, colors, onPress, onRemove, isPro = false }: {
  item: RecentItem;
  isDark: boolean;
  colors: AppColors;
  onPress: () => void;
  onRemove: () => void;
  isPro?: boolean;
}) {
  const s = useAppStyles(sBase);
  const empty = colors.surface;
  const shape = { width: RECENT_TILE, height: RECENT_TILE, borderRadius: item.circular ? RECENT_TILE / 2 : 8 };

  function confirmRemove() {
    Alert.alert('Remove from recent searches?', item.title, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: onRemove },
    ]);
  }

  return (
    <Pressable
      onPress={onPress}
      onLongPress={confirmRemove}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${item.kind === 'user' ? 'member' : item.kind}`}
      accessibilityHint="Hold to remove"
      style={({ pressed }) => [s.recentTile, { opacity: pressed ? 0.7 : 1 }]}>
      {item.kind === 'playlist' ? (
        <View style={[shape, { overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap', backgroundColor: empty }]}>
          {(item.artworkUrls ?? []).slice(0, 4).map((url, i) => (
            <ExpoImage key={i} source={{ uri: url }} style={{ width: RECENT_TILE / 2, height: RECENT_TILE / 2 }} contentFit="cover" cachePolicy="disk" />
          ))}
        </View>
      ) : item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={shape} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[shape, { backgroundColor: empty, justifyContent: 'center', alignItems: 'center' }]}>
          <Text style={[s.recentInitial, { color: colors.subtext }]}>{item.title.charAt(0).toUpperCase()}</Text>
        </View>
      )}
      <View style={s.recentName}>
        <Text style={[s.recentTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
        {isPro && <ProBadge size="xs" />}
      </View>
    </Pressable>
  );
}

// ─── User result row ──────────────────────────────────────────────────────────

function UserRow({
  item,
  isDark,
  colors,
  onPress,
  onSaveRecent,
}: {
  item: UserProfile;
  isDark: boolean;
  colors: AppColors;
  onPress: () => void;
  onSaveRecent: () => void;
}) {
  const s = useAppStyles(sBase);
  const name    = nameOrHandle(item.display_name, item.username, item.id, 'Unknown');
  const initial = name.charAt(0).toUpperCase();

  return (
    <Pressable
      onPress={() => { onSaveRecent(); onPress(); }}
      style={({ pressed }) => [
        s.resultRow,
        { paddingRight: 16, backgroundColor: pressed ? colors.placeholder : 'transparent' },
      ]}>
      <View style={s.resultMain}>
        {/* Avatar */}
        <ProRing who={item.id} size={44}>
          {item.avatar_url ? (
            <ExpoImage source={{ uri: item.avatar_url }} style={s.userAvatar} 
              contentFit="cover" cachePolicy="disk"
            />
          ) : (
            <View style={[s.userAvatar, s.userAvatarFallback, { backgroundColor: colors.placeholder }]}>
              <Text style={[s.userAvatarInitial, { color: colors.subtext }]}>{initial}</Text>
            </View>
          )}
        </ProRing>
        {/* Text */}
        <View style={s.resultText}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text style={[s.resultTitle, { color: colors.text, flexShrink: 1 }]} numberOfLines={1}>{name}</Text>
            {item.is_pro && <ProBadge size="xs" />}
          </View>
          {handleText(item.username, item.id) ? (
            <Text style={[s.resultSub, { color: colors.subtext }]} numberOfLines={1}>{handleText(item.username, item.id)}</Text>
          ) : null}
        </View>
        <FontAwesome name="chevron-right" size={13} color={colors.textMuted} />
      </View>
    </Pressable>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function SearchScreen() {
  const s = useAppStyles(sBase);
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { user } = useAuth();
  const { setPendingAlbum, wantToListen, addToWantToListen, removeFromWantToListen, loggedAlbums } = useAlbums();
  const { getSongReview } = useSongReviews();

  const [activeTab, setActiveTab] = useState<SearchTab>('albums');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ResultItem[]>([]);
  const [playlistResults, setPlaylistResults] = useState<PlaylistSearchResult[]>([]);
  const [userResults, setUserResults] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [recentItems, setRecentItems] = useState<RecentItem[]>([]);
  const { kind: picksKind, albums: picks, loading: picksLoading } = useSearchPicks();
  const { width } = useWindowDimensions();
  // 16 each side, two 8pt gaps. Whole points: a fraction can round up and push the
  // third cover onto the next line (it did on 430pt-wide iPhones).
  const trendSize = Math.floor((width - 32 - 16) / 3);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Each account has its own, or the next person to sign in on this phone sees
  // them. The first account to open Search keeps the old shared list.
  const recentKey = `${RECENT_KEY}:${user?.id ?? ''}`;
  useEffect(() => {
    let stale = false;
    setRecentItems([]);
    if (!user?.id) return;
    (async () => {
      let v = await AsyncStorage.getItem(recentKey);
      if (!v && (v = await AsyncStorage.getItem(RECENT_KEY))) await AsyncStorage.setItem(recentKey, v);
      await AsyncStorage.removeItem(RECENT_KEY);
      if (v && !stale) setRecentItems(JSON.parse(v));
    })().catch(() => {});
    return () => { stale = true; };
  }, [user?.id, recentKey]);

  // Gold tick for recently searched members. Looked up fresh rather than
  // saved with the recent entry — Pro can lapse, and a stored flag would
  // keep showing the tick forever.
  const [recentProIds, setRecentProIds] = useState<Set<string>>(new Set());
  const recentUserIdsKey = recentItems.filter(r => r.kind === 'user').map(r => r.id).sort().join(',');
  useEffect(() => {
    if (!recentUserIdsKey) return;
    let cancelled = false;
    supabase.from('profiles').select('id').in('id', recentUserIdsKey.split(',')).eq('is_pro', true)
      .then(({ data, error }) => {
        if (cancelled || error) return;
        setRecentProIds(new Set((data ?? []).map((r: any) => r.id)));
      });
    return () => { cancelled = true; };
  }, [recentUserIdsKey]);

  function saveRecentItem(item: ResultItem) {
    const entry = resultToRecentItem(item);
    setRecentItems((prev) => {
      const next = [entry, ...prev.filter((r) => !(r.kind === entry.kind && r.id === entry.id))].slice(0, MAX_RECENT);
      AsyncStorage.setItem(recentKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function savePlaylistRecent(item: PlaylistSearchResult) {
    const entry: RecentItem = {
      kind:               'playlist',
      id:                 item.id,
      title:              item.name,
      subtitle:           item.isFeatured ? (item.description ?? '') : (item.ownerUsername ?? ''),
      artworkUrl:         item.artworkUrls[0] ?? '',
      circular:           false,
      artworkUrls:        item.artworkUrls,
      isFeatured:         item.isFeatured,
      rawFeaturedId:      item.rawFeaturedId,
      featuredEmoji:      item.featuredEmoji,
      playlistDescription: item.description,
      playlistOwnerId:    item.ownerId,
    };
    setRecentItems((prev) => {
      const next = [entry, ...prev.filter((r) => !(r.kind === 'playlist' && r.id === entry.id))].slice(0, MAX_RECENT);
      AsyncStorage.setItem(recentKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function saveUserRecent(item: UserProfile) {
    const name = nameOrHandle(item.display_name, item.username, item.id, 'Unknown');
    const entry: RecentItem = {
      kind:      'user',
      id:        item.id,
      userId:    item.id,
      title:     name,
      subtitle:  handleText(item.username, item.id) ?? '',
      artworkUrl: item.avatar_url ?? '',
      circular:  true,
    };
    setRecentItems((prev) => {
      const next = [entry, ...prev.filter((r) => !(r.kind === 'user' && r.id === entry.id))].slice(0, MAX_RECENT);
      AsyncStorage.setItem(recentKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function removeRecentItem(kind: string, id: string) {
    setRecentItems((prev) => {
      const next = prev.filter((r) => !(r.kind === kind && r.id === id));
      AsyncStorage.setItem(recentKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function clearRecentItems() {
    setRecentItems([]);
    AsyncStorage.removeItem(recentKey).catch(() => {});
  }

  const search = useCallback(async (text: string, tab: SearchTab) => {
    if (!text.trim()) {
      setResults([]);
      setPlaylistResults([]);
      setUserResults([]);
      setSearched(false);
      return;
    }
    setSearched(true);

    if (tab === 'playlists') {
      setLoading(true);
      try {
        const items = await searchPlaylists(text.trim());
        setPlaylistResults(items);
      } catch (e) {
        console.error('[Search] Playlist search error:', e);
        setPlaylistResults([]);
      } finally {
        setLoading(false);
      }
      return;
    }

    if (tab === 'users') {
      // Require at least 2 characters before querying
      if (text.trim().length < 2) {
        setUserResults([]);
        setSearched(false);
        return;
      }
      setLoading(true);
      try {
        const data = rankMembers(await fetchMembers(text), memberQuery(text));

        // Filter out self + blocked users (both directions)
        const [blockedByMe, blockedByThem] = await Promise.all([
          supabase.from('blocked_users').select('blocked_id').eq('blocker_id', user?.id ?? ''),
          supabase.from('blocked_users').select('blocker_id').eq('blocked_id', user?.id ?? ''),
        ]);
        const blockedIds = new Set([
          ...(blockedByMe.data ?? []).map((r: any) => r.blocked_id),
          ...(blockedByThem.data ?? []).map((r: any) => r.blocker_id),
        ]);
        const filtered = (data ?? []).filter((u) => u.id !== user?.id && !blockedIds.has(u.id));
        setUserResults(filtered);
      } catch (e) {
        console.error('[Search] User search error:', e);
        setUserResults([]);
      } finally {
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    try {
      const items = await searchBackend(tab, text);
      setResults(items);
    } catch (e) {
      console.error('[Search] Error:', e);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  function handleChangeText(text: string) {
    setQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => search(text, activeTab), 400);
  }

  function handleSubmit() {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    search(query, activeTab);
  }

  function handleClear() { setQuery(''); setResults([]); setUserResults([]); setSearched(false); }

  function handleTabChange(tab: SearchTab) {
    setActiveTab(tab);
    setResults([]);
    setUserResults([]);
    setSearched(false);
    if (query.trim()) {
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
      search(query, tab);
    }
  }

  function handleRecentTap(item: RecentItem) {
    if (item.kind === 'album') {
      router.push({
        pathname: '/album-detail',
        params: { id: item.id, title: item.title, artist: item.albumArtist ?? '', year: item.albumYear ?? '', artworkUrl: item.artworkUrl },
      });
      return;
    }
    if (item.kind === 'song') {
      openSongPage(router, { id: item.id, title: item.title, artist: item.albumArtist ?? '', artworkUrl: item.artworkUrl });
      return;
    }
    if (item.kind === 'artist') {
      router.push({ pathname: '/artist-detail', params: { name: item.title, artworkUrl: item.artworkUrl } });
      return;
    }
    if (item.kind === 'user') {
      if (item.userId) router.push({ pathname: '/user-profile', params: { userId: item.userId } });
      return;
    }
    if (item.kind === 'playlist') {
      if (item.isFeatured) {
        router.push({
          pathname: '/discover-featured-playlist',
          params: {
            id:              item.rawFeaturedId,
            name:            item.title,
            emoji:           item.featuredEmoji ?? '',
            description:     item.playlistDescription ?? '',
            artworkUrlsJson: JSON.stringify(item.artworkUrls ?? []),
          },
        } as any);
      } else if (isSongPlaylistLikeId(item.id)) {
        router.push({ pathname: '/song-playlist-detail', params: { id: item.id.slice(SONG_PLAYLIST_LIKE_PREFIX.length) } });
      } else {
        router.push({ pathname: '/playlist-detail', params: { id: item.id, userId: item.playlistOwnerId ?? '' } });
      }
      return;
    }
  }

  function handleLogAlbum(item: CatalogAlbum) {
    router.push({
      pathname: '/album-detail',
      params: { id: item.id, title: item.title, artist: item.artist, year: String(item.year), artworkUrl: item.artworkUrl },
    });
  }

  function handleLogDirect(item: CatalogAlbum) {
    const pending: PendingAlbum = {
      spotifyId: item.id,
      title: item.title,
      artist: item.artist,
      year: item.year,
      artworkUrl: item.artworkUrl,
    };
    setPendingAlbum(pending);
    router.push('/log-album');
  }

  function handleToggleBookmark(item: CatalogAlbum) {
    if (wantToListen.find((a) => a.id === item.id)) {
      removeFromWantToListen(item.id);
    } else {
      const wtl: WantToListenAlbum = {
        id: item.id,
        title: item.title,
        artist: item.artist,
        year: item.year,
        artworkUrl: item.artworkUrl,
      };
      addToWantToListen(wtl);
    }
  }

  const isEmpty = query.length === 0;

  return (
    <View {...closeKeyboardOnTap} style={[s.container, { backgroundColor: colors.background }]}>

      {/* Search bar */}
      <View style={[s.searchBar, {
        backgroundColor: colors.surface,
      }]}>
        <FontAwesome name="search" size={15} color={colors.subtext} style={s.searchIcon} />
        <TextInput
          style={[s.input, { color: colors.text }]}
          placeholder={
            activeTab === 'albums'    ? 'Search albums…'    :
            activeTab === 'songs'     ? 'Search songs…'     :
            activeTab === 'artists'   ? 'Search artists…'   :
            activeTab === 'playlists' ? 'Search playlists…' : 'Search users…'
          }
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={handleChangeText}
          returnKeyType="search"
          onSubmitEditing={handleSubmit}
          autoCorrect={false}
          autoCapitalize="none"
        />
        {query.length > 0 && (
          <Pressable onPress={handleClear} hitSlop={8}>
            <FontAwesome name="times-circle" size={15} color={colors.subtext} />
          </Pressable>
        )}
      </View>

      {/* Filter tabs */}
      <View style={{ paddingTop: 4, paddingBottom: 12 }}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
          {TABS.map(({ key, label }) => {
            const active = activeTab === key;
            return (
              <Pressable
                key={key}
                onPress={() => handleTabChange(key)}
                style={{
                  paddingHorizontal: 16,
                  height: 36,
                  justifyContent: 'center',
                  borderRadius: 18,
                  backgroundColor: active ? colors.tint : colors.surface,
                }}>
                <Text style={{ color: active ? colors.onTint : colors.text, fontSize: 14, fontWeight: '700' }} numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {/* Body */}
      {isEmpty ? (
        recentItems.length > 0 || picks.length > 0 || picksLoading ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={s.recentContainer}>
            {recentItems.length > 0 && (
              <>
                <View style={s.recentHeader}>
                  <Text style={[s.recentHeading, { color: colors.text }]}>Recent searches</Text>
                  <Pressable onPress={clearRecentItems} hitSlop={8}>
                    <Text style={[s.clearAll, { color: colors.themed || isDark ? colors.tint : '#805E00' }]}>Clear</Text>
                  </Pressable>
                </View>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.recentStrip}>
                  {recentItems.map((item) => (
                    <RecentTile
                      key={item.kind + item.id}
                      item={item}
                      isDark={isDark}
                      colors={colors}
                      onPress={() => handleRecentTap(item)}
                      onRemove={() => removeRecentItem(item.kind, item.id)}
                      isPro={item.kind === 'user' && recentProIds.has(item.id)}
                    />
                  ))}
                </ScrollView>
              </>
            )}
            {picksLoading && (
              <View style={[s.trendGrid, { paddingTop: 16 }]} accessibilityLabel="Loading albums">
                {Array.from({ length: 12 }, (_, i) => (
                  <View key={i} style={{ width: trendSize, height: trendSize, borderRadius: 10, backgroundColor: colors.surface }} />
                ))}
              </View>
            )}
            {picks.length > 0 && (
              <>
                <View style={s.picksHeader}>
                  <Text style={[s.recentHeading, { color: colors.text }]}>{picksKind === 'picks' ? 'Picked for you' : 'Hidden gems'}</Text>
                  <Text style={[s.picksSub, { color: colors.subtext }]}>
                    {picksKind === 'picks'
                      ? 'Loved by members with taste like yours'
                      : 'Loved by the few who’ve logged them. Rate more albums to get your own picks.'}
                  </Text>
                </View>
                <View style={s.trendGrid}>
                  {picks.map((album) => (
                    <Pressable
                      key={album.id}
                      onPress={() => {
                        // The covers fill the page, so with the keyboard up a tap here means "close it".
                        if (Keyboard.isVisible()) { Keyboard.dismiss(); return; }
                        handleLogAlbum(album);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`${album.title} by ${album.artist}`}
                      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                      {album.artworkUrl ? (
                        <ExpoImage source={{ uri: album.artworkUrl }} style={{ width: trendSize, height: trendSize, borderRadius: 10 }} contentFit="cover" cachePolicy="disk" transition={200} />
                      ) : (
                        <View style={{ width: trendSize, height: trendSize, borderRadius: 10, padding: 8, justifyContent: 'center', backgroundColor: colors.surface }}>
                          <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' }} numberOfLines={3}>{album.title}</Text>
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              </>
            )}
          </ScrollView>
        ) : (
          <View style={s.emptyState}>
            <FontAwesome name="search" size={36} color={colors.faint} />
            <Text style={[s.emptyTitle, { color: colors.text }]}>
              {activeTab === 'users' ? 'Find people'
               : activeTab === 'playlists' ? 'Search playlists'
               : `Search ${activeTab}`}
            </Text>
            <Text style={[s.emptySub, { color: colors.subtext }]}>
              {activeTab === 'albums'    ? 'Find albums to log or save for later.'
               : activeTab === 'songs'   ? 'Discover songs and explore music.'
               : activeTab === 'artists' ? 'Look up artists and their work.'
               : activeTab === 'playlists' ? 'Search playlists by name — yours, other members’, and Listend curated lists.'
               : 'Search for Listend members by name or username.'}
            </Text>
          </View>
        )
      ) : loading ? (
        <ActivityIndicator style={s.spinner} color={colors.tint} />
      ) : searched && activeTab === 'users' && userResults.length === 0 ? (
        <View style={s.emptyState}>
          <FontAwesome name="user-o" size={36} color={colors.faint} />
          <Text style={[s.emptyTitle, { color: colors.text }]}>No users found</Text>
          <Text style={[s.emptySub, { color: colors.subtext }]}>
            No one matched "{query}". Try a different name or username.
          </Text>
        </View>
      ) : searched && activeTab === 'users' ? (
        <FlatList
          data={userResults}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item }) => (
            <UserRow
              item={item}
              isDark={isDark}
              colors={colors}
              onPress={() => router.push({ pathname: '/user-profile', params: { userId: item.id } })}
              onSaveRecent={() => saveUserRecent(item)}
            />
          )}
        />
      ) : searched && activeTab === 'playlists' && playlistResults.length === 0 ? (
        <View style={s.emptyState}>
          <Text style={[s.emptyTitle, { color: colors.text }]}>No playlists found</Text>
          <Text style={[s.emptySub, { color: colors.subtext }]}>
            No playlists match "{query}".
          </Text>
        </View>
      ) : searched && activeTab !== 'playlists' && results.length === 0 ? (
        <View style={s.emptyState}>
          <Text style={[s.emptyTitle, { color: colors.text }]}>No results</Text>
          <Text style={[s.emptySub, { color: colors.subtext }]}>
            No {activeTab} found for "{query}".
          </Text>
        </View>
      ) : activeTab === 'playlists' ? (
        <FlatList
          data={playlistResults}
          keyExtractor={(item) => item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item }) => (
            <PlaylistRow
              item={item}
              isDark={isDark}
              colors={colors}
              onSaveRecent={() => savePlaylistRecent(item)}
              onPress={() => {
                if (item.isFeatured) {
                  router.push({
                    pathname: '/discover-featured-playlist',
                    params: {
                      id:              item.rawFeaturedId,
                      name:            item.name,
                      emoji:           item.featuredEmoji ?? '',
                      description:     item.description ?? '',
                      artworkUrlsJson: JSON.stringify(item.artworkUrls),
                    },
                  } as any);
                } else if (item.isSongPlaylist) {
                  router.push({ pathname: '/song-playlist-detail', params: { id: item.id.slice(SONG_PLAYLIST_LIKE_PREFIX.length) } });
                } else {
                  router.push({
                    pathname: '/playlist-detail',
                    params: { id: item.id, userId: item.ownerId },
                  });
                }
              }}
            />
          )}
        />
      ) : (
        <FlatList
          data={results}
          keyExtractor={(item) => item.kind + item.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: 40 }}
          renderItem={({ item }) => {
            if (item.kind === 'album') {
              return (
                <AlbumRow
                  item={item}
                  isDark={isDark}
                  colors={colors}
                  isBookmarked={!!wantToListen.find((a) => a.id === item.id)}
                  isLogged={!!loggedAlbums.find((a) => a.id === item.id)}
                  onView={() => handleLogAlbum(item)}
                  onLog={() => handleLogDirect(item)}
                  onBookmark={() => handleToggleBookmark(item)}
                  onSaveRecent={() => saveRecentItem(item)}
                />
              );
            }
            if (item.kind === 'song') {
              return (
                <SongRow
                  item={item}
                  isDark={isDark}
                  colors={colors}
                  myRating={getSongReview(item)?.rating}
                  onSaveRecent={() => saveRecentItem(item)}
                  onPress={() => openSongPage(router, { id: item.id, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl })}
                />
              );
            }
            return (
              <ArtistRow
                item={item}
                isDark={isDark}
                colors={colors}
                onPress={() => router.push({ pathname: '/artist-detail', params: { id: item.id, name: item.name, artworkUrl: item.artworkUrl } })}
                onSaveRecent={() => saveRecentItem(item)}
              />
            );
          }}
        />
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const sBase = StyleSheet.create({
  container: { flex: 1 },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 8,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 48,
    gap: 8,
  },
  searchIcon: { marginTop: 1 },
  input: { flex: 1, fontSize: 16, height: '100%' },
  songRating: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 8 },


  // ── Recent searches ─────────────────────────────────────────────────────────
  recentContainer: { paddingBottom: 40 },
  recentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
  },
  picksHeader: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 3 },
  picksSub: { fontSize: 13, lineHeight: 18 },
  recentHeading: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  clearAll: { fontSize: 14, fontWeight: '700' },
  recentStrip: { paddingHorizontal: 16, gap: 12, paddingBottom: 10 },
  recentTile: { width: RECENT_TILE, gap: 6 },
  recentName: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3 },
  recentTitle: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  trendGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 },

  recentInitial: { fontSize: 18, fontWeight: '700' },

  // ── Empty state ──────────────────────────────────────────────────────────────
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 10,
    marginBottom: 60,
  },
  emptyTitle: { fontSize: 17, fontWeight: '600', marginTop: 12 },
  emptySub: { fontSize: 14, textAlign: 'center', lineHeight: 20 },

  spinner: { marginTop: 48 },

  // ── Result rows ──────────────────────────────────────────────────────────────
  resultRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 12 },
  resultMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  artwork: { width: 52, height: 52, borderRadius: 8, flexShrink: 0 },
  artPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  artistInitial: { fontSize: 20, fontWeight: '700' },
  loggedLabel: { fontSize: 11, fontWeight: '600', color: '#D4A017' },
  resultText: { flex: 1, marginLeft: 12, gap: 3 },
  resultTitle: { fontSize: 15, fontWeight: '700' },
  resultSub: { fontSize: 13 },
  actionBtn: { paddingHorizontal: 8 },
  plusIcon: { fontSize: 24, fontWeight: '300' },

  playlistIcon: {
    width: 52,
    height: 52,
    borderRadius: 4,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── User rows ────────────────────────────────────────────────────────────────
  userAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    flexShrink: 0,
  },
  userAvatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  userAvatarInitial: {
    fontSize: 18,
    fontWeight: '700',
  },
});
