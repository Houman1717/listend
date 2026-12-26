import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  Modal,
  ScrollView,
  Platform,
  SafeAreaView,
  KeyboardAvoidingView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useMemo, useState, useEffect, useRef } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useReviewSheet } from '@/hooks/useReviewSheet';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchPlaylistCovers } from '@/lib/playlistArtwork';
import { PlaylistThumb } from '@/components/PlaylistLook';
import { handleText, handleOrName, nameOrHandle } from '@/lib/userHandle';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { type ColorsShape, VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { ActivityCard, ActivityLine, ActivityStack, ActivityThumb, DayHeading } from '@/components/ActivityRows';
import { CompactRating } from '@/components/CompactRating';
import { ReviewComment, CommentsSection, avatarColor } from '@/components/ReviewComments';
import { fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { MentionText } from '@/components/MentionText';
import { useLikedFeaturedPlaylists } from '@/context/LikedFeaturedPlaylistsContext';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { ReviewTrackRatings } from '@/components/ReviewTrackRatings';
import { SongReviewCard } from '@/components/SongReviewCard';
import { useSongReviews } from '@/context/SongReviewsContext';
import { fetchUserSongReviews, fetchUserSongReListens, firstListenView, type SongReview, type SongReListen } from '@/lib/songReviews';
import {
  SONG_PLAYLIST_LIKE_PREFIX, fetchSongPlaylistsByIds, fetchUserSongPlaylists, isSongPlaylistLikeId, songPlaylistCovers,
} from '@/lib/songPlaylists';

// ─── Static metadata ──────────────────────────────────────────────────────────

const TOP5_CATEGORY_LABEL: Record<string, string> = {
  albums:  'Top 5 Albums',
  songs:   'Top 5 Songs',
  artists: 'Top 5 Artists',
};

type ActivityType = 'reviewed' | 'rated' | 'listened' | 'wantToListen' | 'reListened';

// ─── Types ────────────────────────────────────────────────────────────────────

type ActivityItem = {
  key:        string;
  type:       ActivityType;
  id:         string;
  title:      string;
  artist:     string;
  year:       number;
  artworkUrl: string | undefined;
  coverColor: string | undefined;
  dateMs:     number | null;
  dateLabel:  string;
  rating:     number;
  review?:    string;
};

type FriendItem = {
  key:       string;
  friendId:  string;
  name:      string;
  username:  string | null;
  avatarUrl: string | null;
  isPro?:    boolean;
  dateMs:    number;
  dateLabel: string;
};

type LikedArtistItem = {
  key:        string;
  artistId:   string;
  name:       string;
  artworkUrl: string | null;
  dateMs:     number;
  dateLabel:  string;
};

type LikedPlaylistItem = {
  key:         string;
  targetId:    string;
  ownerId:     string | null;
  name:        string;
  artworkUrls: string[];
  dateMs:      number;
  dateLabel:   string;
};

type CreatedPlaylistItem = {
  key:         string;
  playlistId:  string;
  /** A song playlist (song_playlists) rather than an album playlist. */
  isSongPlaylist?: boolean;
  name:        string;
  artworkUrls: string[];
  dateMs:      number;
  dateLabel:   string;
};

type Top5ChangeItem = {
  key:          string;
  category:     string;
  itemId:       string;
  itemName:     string;
  itemArtist:   string | null;
  itemImageUrl: string | null;
  position:     number;
  dateMs:       number;
  dateLabel:    string;
};

type FlipItem = {
  key:         string;
  albumTitle:  string;
  albumArtist: string;
  albumYear:   number | null;
  artworkUrl:  string | null;
  dateMs:      number;
  dateLabel:   string;
};

type FeedItem =
  | { kind: 'activity';        data: ActivityItem }
  | { kind: 'friend';          data: FriendItem }
  | { kind: 'top5';            data: Top5ChangeItem }
  | { kind: 'likedArtist';     data: LikedArtistItem }
  | { kind: 'likedPlaylist';   data: LikedPlaylistItem }
  | { kind: 'createdPlaylist'; data: CreatedPlaylistItem }
  | { kind: 'flippedRecord';   data: FlipItem }
  | { kind: 'song';            data: SongItem };

// A song logged by the person whose activity this is. Your own feed shows
// every song you log; someone else's shows only songs they wrote a review of,
// so bare ratings don't flood it. Never shown on Home.
// Songs from one album logged on the same day collapse into one row, so rating
// a whole tracklist doesn't flood the feed.
type SongItem = {
  key:       string;
  songs:     SongReview[];   // newest first; one entry = a single song row
  /** Someone else's feed — every song here has a written review. */
  reviewedOnly?: boolean;
  /** Later listens (song_re_listens), not first logs. */
  reListen?: boolean;
  dateMs:    number;
  dateLabel: string;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const BAR_HEIGHTS = [3, 4, 5, 6, 7, 9, 11, 13, 15, 17];

function formatDateLabel(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

const MONTH_MAP: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

function parseDate(s: string): number | null {
  if (!s) return null;
  let ms = new Date(s).getTime();
  if (!isNaN(ms)) return ms;
  const m = s.match(/^(\w{3})\s+(\d{1,2}),\s+(\d{4})$/);
  if (m && MONTH_MAP[m[1]] !== undefined) {
    ms = new Date(parseInt(m[3], 10), MONTH_MAP[m[1]], parseInt(m[2], 10)).getTime();
    if (!isNaN(ms)) return ms;
  }
  return null;
}

async function fetchFriendsForUser(uid: string): Promise<FriendItem[]> {
  // People uid follows
  const { data: outRows } = await supabase
    .from('follows')
    .select('following_id, created_at')
    .eq('follower_id', uid);

  // People who follow uid
  const { data: inRows } = await supabase
    .from('follows')
    .select('follower_id, created_at')
    .eq('following_id', uid);

  if (!outRows || !inRows || outRows.length === 0 || inRows.length === 0) return [];

  const inSet = new Map<string, string>(inRows.map((r: any) => [r.follower_id, r.created_at]));
  const friends: FriendItem[] = [];

  const mutualIds: string[] = [];
  const friendsSinceMap = new Map<string, number>();
  for (const r of outRows as any[]) {
    if (inSet.has(r.following_id)) {
      mutualIds.push(r.following_id);
      // "friends since" = when the second follow was made
      const outMs = new Date(r.created_at).getTime();
      const inMs  = new Date(inSet.get(r.following_id)!).getTime();
      friendsSinceMap.set(r.following_id, Math.max(outMs, inMs));
    }
  }

  if (mutualIds.length === 0) return [];

  const { data: profiles } = await supabase
    .from('profiles')
    .select('id, display_name, username, avatar_url, is_pro')
    .in('id', mutualIds);

  for (const id of mutualIds) {
    const prof = (profiles ?? []).find((p: any) => p.id === id);
    const ms   = friendsSinceMap.get(id) ?? 0;
    friends.push({
      key:       `friend-${id}`,
      friendId:  id,
      name:      nameOrHandle(prof?.display_name, prof?.username, prof?.id, 'User'),
      username:  prof?.username   ?? null,
      avatarUrl: prof?.avatar_url ?? null,
      isPro:     !!(prof?.is_pro),
      dateMs:    ms,
      dateLabel: new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    });
  }

  return friends;
}

async function fetchLikedArtistsForUser(uid: string): Promise<LikedArtistItem[]> {
  const { data } = await supabase
    .from('liked_artists')
    .select('artist_id, name, artwork_url, created_at')
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .limit(30);

  return (data ?? []).map((r: any): LikedArtistItem => ({
    key:        `liked-artist-${r.artist_id}`,
    artistId:   r.artist_id,
    name:       r.name ?? '',
    artworkUrl: r.artwork_url ?? null,
    dateMs:     new Date(r.created_at).getTime(),
    dateLabel:  formatDateLabel(r.created_at),
  }));
}

async function fetchLikedPlaylistsForUser(uid: string): Promise<LikedPlaylistItem[]> {
  // Only user-created playlists; featured playlists are handled via context for own
  // user or separately for other users below
  const { data: allLikedRows } = await supabase
    .from('likes')
    .select('target_id, created_at')
    .eq('user_id', uid)
    .eq('target_type', 'playlist')
    .not('target_id', 'ilike', 'featured:%')
    .order('created_at', { ascending: false })
    .limit(30);

  if (!allLikedRows || allLikedRows.length === 0) return [];

  // Song playlist likes carry a 'song:' prefix and live in song_playlists.
  const songLikes = (allLikedRows as any[]).filter(r => isSongPlaylistLikeId(r.target_id));
  const likedRows = (allLikedRows as any[]).filter(r => !isSongPlaylistLikeId(r.target_id));
  const songItems: LikedPlaylistItem[] = [];
  if (songLikes.length > 0) {
    const pls = await fetchSongPlaylistsByIds(songLikes.map(r => (r.target_id as string).slice(SONG_PLAYLIST_LIKE_PREFIX.length)));
    const byId = new Map((pls ?? []).map(p => [p.id, p]));
    for (const r of songLikes) {
      const pl = byId.get((r.target_id as string).slice(SONG_PLAYLIST_LIKE_PREFIX.length));
      if (!pl) continue;
      songItems.push({
        key: `liked-pl-${r.target_id}`, targetId: r.target_id, ownerId: pl.userId, name: pl.name,
        artworkUrls: songPlaylistCovers(pl), dateMs: new Date(r.created_at).getTime(), dateLabel: formatDateLabel(r.created_at),
      });
    }
  }
  if (likedRows.length === 0) return songItems;

  const userIds = (likedRows as any[]).map((r: any) => r.target_id as string);
  const nameMap    = new Map<string, string>();
  const ownerMap   = new Map<string, string>();
  const artworkMap = new Map<string, string[]>();

  const { data: pls } = await supabase.from('playlists').select('id, name, user_id').in('id', userIds);
  for (const p of (pls ?? []) as any[]) { nameMap.set(p.id, p.name); ownerMap.set(p.id, p.user_id); }
  const plArtwork = await fetchPlaylistCovers(userIds);
  plArtwork.forEach((urls, id) => artworkMap.set(id, urls));

  return [...songItems, ...(likedRows as any[]).map((r: any): LikedPlaylistItem => ({
    key:         `liked-pl-${r.target_id}`,
    targetId:    r.target_id,
    ownerId:     ownerMap.get(r.target_id) ?? null,
    name:        nameMap.get(r.target_id) ?? 'Playlist',
    artworkUrls: artworkMap.get(r.target_id) ?? [],
    dateMs:      new Date(r.created_at).getTime(),
    dateLabel:   formatDateLabel(r.created_at),
  }))];
}

async function fetchLikedFeaturedPlaylistsForUser(uid: string): Promise<LikedPlaylistItem[]> {
  const { data: rows } = await supabase
    .from('likes')
    .select('target_id, created_at')
    .eq('user_id', uid)
    .eq('target_type', 'playlist')
    .ilike('target_id', 'featured:%')
    .order('created_at', { ascending: false });

  if (!rows || rows.length === 0) return [];

  const featuredIds = (rows as any[]).map((r: any) => (r.target_id as string).replace('featured:', ''));
  const dateByRawId = new Map((rows as any[]).map((r: any) => [r.target_id as string, r.created_at as string]));

  try {
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
    const resp = await fetch(`${API_URL}/api/featured-playlists`);
    const all: any[] = await resp.json();
    return all
      .filter(pl => featuredIds.includes(pl.id))
      .map(pl => {
        const rawId    = `featured:${pl.id}`;
        const dateStr  = dateByRawId.get(rawId) ?? new Date().toISOString();
        return {
          key:         `liked-pl-${rawId}`,
          targetId:    rawId,
          ownerId:     null,
          name:        pl.name ?? 'Listend Playlist',
          artworkUrls: (pl.artworkUrls ?? []).slice(0, 4) as string[],
          dateMs:      new Date(dateStr).getTime(),
          dateLabel:   formatDateLabel(dateStr),
        };
      });
  } catch {
    return [];
  }
}

async function fetchCreatedPlaylistsForUser(uid: string): Promise<CreatedPlaylistItem[]> {
  const [{ data }, songPls] = await Promise.all([
    supabase
      .from('playlists')
      .select('id, name, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(30),
    fetchUserSongPlaylists(uid),
  ]);

  const songItems: CreatedPlaylistItem[] = (songPls ?? []).slice(0, 30).map(pl => ({
    key:            `created-spl-${pl.id}`,
    playlistId:     pl.id,
    isSongPlaylist: true,
    name:           pl.name,
    artworkUrls:    songPlaylistCovers(pl),
    dateMs:         new Date(pl.createdAt).getTime(),
    dateLabel:      formatDateLabel(pl.createdAt),
  }));

  if (!data || data.length === 0) return songItems;

  const ids = data.map((r: any) => r.id as string);
  const artworkMap = await fetchPlaylistCovers(ids);

  return [...songItems, ...data.map((r: any): CreatedPlaylistItem => ({
    key:         `created-pl-${r.id}`,
    playlistId:  r.id,
    name:        r.name ?? 'Playlist',
    artworkUrls: artworkMap.get(r.id) ?? [],
    dateMs:      new Date(r.created_at).getTime(),
    dateLabel:   formatDateLabel(r.created_at),
  }))];
}

async function fetchActivityForUser(uid: string): Promise<ActivityItem[]> {
  const items: ActivityItem[] = [];

  const { data: logged } = await supabase
    .from('user_albums')
    .select('spotify_id, title, artist, year, artwork_url, rating, review, listened_at')
    .eq('user_id', uid)
    .order('listened_at', { ascending: false });

  if (logged) {
    for (const a of logged) {
      const type: ActivityType = a.review ? 'reviewed' : a.rating > 0 ? 'rated' : 'listened';
      items.push({
        key:        `logged-${a.spotify_id}`,
        type,
        id:         a.spotify_id,
        title:      a.title      ?? '',
        artist:     a.artist     ?? '',
        year:       a.year       ?? 0,
        artworkUrl: a.artwork_url ?? undefined,
        coverColor: undefined,
        dateMs:     a.listened_at ? new Date(a.listened_at).getTime() : null,
        dateLabel:  a.listened_at ? formatDateLabel(a.listened_at) : '',
        rating:     a.rating     ?? 0,
        review:     a.review     ?? undefined,
      });
    }
  }

  const { data: want } = await supabase
    .from('want_to_listen')
    .select('spotify_id, title, artist, year, artwork_url, created_at')
    .eq('user_id', uid)
    .order('created_at', { ascending: false });

  if (want) {
    for (const w of want) {
      items.push({
        key:        `want-${w.spotify_id}`,
        type:       'wantToListen',
        id:         w.spotify_id,
        title:      w.title      ?? '',
        artist:     w.artist     ?? '',
        year:       w.year       ?? 0,
        artworkUrl: w.artwork_url ?? undefined,
        coverColor: undefined,
        dateMs:     w.created_at ? new Date(w.created_at).getTime() : null,
        dateLabel:  w.created_at ? formatDateLabel(w.created_at) : '',
        rating:     0,
      });
    }
  }

  const { data: reListens } = await supabase
    .from('re_listens')
    .select('spotify_id, title, artist, artwork_url, rating, review, listened_at')
    .eq('user_id', uid)
    .order('listened_at', { ascending: false });

  if (reListens) {
    for (const r of reListens) {
      items.push({
        key:        `relisten-${r.spotify_id}-${r.listened_at}`,
        type:       'reListened',
        id:         r.spotify_id,
        title:      r.title       ?? '',
        artist:     r.artist      ?? '',
        year:       0,
        artworkUrl: r.artwork_url ?? undefined,
        coverColor: undefined,
        dateMs:     r.listened_at ? new Date(r.listened_at).getTime() : null,
        dateLabel:  r.listened_at ? formatDateLabel(r.listened_at) : '',
        rating:     r.rating      ?? 0,
        review:     r.review      ?? undefined,
      });
    }
  }

  return items;
}

async function fetchTop5ChangesForUser(uid: string): Promise<Top5ChangeItem[]> {
  const { data, error } = await supabase
    .from('top5_changes')
    .select('id, category, item_id, item_name, item_image_url, position, changed_at')
    .eq('user_id', uid)
    .order('changed_at', { ascending: false })
    .limit(30);

  if (error || !data) return [];

  return data.map((r: any): Top5ChangeItem => ({
    key:          `top5-${r.id}`,
    category:     r.category,
    itemId:       r.item_id,
    itemName:     r.item_name,
    itemArtist:   null,
    itemImageUrl: r.item_image_url ?? null,
    position:     r.position,
    dateMs:       new Date(r.changed_at).getTime(),
    dateLabel:    formatDateLabel(r.changed_at),
  }));
}

async function fetchFlipsForUser(uid: string): Promise<FlipItem[]> {
  const { data } = await supabase
    .from('flip_records')
    .select('id, album_title, album_artist, album_year, artwork_url, flipped_at')
    .eq('user_id', uid)
    .order('flipped_at', { ascending: false })
    .limit(50);
  if (!data) return [];
  return data.map((r: any, i: number): FlipItem => ({
    key:         `flip-${r.id}-${i}`,
    albumTitle:  r.album_title  ?? '',
    albumArtist: r.album_artist ?? '',
    albumYear:   r.album_year   ?? null,
    artworkUrl:  r.artwork_url  ?? null,
    dateMs:      new Date(r.flipped_at).getTime(),
    dateLabel:   formatDateLabel(r.flipped_at),
  }));
}

// ─── Review card modal ────────────────────────────────────────────────────────

function ReviewCardModal({
  item,
  colors: theme,
  isDark,
  reviewerUsername,
  reviewerHandle,
  avatarUrl,
  reviewerIsPro,
  likeState,
  onLike,
  onClose,
  onAlbumPress,
  onUsernamePress,
  reviewerId,
}: {
  item: ActivityItem;
  colors: ColorsShape;
  isDark: boolean;
  reviewerUsername: string;
  reviewerHandle?: string;
  avatarUrl?: string | null;
  reviewerIsPro?: boolean;
  likeState: { liked: boolean; count: number };
  onLike?: () => void;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  /** Whose activity this is — for their track ratings on the album. */
  reviewerId?: string | null;
}) {
  const router = useRouter();
  const { page, colors, card: c, accent } = useReviewSheet(item.artworkUrl, theme, isDark);
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [localComments, setLocalComments] = useState<ReviewComment[]>([]);

  const { user } = useAuth();
  // Only first-listen reviews open here, so it's never the re-listen shape (lib/reviewTargets).
  const reviewId = reviewerId ? `${reviewerId}_${item.id}` : null;

  useEffect(() => {
    if (!reviewId) return;
    let cancelled = false;
    // Kept after the saved ones: a comment sent while these were loading.
    fetchReviewComments(reviewId).then(saved => {
      if (!cancelled) setLocalComments(prev => [...saved, ...prev.filter(c => !saved.some(x => x.id === c.id))]);
    });
    return () => { cancelled = true; };
  }, [reviewId]);

  function handleAddComment(body: string, parentId?: string | null, commenterUsername?: string, replyToUsername?: string, avatarUrl?: string | null, commenterHandle?: string) {
    if (!user?.id || !reviewId) return;
    const tempId = `rev_${Date.now()}`;
    setLocalComments(prev => [...prev, {
      id: tempId,
      reviewId,
      userId: user.id,
      username: commenterUsername ?? '',
      handle:   commenterHandle ?? (commenterUsername ? `@${commenterUsername}` : 'You'),
      avatarUrl: avatarUrl ?? null,
      body,
      parentCommentId: parentId ?? undefined,
      replyToUsername: replyToUsername ?? null,
      createdAt: 'just now',
    }]);
    insertReviewComment(reviewId, user.id, body, parentId ?? null).then(realId => {
      if (realId) setLocalComments(prev => prev.map(c => c.id === tempId ? { ...c, id: realId } : c));
    });
  }

  // RN's SafeAreaView is a no-op on Android, so add the nav bar on top.
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const keyboardPad = keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <CoverStatusBar cover={page} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardPad }}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={rm.header}>
            <Pressable onPress={onClose} hitSlop={12}>
              <FontAwesome name="chevron-down" size={16} color={colors.subtext} />
            </Pressable>
            <Text style={[rm.headerTitle, { color: colors.text }]}>Review</Text>
            <View style={{ width: 24 }} />
          </View>

          <ScrollView
            contentContainerStyle={{ paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            <View style={[rm.block, { backgroundColor: c.bg }]}>
            {/* Album row */}
            <Pressable
              onPress={onAlbumPress}
              style={({ pressed }) => [rm.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
              {item.artworkUrl ? (
                <ExpoImage source={{ uri: item.artworkUrl }} style={rm.art} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[rm.art, { backgroundColor: item.coverColor ?? colors.border, justifyContent: 'center', alignItems: 'center' }]}>
                  <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 28, fontWeight: '700' }}>{item.title.charAt(0)}</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[rm.albumTitle, { color: c.text }]} numberOfLines={2}>{item.title}</Text>
                <Text style={[rm.albumArtist, { color: c.subtext }]} numberOfLines={1}>
                  {item.artist}{item.year ? ` · ${item.year}` : ''}
                </Text>
                {item.rating > 0 && (
                  <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, marginTop: 2 }}>
                    <FontAwesome name="volume-up" size={11} color={c.text} />
                    <VolumeBars rating={item.rating} activeColor={c.text} inactiveColor={c.off} heights={BAR_HEIGHTS} barWidth={2.5} gap={2} />
                    <Text style={{ color: c.text, fontSize: 11, fontWeight: '700', lineHeight: 16 }}>{item.rating}</Text>
                  </View>
                )}
              </View>
            </Pressable>

            {/* Author row */}
            <Pressable
              style={rm.authorRow}
              onPress={() => onUsernamePress?.(reviewerUsername)}
              disabled={!onUsernamePress}>
              <ProRing who={reviewerId ?? reviewerUsername} size={30} on={c.bg}>
                {avatarUrl ? (
                  <ExpoImage source={{ uri: avatarUrl }} style={rm.avatar} contentFit="cover" cachePolicy="disk" />
                ) : (
                  <View style={[rm.avatar, { backgroundColor: reviewerUsername === 'you' ? c.text : avatarColor(reviewerUsername) }]}>
                    <Text style={rm.avatarLetter}>{(reviewerHandle ?? reviewerUsername).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
                  </View>
                )}
              </ProRing>
              <View style={{ gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[rm.username, { color: c.text }]}>{reviewerHandle ?? `@${reviewerUsername}`}</Text>
                  {reviewerIsPro && <ProBadge size="xs" color={c.text} />}
                </View>
                {item.dateLabel ? (
                  <Text style={[rm.listenedDate, { color: c.subtext }]}>Listend {item.dateLabel}</Text>
                ) : null}
              </View>
            </Pressable>

            {/* Review text */}
            {item.review ? (
              <Text style={[rm.reviewText, { color: c.text }]}>
                <MentionText text={item.review} onPress={(username) => { onClose(); navigateToProfile(username, router); }} color={c.text} />
              </Text>
            ) : (
              <Text style={[rm.reviewText, { color: c.subtext }]}>
                No written review.
              </Text>
            )}
            </View>

            <ReviewTrackRatings
              userId={reviewerId}
              album={{ id: item.id, title: item.title, artist: item.artist }}
              card={c}
              style={{ marginHorizontal: 16, marginBottom: 8 }}
              isDark={isDark}
              colors={colors}
              onUsernamePress={(username) => { onClose(); navigateToProfile(username, router); }}
            />

            {/* Like + comments row */}
            <View style={rm.likeCommentRow}>
              {onLike ? (
                <Pressable onPress={onLike} hitSlop={8} style={rm.likeBtn}>
                  <FontAwesome
                    name={likeState.liked ? 'heart' : 'heart-o'}
                    size={15}
                    color={likeState.liked ? colors.tint : colors.subtext}
                  />
                  <Text style={[rm.likeCount, { color: likeState.liked ? colors.tint : colors.subtext }]}>
                    {likeState.count}
                  </Text>
                </Pressable>
              ) : (
                <View style={rm.likeBtn}>
                  <FontAwesome name="heart" size={15} color={likeState.count > 0 ? colors.tint : colors.subtext} />
                  <Text style={[rm.likeCount, { color: likeState.count > 0 ? colors.tint : colors.subtext }]}>
                    {likeState.count}
                  </Text>
                </View>
              )}
              <Pressable
                onPress={() => setCommentsExpanded(p => !p)}
                hitSlop={8}
                style={[rm.commentsToggle, { backgroundColor: colors.surface, flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={colors.text}
                />
                <Text style={[rm.commentsToggleText, { color: colors.text }]}>
                  {localComments.length === 0
                    ? 'No comments yet'
                    : `${localComments.length} comment${localComments.length !== 1 ? 's' : ''}`}
                </Text>
                <FontAwesome
                  name={commentsExpanded ? 'chevron-up' : 'chevron-down'}
                  size={10}
                  color={colors.subtext}
                  style={{ marginLeft: 'auto' }}
                />
              </Pressable>
            </View>

            {commentsExpanded && (
              <CommentsSection
                comments={localComments}
                isDark={isDark}
                colors={colors}
                accent={accent}
                onAddComment={handleAddComment}
                onUsernamePress={(username) => { onClose(); navigateToProfile(username, router); }}
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Days ─────────────────────────────────────────────────────────────────────

const ALBUM_LABEL: Record<ActivityType, string> = {
  reviewed: 'Reviewed', rated: 'Rated', listened: 'Listend', wantToListen: 'Want to listen', reListened: 'Re-listend',
};

/** "Today", "Yesterday", "Wednesday", then the date. */
function dayHeadings(): (dateLabel: string) => string {
  const now = new Date();
  const recent = new Map<string, string>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    recent.set(formatDateLabel(d.toISOString()), i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long' }));
  }
  const thisYear = `, ${now.getFullYear()}`;
  return label => !label ? 'Earlier' : recent.get(label) ?? (label.endsWith(thisYear) ? label.slice(0, -thisYear.length) : label);
}

// This many of the same thing in one day fold into a single line.
const FOLD_AT = 3;

type Stack = { title: string; names: string[]; urls: string[]; round?: boolean };
type ListRow =
  | { row: 'day';   key: string; label: string }
  | { row: 'stack'; key: string; stack: Stack }
  | { row: 'item';  key: string; item: FeedItem };

/** What an item folds in with, or null for things worth a line each. */
function foldKind(item: FeedItem): string | null {
  if (item.kind === 'flippedRecord' || item.kind === 'friend' || item.kind === 'likedArtist') return item.kind;
  if (item.kind === 'activity' && (item.data.type === 'listened' || item.data.type === 'wantToListen')) return item.data.type;
  return null;
}

function stackOf(kind: string, items: FeedItem[]): Stack {
  const n = items.length;
  const pick = (d: any) => ({
    name: (d.albumTitle ?? d.title ?? d.name) as string,
    url:  (d.artworkUrl ?? d.avatarUrl ?? null) as string | null,
  });
  const all = items.map(x => pick(x.data));
  const title = kind === 'flippedRecord' ? `Flipped ${n} records`
    : kind === 'friend' ? `${n} new friends`
    : kind === 'likedArtist' ? `Liked ${n} artists`
    : kind === 'wantToListen' ? `Added ${n} albums to Want to Listen`
    : `Listend to ${n} albums`;
  return {
    title,
    names: all.map(x => x.name),
    urls:  all.map(x => x.url).filter((u): u is string => !!u),
    round: kind === 'friend' || kind === 'likedArtist',
  };
}

/** The feed as rows: a heading per day, with repeats folded together unless opened. */
function toRows(feed: FeedItem[], opened: Set<string>): ListRow[] {
  const heading = dayHeadings();
  const days = new Map<string, FeedItem[]>();
  for (const item of feed) {
    const g = days.get(item.data.dateLabel);
    if (g) g.push(item); else days.set(item.data.dateLabel, [item]);
  }
  const rows: ListRow[] = [];
  for (const [label, items] of days) {
    rows.push({ row: 'day', key: `day-${label}`, label: heading(label) });
    const kinds = new Map<string, FeedItem[]>();
    for (const item of items) {
      const k = foldKind(item);
      if (k) kinds.set(k, [...(kinds.get(k) ?? []), item]);
    }
    const done = new Set<string>();
    for (const item of items) {
      const k = foldKind(item);
      const same = k ? kinds.get(k)! : [];
      if (!k || same.length < FOLD_AT) { rows.push({ row: 'item', key: item.data.key, item }); continue; }
      if (done.has(k)) continue;
      done.add(k);
      const key = `stack-${label}-${k}`;
      rows.push({ row: 'stack', key, stack: stackOf(k, same) });
      if (opened.has(key)) for (const x of same) rows.push({ row: 'item', key: x.data.key, item: x });
    }
  }
  return rows;
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function RecentActivityScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const { userId: paramUserId, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; proTheme?: string }>();
  const _themeKey = !paramUserId ? ownProTheme : (paramProTheme ?? 'default');
  const colors = ((!paramUserId ? isPro : !!paramProTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];

  const router = useRouter();
  const { user } = useAuth();
  const { loggedAlbums, wantToListen } = useAlbums();
  const { likedPlaylists: featuredLikedPlaylists } = useLikedFeaturedPlaylists();

  const viewingOther = paramUserId || null;

  const [ownFriendItems,       setOwnFriendItems]       = useState<FriendItem[]>([]);
  const [ownTop5Items,         setOwnTop5Items]         = useState<Top5ChangeItem[]>([]);
  const [ownLikedArtists,      setOwnLikedArtists]      = useState<LikedArtistItem[]>([]);
  const [ownLikedPlaylists,    setOwnLikedPlaylists]    = useState<LikedPlaylistItem[]>([]);
  const [ownCreatedPlaylists,  setOwnCreatedPlaylists]  = useState<CreatedPlaylistItem[]>([]);
  const [ownFlips,             setOwnFlips]             = useState<FlipItem[]>([]);
  const [ownReListens,         setOwnReListens]         = useState<ActivityItem[]>([]);
  const [otherActivity,        setOtherActivity]        = useState<ActivityItem[]>([]);
  const [otherFriends,         setOtherFriends]         = useState<FriendItem[]>([]);
  const [otherTop5Items,       setOtherTop5Items]       = useState<Top5ChangeItem[]>([]);
  const [otherLikedArtists,    setOtherLikedArtists]    = useState<LikedArtistItem[]>([]);
  const [otherLikedPlaylists,  setOtherLikedPlaylists]  = useState<LikedPlaylistItem[]>([]);
  const [otherCreatedPlaylists,setOtherCreatedPlaylists]= useState<CreatedPlaylistItem[]>([]);
  const [otherFlips,           setOtherFlips]           = useState<FlipItem[]>([]);
  const [loadingOther,         setLoadingOther]         = useState(false);
  const [selectedReview,       setSelectedReview]       = useState<ActivityItem | null>(null);
  const [reviewLikeState,      setReviewLikeState]      = useState<{ liked: boolean; count: number }>({ liked: false, count: 0 });
  const pendingLikeToggle = useRef(false);
  const [reviewUsername,       setReviewUsername]       = useState('');
  const [reviewHandle,         setReviewHandle]         = useState('');
  const [reviewAvatarUrl,      setReviewAvatarUrl]      = useState<string | null>(null);
  const [reviewIsPro,          setReviewIsPro]          = useState(false);
  const [openStacks,           setOpenStacks]           = useState<Set<string>>(new Set());
  const isDark = colors.isDark;

  useEffect(() => {
    if (!user || viewingOther) return;
    fetchFriendsForUser(user.id).then(setOwnFriendItems);
    fetchTop5ChangesForUser(user.id).then(setOwnTop5Items);
    fetchLikedArtistsForUser(user.id).then(setOwnLikedArtists);
    fetchLikedPlaylistsForUser(user.id).then(setOwnLikedPlaylists);
    fetchCreatedPlaylistsForUser(user.id).then(setOwnCreatedPlaylists);
    fetchFlipsForUser(user.id).then(setOwnFlips);
    // Fetch own re-listens
    supabase
      .from('re_listens')
      .select('spotify_id, title, artist, artwork_url, rating, review, listened_at')
      .eq('user_id', user.id)
      .order('listened_at', { ascending: false })
      .then(({ data }) => {
        if (!data) return;
        const items: ActivityItem[] = data.map((r: any) => ({
          key:        `relisten-${r.spotify_id}-${r.listened_at}`,
          type:       'reListened' as ActivityType,
          id:         r.spotify_id,
          title:      r.title       ?? '',
          artist:     r.artist      ?? '',
          year:       0,
          artworkUrl: r.artwork_url ?? undefined,
          coverColor: undefined,
          dateMs:     r.listened_at ? new Date(r.listened_at).getTime() : null,
          dateLabel:  r.listened_at ? formatDateLabel(r.listened_at) : '',
          rating:     r.rating      ?? 0,
          review:     r.review      ?? undefined,
        }));
        setOwnReListens(items);
      });
  }, [user?.id, viewingOther]);

  useEffect(() => {
    if (!viewingOther) return;
    setLoadingOther(true);
    Promise.all([
      fetchActivityForUser(viewingOther),
      fetchFriendsForUser(viewingOther),
      fetchTop5ChangesForUser(viewingOther),
      fetchLikedArtistsForUser(viewingOther),
      fetchLikedPlaylistsForUser(viewingOther),
      fetchLikedFeaturedPlaylistsForUser(viewingOther),
      fetchCreatedPlaylistsForUser(viewingOther),
      fetchFlipsForUser(viewingOther),
    ]).then(([activity, friends, top5, likedArtists, likedPlaylists, likedFeatured, createdPlaylists, flips]) => {
      setOtherActivity(activity as ActivityItem[]);
      setOtherFriends(friends as FriendItem[]);
      setOtherTop5Items(top5 as Top5ChangeItem[]);
      setOtherLikedArtists(likedArtists as LikedArtistItem[]);
      setOtherLikedPlaylists([...(likedPlaylists as LikedPlaylistItem[]), ...(likedFeatured as LikedPlaylistItem[])]);
      setOtherCreatedPlaylists(createdPlaylists as CreatedPlaylistItem[]);
      setOtherFlips(flips as FlipItem[]);
      setLoadingOther(false);
    });
  }, [viewingOther]);

  // Fetch like state + username whenever a review is opened
  useEffect(() => {
    if (!selectedReview) return;
    const ownerId = viewingOther ?? user?.id ?? '';
    const targetId = `${ownerId}_${selectedReview.id}`;

    // Fetch like counts and own like state
    supabase
      .from('likes')
      .select('user_id')
      .eq('target_type', 'review')
      .eq('target_id', targetId)
      .then(({ data }) => {
        const rows = data ?? [];
        setReviewLikeState({
          count: rows.length,
          liked: rows.some((r: any) => r.user_id === user?.id),
        });
      });

    // Fetch reviewer username + avatar + pro status
    supabase
      .from('profiles')
      .select('username, display_name, avatar_url, is_pro')
      .eq('id', ownerId)
      .single()
      .then(({ data }) => {
        setReviewUsername(data?.username ?? 'you');
        setReviewHandle(handleOrName(data?.username, (data as any)?.display_name, ownerId, 'You'));
        setReviewAvatarUrl(data?.avatar_url ?? null);
        setReviewIsPro(!!data?.is_pro);
      });
  }, [selectedReview?.id, selectedReview?.type]);

  const ownActivityItems = useMemo((): ActivityItem[] => {
    if (viewingOther) return [];
    const items: ActivityItem[] = [];

    for (const a of loggedAlbums) {
      const type: ActivityType = a.review ? 'reviewed' : a.rating > 0 ? 'rated' : 'listened';
      items.push({
        key:        `logged-${a.id}`,
        type,
        id:         a.id,
        title:      a.title,
        artist:     a.artist,
        year:       a.year,
        artworkUrl: a.artworkUrl,
        coverColor: a.coverColor,
        dateMs:     parseDate(a.dateLogged),
        dateLabel:  formatDateLabel(a.dateLogged),
        rating:     a.rating,
        review:     a.review,
      });
    }

    for (const w of wantToListen) {
      const dateMs = w.dateAdded ? new Date(w.dateAdded).getTime() : null;
      items.push({
        key:        `want-${w.id}`,
        type:       'wantToListen',
        id:         w.id,
        title:      w.title,
        artist:     w.artist,
        year:       w.year,
        artworkUrl: w.artworkUrl,
        coverColor: undefined,
        dateMs,
        dateLabel:  w.dateAdded
          ? new Date(w.dateAdded).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
          : '',
        rating:     0,
      });
    }

    return items;
  }, [loggedAlbums, wantToListen, viewingOther]);

  // Fetch like dates for featured playlists (context has playlist data but not timestamps)
  const [featuredLikeDates, setFeaturedLikeDates] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    if (viewingOther || !user || featuredLikedPlaylists.length === 0) return;
    supabase
      .from('likes')
      .select('target_id, created_at')
      .eq('user_id', user.id)
      .eq('target_type', 'playlist')
      .ilike('target_id', 'featured:%')
      .then(({ data }) => {
        if (!data) return;
        setFeaturedLikeDates(new Map((data as any[]).map(r => [r.target_id as string, r.created_at as string])));
      });
  }, [featuredLikedPlaylists.length, user?.id, viewingOther]);

  // For own user, merge featured liked playlists from context (always up-to-date)
  const ownFeaturedLikedPlaylists = useMemo((): LikedPlaylistItem[] => {
    if (viewingOther) return [];
    return featuredLikedPlaylists.map(pl => {
      const rawId  = `featured:${pl.id}`;
      const dateStr = featuredLikeDates.get(rawId) ?? new Date().toISOString();
      return {
        key:         `liked-pl-${rawId}`,
        targetId:    rawId,
        ownerId:     null,
        name:        pl.name,
        artworkUrls: pl.artworkUrls.slice(0, 4),
        dateMs:      new Date(dateStr).getTime(),
        dateLabel:   formatDateLabel(dateStr),
      };
    });
  }, [featuredLikedPlaylists, featuredLikeDates, viewingOther]);

  const { songReviews, songReListens } = useSongReviews();
  const [cardSong, setCardSong] = useState<SongReview | null>(null);

  // Someone else's reviewed songs (bare ratings stay private to their profile's Songs list).
  // Each feed row is one listen, so first logs show the first-listen take.
  const [otherSongs, setOtherSongs] = useState<SongReview[]>([]);
  const [otherSongReListens, setOtherSongReListens] = useState<SongReview[]>([]);
  useEffect(() => {
    if (!viewingOther) return;
    let cancelled = false;
    fetchUserSongReviews(viewingOther).then(list => {
      if (!cancelled && list) setOtherSongs(list.map(firstListenView).filter(x => !!x.review));
    });
    fetchUserSongReListens(viewingOther).then(list => {
      if (!cancelled && list) setOtherSongReListens(list.filter(x => !!x.review).map(reListenAsSong));
    });
    return () => { cancelled = true; };
  }, [viewingOther]);

  function reListenAsSong(r: SongReListen): SongReview {
    return {
      songId: r.songId, title: r.title, artist: r.artist, albumId: r.albumId, albumTitle: r.albumTitle,
      artworkUrl: r.artworkUrl, rating: r.rating, review: r.review, isFavorite: false, listenedAt: r.listenedAt,
    };
  }

  function groupSongs(list: SongReview[], reviewedOnly: boolean, reListen = false): SongItem[] {
    const groups = new Map<string, SongReview[]>();
    for (const song of list) {
      const day = song.listenedAt.slice(0, 10);
      const k = song.albumId ? `${song.albumId}|${day}` : reListen ? `single|${song.songId}|${song.listenedAt}` : `single|${song.songId}`;
      const g = groups.get(k);
      if (g) g.push(song); else groups.set(k, [song]);
    }
    return [...groups.entries()].map(([k, songs]) => ({
      key:       `${reListen ? 'song-rl' : 'song'}-${k}`,
      songs,
      reviewedOnly,
      reListen,
      dateMs:    new Date(songs[0].listenedAt).getTime(),
      dateLabel: formatDateLabel(songs[0].listenedAt),
    }));
  }
  const ownSongItems   = useMemo(() => [
    ...groupSongs(songReviews.map(firstListenView), false),
    ...groupSongs(songReListens.map(reListenAsSong), false, true),
  ], [songReviews, songReListens]);
  const otherSongItems = useMemo(() => [
    ...groupSongs(otherSongs, true),
    ...groupSongs(otherSongReListens, true, true),
  ], [otherSongs, otherSongReListens]);

  const feed = useMemo((): FeedItem[] => {
    const activityItems      = viewingOther ? otherActivity         : [...ownActivityItems, ...ownReListens];
    const friendItems        = viewingOther ? otherFriends          : ownFriendItems;
    const top5Items          = viewingOther ? otherTop5Items        : ownTop5Items;
    const likedArtistItems   = viewingOther ? otherLikedArtists     : ownLikedArtists;
    const likedPlaylistItems = viewingOther
      ? otherLikedPlaylists
      : [...ownLikedPlaylists, ...ownFeaturedLikedPlaylists];
    const createdPlaylistItems = viewingOther ? otherCreatedPlaylists : ownCreatedPlaylists;

    const flipItems = viewingOther ? otherFlips : ownFlips;
    const songItems = viewingOther ? otherSongItems : ownSongItems;

    const combined: FeedItem[] = [
      ...activityItems.map(d       => ({ kind: 'activity'        as const, data: d })),
      ...friendItems.map(d         => ({ kind: 'friend'          as const, data: d })),
      ...top5Items.map(d           => ({ kind: 'top5'            as const, data: d })),
      ...likedArtistItems.map(d   => ({ kind: 'likedArtist'     as const, data: d })),
      ...likedPlaylistItems.map(d  => ({ kind: 'likedPlaylist'   as const, data: d })),
      ...createdPlaylistItems.map(d=> ({ kind: 'createdPlaylist' as const, data: d })),
      ...flipItems.map(d           => ({ kind: 'flippedRecord'   as const, data: d })),
      ...songItems.map(d           => ({ kind: 'song'            as const, data: d })),
    ];

    combined.sort((a, b) => {
      const msA = a.data.dateMs;
      const msB = b.data.dateMs;
      if (msA === null && msB === null) return 0;
      if (msA === null) return 1;
      if (msB === null) return -1;
      return msB - msA;
    });

    return combined;
  }, [
    ownActivityItems, ownReListens, otherActivity,
    ownFriendItems, otherFriends,
    ownTop5Items, otherTop5Items,
    ownLikedArtists, otherLikedArtists,
    ownLikedPlaylists, otherLikedPlaylists, ownFeaturedLikedPlaylists, featuredLikeDates,
    ownCreatedPlaylists, otherCreatedPlaylists,
    ownFlips, otherFlips,
    ownSongItems, otherSongItems,
    viewingOther,
  ]);

  const rows = useMemo(() => toRows(feed, openStacks), [feed, openStacks]);

  if (loadingOther) {
    return (
      <View style={[s.loadingWrap, { backgroundColor: colors.background }]}>
        <ActivityIndicator color="#D4A017" size="large" />
      </View>
    );
  }

  if (feed.length === 0) {
    return (
      <View style={[s.emptyWrap, { backgroundColor: colors.background }]}>
        <View style={[s.emptyRing, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <FontAwesome name="clock-o" size={36} color="#D4A017" />
        </View>
        <Text style={[s.emptyTitle, { color: colors.text }]}>No activity yet</Text>
        <Text style={[s.emptySub, { color: colors.subtext }]}>
          {viewingOther
            ? 'This user has no public activity yet.'
            : 'Log your first album to see\nyour activity here.'}
        </Text>
      </View>
    );
  }

  function handleTop5Press(item: Top5ChangeItem) {
    if (item.category === 'albums') {
      router.push({ pathname: '/album-detail', params: { id: item.itemId, title: item.itemName, artist: item.itemArtist ?? '', artworkUrl: item.itemImageUrl ?? '' } });
    } else if (item.category === 'artists') {
      router.push({ pathname: '/artist-detail', params: { id: item.itemId, name: item.itemName } });
    } else {
      // Songs have no dedicated detail screen — go to the profile whose Top 5
      // this is, so their actual Top 5 songs are visible, instead of misusing
      // the artist-detail screen with a song's id/title.
      const profileId = viewingOther ?? user?.id;
      if (profileId) router.push({ pathname: '/user-profile', params: { userId: profileId } });
    }
  }

  function renderItem(item: FeedItem) {
    if (item.kind === 'friend') {
      const f = item.data;
      const handle = handleText(f.username, f.friendId);
      return (
        <ActivityLine
          thumb={<ProRing who={f.friendId} size={52}><ActivityThumb url={f.avatarUrl} round label={f.name} colors={colors} /></ProRing>}
          title={f.name}
          badge={f.isPro ? <ProBadge size="xs" /> : undefined}
          sub={handle ? `New friend · ${handle}` : 'New friend'}
          colors={colors}
          onPress={() => router.push({ pathname: '/user-profile', params: { userId: f.friendId } })}
        />
      );
    }
    if (item.kind === 'top5') {
      const d = item.data;
      return (
        <ActivityLine
          thumb={<ActivityThumb url={d.itemImageUrl} round={d.category === 'artists'} label={d.itemName} colors={colors} />}
          title={d.itemName}
          sub={`Number ${d.position} in ${TOP5_CATEGORY_LABEL[d.category] ?? 'Top 5'}`}
          colors={colors}
          onPress={() => handleTop5Press(d)}
        />
      );
    }
    if (item.kind === 'likedArtist') {
      const d = item.data;
      return (
        <ActivityLine
          thumb={<ActivityThumb url={d.artworkUrl} round label={d.name} colors={colors} />}
          title={d.name}
          sub="Liked artist"
          colors={colors}
          onPress={() => router.push({ pathname: '/artist-detail', params: { id: d.artistId, name: d.name } })}
        />
      );
    }
    if (item.kind === 'likedPlaylist' || item.kind === 'createdPlaylist') {
      const d = item.data;
      const onPress = item.kind === 'createdPlaylist'
        ? () => item.data.isSongPlaylist
          ? router.push({ pathname: '/song-playlist-detail', params: { id: item.data.playlistId } })
          : router.push({ pathname: '/playlist-detail', params: { id: item.data.playlistId, ...(viewingOther ? { userId: viewingOther } : {}) } })
        : () => {
          const { targetId, ownerId, name } = item.data;
          if (targetId.startsWith('featured:')) {
            router.push({ pathname: '/discover-featured-playlist', params: { id: targetId.replace('featured:', ''), name } } as any);
          } else if (isSongPlaylistLikeId(targetId)) {
            router.push({ pathname: '/song-playlist-detail', params: { id: targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length) } });
          } else {
            router.push({ pathname: '/playlist-detail', params: { id: targetId, ...(ownerId ? { userId: ownerId } : {}) } });
          }
        };
      return (
        <ActivityLine
          thumb={<PlaylistThumb urls={d.artworkUrls} size={52} colors={{ fill: colors.surface, ink: colors.subtext }} />}
          title={d.name}
          sub={item.kind === 'createdPlaylist'
            ? (item.data.isSongPlaylist ? 'New song playlist' : 'New playlist')
            : item.data.targetId.startsWith('featured:') ? 'Liked playlist · by Listend' : 'Liked playlist'}
          colors={colors}
          onPress={onPress}
        />
      );
    }
    if (item.kind === 'flippedRecord') {
      const d = item.data;
      return (
        <ActivityLine
          thumb={<ActivityThumb url={d.artworkUrl} label={d.albumTitle} colors={colors} />}
          title={d.albumTitle}
          sub={`Flipped a record · ${d.albumArtist}`}
          colors={colors}
        />
      );
    }
    if (item.kind === 'song') {
      const { songs, reListen, reviewedOnly } = item.data;
      const first = songs[0];
      if (songs.length === 1) {
        if (first.review) {
          return (
            <ActivityCard
              label={reListen ? 'Re-listend song' : 'Reviewed song'}
              artworkUrl={first.artworkUrl} title={first.title} artist={first.artist}
              rating={first.rating} review={first.review} isDark={isDark}
              onPress={() => setCardSong(first)}
            />
          );
        }
        return (
          <ActivityLine
            thumb={<ActivityThumb url={first.artworkUrl} label={first.title} colors={colors} />}
            title={first.title}
            sub={`${reListen ? 'Re-listend song' : first.rating > 0 ? 'Rated song' : 'Listend to song'} · ${first.artist}`}
            right={first.rating > 0 ? <CompactRating value={first.rating} color={colors.tint} size={14} /> : undefined}
            colors={colors}
            onPress={() => setCardSong(first)}
          />
        );
      }
      const rated = songs.filter(x => x.rating > 0).length;
      const fav   = songs.find(x => x.isFavorite);
      const did   = reListen ? `Re-listend ${songs.length} tracks`
        : reviewedOnly ? `Reviewed ${songs.length} tracks`
        : rated > 0 ? `Rated ${rated} track${rated === 1 ? '' : 's'}` : `Listend to ${songs.length} tracks`;
      return (
        <ActivityLine
          thumb={<ActivityThumb url={first.artworkUrl} label={first.albumTitle ?? first.title} colors={colors} />}
          title={first.albumTitle ?? first.artist}
          sub={`${did} · ${fav ? `Favourite: ${fav.title}` : first.artist}`}
          colors={colors}
          onPress={() => router.push({ pathname: '/album-detail', params: { id: first.albumId!, title: first.albumTitle ?? '', artist: first.artist, artworkUrl: first.artworkUrl ?? '' } })}
        />
      );
    }
    const a = item.data;
    const onPress = () => {
      if (a.type === 'reviewed') setSelectedReview(a);
      else router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year ?? ''), artworkUrl: a.artworkUrl ?? '' } });
    };
    // Something they said or scored gets its cover's colour; the rest is a line.
    if (a.rating > 0 || a.review) {
      return (
        <ActivityCard
          label={ALBUM_LABEL[a.type]} artworkUrl={a.artworkUrl} title={a.title} artist={a.artist}
          rating={a.rating} review={a.review} isDark={isDark} onPress={onPress}
        />
      );
    }
    return (
      <ActivityLine
        thumb={<ActivityThumb url={a.artworkUrl} label={a.title} colors={colors} />}
        title={a.title}
        sub={`${ALBUM_LABEL[a.type]} · ${a.artist}`}
        colors={colors}
        onPress={onPress}
      />
    );
  }

  return (
    <>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
    <FlatList
      data={rows}
      keyExtractor={r => r.key}
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.list}
      showsVerticalScrollIndicator={false}
      renderItem={({ item: r, index }) => {
        if (r.row === 'day') return <DayHeading label={r.label} colors={colors} first={index === 0} />;
        if (r.row === 'item') return renderItem(r.item);
        return (
          <ActivityStack
            {...r.stack}
            open={openStacks.has(r.key)}
            colors={colors}
            onPress={() => setOpenStacks(prev => {
              const next = new Set(prev);
              if (!next.delete(r.key)) next.add(r.key);
              return next;
            })}
          />
        );
      }}
    />

      {selectedReview && (
        <ReviewCardModal
          item={selectedReview}
          colors={colors}
          isDark={isDark}
          reviewerId={viewingOther ?? user?.id}
          reviewerUsername={reviewUsername}
          reviewerHandle={reviewHandle}
          avatarUrl={reviewAvatarUrl}
          reviewerIsPro={reviewIsPro}
          likeState={reviewLikeState}
          onLike={viewingOther ? async () => {
            if (pendingLikeToggle.current) return;
            pendingLikeToggle.current = true;
            const ownerId = viewingOther;
            const targetId = `${ownerId}_${selectedReview.id}`;
            const current = reviewLikeState;
            setReviewLikeState({ liked: !current.liked, count: Math.max(0, current.liked ? current.count - 1 : current.count + 1) });
            try {
              if (current.liked) {
                await supabase.from('likes').delete().eq('user_id', user!.id).eq('target_type', 'review').eq('target_id', targetId);
              } else {
                const { error } = await supabase.from('likes').insert({ user_id: user!.id, target_type: 'review', target_id: targetId, target_owner_id: ownerId });
                if (!error && ownerId !== user!.id) {
                  supabase.from('notifications').insert({
                    user_id: ownerId, type: 'like_review', actor_id: user!.id, target_id: targetId,
                  }).then(({ error: notifErr }) => {
                    if (notifErr) console.error('[recent-activity] notification error:', notifErr.message);
                  });
                }
              }
            } finally {
              pendingLikeToggle.current = false;
            }
          } : undefined}
          onClose={() => setSelectedReview(null)}
          onAlbumPress={() => {
            const a = selectedReview;
            setSelectedReview(null);
            router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year ?? ''), artworkUrl: a.artworkUrl ?? '' } });
          }}
          onUsernamePress={viewingOther ? (username) => { setSelectedReview(null); navigateToProfile(username, router); } : undefined}
        />
      )}
      <SongReviewCard
        userId={viewingOther ?? user?.id}
        review={cardSong}
        onClose={() => setCardSong(null)}
        isDark={isDark}
        colors={colors}
      />
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  container: { flex: 1 },
  list:      { paddingVertical: 8, paddingBottom: 48 },

  loadingWrap: {
    flex: 1,
    alignItems: 'center', justifyContent: 'center',
  },

  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
  },
  emptyRing: {
    width: 84, height: 84, borderRadius: 42,
    borderWidth: 1,
    justifyContent: 'center', alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 10 },
  emptySub:   { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});

const rm = StyleSheet.create({
  header:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14 },
  headerTitle:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  albumRow:     { flexDirection: 'row', gap: 14, alignItems: 'center' },
  block:        { margin: 16, marginTop: 4, padding: 16, borderRadius: 20, gap: 14 },
  art:          { width: 92, height: 92, borderRadius: 10, flexShrink: 0 },
  albumTitle:   { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, lineHeight: 22 },
  albumArtist:  { fontSize: 13 },
  authorRow:    { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar:       { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { color: '#fff', fontSize: 12, fontWeight: '700' },
  username:     { fontWeight: '700', fontSize: 14 },
  listenedDate: { fontSize: 12 },
  reviewText:   { fontSize: 16, lineHeight: 23, fontWeight: '500' },
  likeCommentRow:     { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, marginTop: 6 },
  likeBtn:            { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6 },
  likeCount:          { fontSize: 13, fontWeight: '600' },
  commentsToggle:     { flexDirection: 'row', alignItems: 'center', gap: 7, height: 42, paddingHorizontal: 14, borderRadius: 21 },
  commentsToggleText: { fontSize: 14, fontWeight: '700' },
});
