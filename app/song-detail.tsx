import {
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  FlatList,
  Modal,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { CompactRating } from '@/components/CompactRating';
import { AverageVolume } from '@/components/AverageVolume';
import { avatarColor, CommentsSection } from '@/components/ReviewComments';
import { SongReviewModal } from '@/components/SongReviewModal';
import { SongListenHistoryModal } from '@/components/SongListenHistoryModal';
import { SongReviewDetailModal, type SongReviewEntry } from '@/components/SongReviewDetailModal';
import { AddToSongPlaylistSheet } from '@/components/AddToSongPlaylistSheet';
import { SendAlbumSheet } from '@/components/SendAlbumSheet';
import { useAuth } from '@/context/AuthContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { handleOrName } from '@/lib/userHandle';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { MentionText } from '@/components/MentionText';
import { songReviewTargetId } from '@/lib/reviewTargets';
import { useReviewEngagement, type ReviewEngagement } from '@/hooks/useReviewEngagement';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { supabase } from '@/lib/supabase';
import {
  fetchCommunitySongReviews,
  fetchSongCommunityRatings,
  songKey,
  withOwnRating,
  type CommunitySongReview,
  type SongMeta,
  type SongRatingStats,
} from '@/lib/songReviews';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
const ACCENT = '#D4A017';
/** Review cards shown on the song page; more than this adds a "See More" card. */
const REVIEWS_PREVIEW = 3;

type ReviewTab  = 'all' | 'friends';
type ReviewSort = 'popular' | 'newest' | 'rating';
const SORT_LABELS: Record<ReviewSort, string> = { popular: 'Most Popular', newest: 'Newest', rating: 'Top Rated' };

/** Likes/comments key for one person's review of this song (lib/reviewTargets). */
function reviewTarget(r: { userId: string; title: string; artist: string }): string {
  return songReviewTargetId(r.userId, songKey(r.title, r.artist));
}

function ReviewListGap() {
  return <View style={{ height: 12 }} />;
}

/** One review card — the album page's review card. Narrow in the row, full
 *  width in the See More list, where the comment count opens the thread inline. */
function SongReviewTile({
  review, onPress, fullWidth = false, isDark, textColor, dateColor, borderColor,
  engagement, canLike, onCommentPress, commentsExpanded = false, onUsernamePress, colors,
}: {
  review: CommunitySongReview;
  onPress: () => void;
  fullWidth?: boolean;
  isDark: boolean;
  textColor: string;
  dateColor: string;
  borderColor: string;
  engagement: ReviewEngagement;
  /** False for signed-out viewers (and your own review). */
  canLike: boolean;
  onCommentPress: () => void;
  commentsExpanded?: boolean;
  onUsernamePress?: (username: string) => void;
  colors: { text: string; subtext: string; background: string };
}) {
  const handle = handleOrName(review.username, review.displayName, review.userId);
  const target = reviewTarget(review);
  const likes  = engagement.likeState(target);
  const commentCount = engagement.commentCount(target);
  const iconColor = isDark ? '#7a5535' : '#a07850';
  return (
    <View style={[s.tile, { backgroundColor: isDark ? '#2e2018' : '#fff', borderColor }, fullWidth && { width: '100%' }]}>
    {/* Only the review itself opens it — not the footer buttons or the comment thread. */}
    <Pressable onPress={onPress} style={({ pressed }) => [s.tileBody, pressed && { opacity: 0.75 }]}>
      <View style={s.tileHead}>
        {review.avatarUrl ? (
          <ExpoImage source={{ uri: review.avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
        ) : (
          <View style={[s.avatar, { backgroundColor: avatarColor(review.username || review.userId), alignItems: 'center', justifyContent: 'center' }]}>
            <Text style={s.avatarLetter}>{handle.replace(/^@/, '').charAt(0).toUpperCase() || '?'}</Text>
          </View>
        )}
        <View style={{ gap: 3, flexShrink: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={s.reviewHandle} numberOfLines={1}>{handle}</Text>
            {review.isFavorite && <Ionicons name="trophy" size={11} color={ACCENT} />}
          </View>
          {review.rating > 0 && <CompactRating value={review.rating} />}
        </View>
      </View>
      <Text style={[s.tileText, { color: textColor }]} numberOfLines={fullWidth ? 0 : 3}>"<MentionText text={review.review ?? ''} onPress={(username) => onUsernamePress?.(username)} />"</Text>
    </Pressable>

      {/* Footer: date | comments | like — as on the album page's cards */}
      <View style={s.tileFooter}>
        <Text style={[s.reviewDate, { color: dateColor }]}>{formatDate(review.listenedAt)}</Text>
        <View style={s.tileFooterRight}>
          {commentCount > 0 || fullWidth ? (
            <Pressable onPress={onCommentPress} hitSlop={8} style={s.tileCountBtn} accessibilityLabel="Comments">
              <FontAwesome name="comment-o" size={11} color={commentsExpanded ? ACCENT : iconColor} />
              <Text style={[s.tileCountText, { color: commentsExpanded ? ACCENT : iconColor }]}>{commentCount}</Text>
            </Pressable>
          ) : null}
          {canLike ? (
            <Pressable
              onPress={() => engagement.toggleLike(target)}
              hitSlop={8}
              style={s.tileCountBtn}
              accessibilityLabel={likes.liked ? 'Unlike review' : 'Like review'}>
              <FontAwesome name={likes.liked ? 'heart' : 'heart-o'} size={12} color={likes.liked ? ACCENT : iconColor} />
              <Text style={[s.tileCountText, { color: likes.liked ? ACCENT : iconColor }]}>{likes.count}</Text>
            </Pressable>
          ) : likes.count > 0 ? (
            <View style={s.tileCountBtn}>
              <FontAwesome name="heart" size={12} color={iconColor} />
              <Text style={[s.tileCountText, { color: iconColor }]}>{likes.count}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {commentsExpanded && fullWidth && (
        <CommentsSection
          comments={engagement.comments(target)}
          isDark={isDark}
          colors={colors}
          onAddComment={(body, parentId, u, rtu, av, h) => engagement.addComment(target, body, parentId, u, rtu, av, h)}
          onUsernamePress={onUsernamePress}
        />
      )}
    </View>
  );
}

function formatListenDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// The Song page — the song equivalent of album-detail. Every song tap in the
// app lands here (lib/openSong.ts): your rating, the Listend average, and
// everyone's reviews, each of which opens on its own.
export default function SongDetailScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const params = useLocalSearchParams<{
    id: string; title?: string; artist?: string; artworkUrl?: string;
    albumId?: string; albumTitle?: string; releaseDate?: string; durationMs?: string;
    /** '1' opens your rating editor straight away (Edit on a review card). */
    edit?: string;
    /** A like/comment notification: open this person's review… */
    reviewUser?: string;
    /** …with its comments showing ('1'), scrolled to this comment. */
    openComments?: string;
    highlightCommentId?: string;
  }>();
  const { user } = useAuth();
  const { getSongReview } = useSongReviews();

  const [fetched, setFetched] = useState<{ albumId?: string; albumTitle?: string; artist?: string; releaseDate?: string } | null>(null);
  const [stats, setStats] = useState<SongRatingStats | undefined>(undefined);
  const [reviews, setReviews] = useState<CommunitySongReview[] | null>(null);
  // Everyone else who rated or reviewed it — the Friends row picks from this.
  const [others, setOthers] = useState<CommunitySongReview[]>([]);
  const [friendIds, setFriendIds] = useState<Set<string>>(new Set());
  const [reviewsFailed, setReviewsFailed] = useState(false);
  const [editing, setEditing] = useState(params.edit === '1');
  const [reListening, setReListening] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [addingToPlaylist, setAddingToPlaylist] = useState(false);
  const [sending, setSending] = useState(false);
  const [openEntry, setOpenEntry] = useState<SongReviewEntry | null>(null);
  // Set when a notification opened the review — comments open, comment highlighted.
  const [entryComments, setEntryComments] = useState<{ open: boolean; highlight?: string }>({ open: false });
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [reviewTab, setReviewTab] = useState<ReviewTab>('all');
  const [reviewSort, setReviewSort] = useState<ReviewSort>('popular');
  const [refreshTick, setRefreshTick] = useState(0);
  const [me, setMe] = useState<{ username?: string; displayName?: string; avatarUrl?: string | null } | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    supabase.from('profiles').select('username, display_name, avatar_url').eq('id', user.id).maybeSingle()
      .then(({ data }) => {
        if (data) setMe({ username: (data as any).username, displayName: (data as any).display_name, avatarUrl: (data as any).avatar_url });
      });
  }, [user?.id]);

  const song: SongMeta = {
    id:         params.id,
    title:      params.title ?? '',
    artist:     params.artist || fetched?.artist || '',
    artworkUrl: params.artworkUrl || undefined,
    albumId:    params.albumId || fetched?.albumId || undefined,
    albumTitle: params.albumTitle || fetched?.albumTitle || undefined,
    durationMs: params.durationMs ? Number(params.durationMs) : undefined,
  };
  const releaseDate = params.releaseDate || fetched?.releaseDate || '';
  // Your log of this song — this version or another one (single vs album).
  const mine = getSongReview({ id: params.id, title: params.title ?? '', artist: params.artist || fetched?.artist || '' });

  // Fill in album / artist / date the caller didn't have.
  useEffect(() => {
    if (!params.id || (params.albumId && params.albumTitle && params.artist && params.releaseDate)) return;
    let cancelled = false;
    fetch(`${API_URL}/catalog/track/${params.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        setFetched({ albumId: data.albumId, albumTitle: data.albumTitle, artist: data.artist, releaseDate: data.releaseDate });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [params.id]);

  // The artist's id via the song's album, so tapping the name opens this
  // artist rather than whichever same-named one search ranks first.
  const [artistId, setArtistId] = useState<string | null>(null);
  const songAlbumId = params.albumId || fetched?.albumId || '';
  const songArtist  = params.artist || fetched?.artist || '';
  useEffect(() => {
    setArtistId(null);
    if (!songAlbumId) return;
    let cancelled = false;
    fetch(`${API_URL}/catalog/album/${encodeURIComponent(songAlbumId)}/artist?name=${encodeURIComponent(songArtist)}`)
      .then(r => (r.ok ? r.json() : null))
      .then((a: { id?: string } | null) => { if (!cancelled && a?.id) setArtistId(a.id); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [songAlbumId, songArtist]);

  // Ratings + reviews; re-fetched after you save or remove your own.
  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    setReviewsFailed(false);
    const ref = { id: params.id, title: song.title, artist: song.artist };
    fetchSongCommunityRatings([ref]).then(m => { if (!cancelled && m) setStats(m.get(params.id)); });
    fetchCommunitySongReviews(ref, user?.id).then(list => {
      if (cancelled) return;
      if (list) { setReviews(list.filter(r => !!r.review)); setOthers(list); }
      else setReviewsFailed(true);
    });
    return () => { cancelled = true; };
  }, [params.id, song.artist, refreshTick, user?.id]);

  // Friends = mutual follows, same as the album page's Friends row.
  useEffect(() => {
    if (!user?.id) return;
    Promise.all([
      supabase.from('follows').select('following_id').eq('follower_id', user.id),
      supabase.from('follows').select('follower_id').eq('following_id', user.id),
    ]).then(([{ data: outRows }, { data: inRows }]) => {
      if (!outRows?.length || !inRows?.length) return;
      const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
      setFriendIds(new Set(
        (outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string)
      ));
    });
  }, [user?.id]);

  const ownEntry: SongReviewEntry | null = useMemo(() => mine && user ? {
    userId: user.id, username: me?.username, displayName: me?.displayName, avatarUrl: me?.avatarUrl,
    rating: mine.rating, review: mine.review, isFavorite: mine.isFavorite, listenedAt: mine.listenedAt,
  } : null, [mine, user?.id, me]);

  // Likes + comment counts for every review card, and your own review.
  const ownTarget = mine && user ? songReviewTargetId(user.id, songKey(mine.title, mine.artist)) : null;
  const engagementIds = useMemo(() => {
    const ids = (reviews ?? []).map(reviewTarget);
    if (ownTarget && mine?.review) ids.push(ownTarget);
    return ids;
  }, [reviews, ownTarget, mine?.review]);
  const engagement = useReviewEngagement(engagementIds);
  const keyboardHeight = useAndroidKeyboardHeight();

  // A notification for one review: open it once the reviews have loaded.
  const deepLinkDone = useRef(false);
  // A link into this screen while it's showing reuses it with new params —
  // drop the review that was open for the previous song / notification.
  useEffect(() => {
    deepLinkDone.current = false;
    setOpenEntry(null);
    setEntryComments({ open: false });
    setExpandedCommentsId(null);
  }, [params.id, params.reviewUser, params.highlightCommentId]);
  // …and the previous song's reviews, so a notification can't match one of them.
  const shownSongId = useRef(params.id);
  useEffect(() => {
    if (shownSongId.current === params.id) return;
    shownSongId.current = params.id;
    setReviews(null);
    setOthers([]);
  }, [params.id]);
  useEffect(() => {
    if (deepLinkDone.current || !params.reviewUser) return;
    const fromNotif = { open: params.openComments === '1', highlight: params.highlightCommentId || undefined };
    if (params.reviewUser === user?.id) {
      if (!ownEntry) return;
      deepLinkDone.current = true;
      setEntryComments(fromNotif);
      setOpenEntry(ownEntry);
      return;
    }
    if (reviews === null) return;
    deepLinkDone.current = true;
    const hit = others.find(r => r.userId === params.reviewUser);
    if (hit) { setEntryComments(fromNotif); setOpenEntry(hit); }
  }, [params.reviewUser, reviews, others, user?.id, ownEntry]);

  const community = withOwnRating(stats, mine?.rating);
  const friends   = others.filter(r => friendIds.has(r.userId));
  // The See More list — reviews arrive newest first. Most Popular is sorted
  // once, when the list opens or the sort changes, so liking a card doesn't
  // make it jump under your finger.
  const listReviews = useMemo(() => {
    const base = (reviews ?? []).filter(r => reviewTab === 'all' || friendIds.has(r.userId));
    if (reviewSort === 'rating') {
      return [...base].sort((a, b) => b.rating - a.rating || +new Date(b.listenedAt) - +new Date(a.listenedAt));
    }
    if (reviewSort === 'popular') {
      const score = (r: CommunitySongReview) => {
        const t = reviewTarget(r);
        return engagement.likeState(t).count + engagement.commentCount(t);
      };
      return [...base].sort((a, b) => score(b) - score(a));  // stable: ties stay newest first
    }
    return base;
  }, [reviews, reviewTab, reviewSort, friendIds, showAllReviews]);
  const closeAllReviews = () => { setShowAllReviews(false); setReviewTab('all'); setReviewSort('popular'); setExpandedCommentsId(null); };
  const toggleListComments = (target: string) => {
    setExpandedCommentsId(prev => {
      if (prev === target) return null;
      engagement.loadComments(target);
      return target;
    });
  };
  const openReview = (entry: SongReviewEntry, comments = false) => {
    setEntryComments({ open: comments });
    setOpenEntry(entry);
  };
  // Leaving for a profile closes the modals first (router pushes don't land from inside a Modal).
  const goToUsername = (username: string) => {
    setOpenEntry(null);
    closeAllReviews();
    navigateToProfile(username, router);
  };
  const inactive  = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  const sectionBg = isDark ? '#1c1410' : '#f5f5f5';
  const border    = isDark ? '#2a1e14' : '#e8e8e8';
  const muted     = isDark ? '#7a5535' : '#a07850';

  const year = releaseDate.slice(0, 4);

  // One review, opened from the page or from the See More list. Leaving for a
  // profile closes the list first (router pushes don't land from inside a Modal).
  const detailModal = (
    <SongReviewDetailModal
      song={song}
      // Your own review reads live: a notification can open it before your
      // profile has loaded, and a stored copy would keep "…" and a "?" avatar.
      entry={openEntry && openEntry.userId === user?.id && ownEntry ? ownEntry : openEntry}
      isDark={isDark}
      colors={colors}
      onClose={() => { setOpenEntry(null); setEntryComments({ open: false }); }}
      onUserPress={(userId) => { setOpenEntry(null); closeAllReviews(); router.push({ pathname: '/user-profile', params: { userId } }); }}
      onUsernamePress={goToUsername}
      engagement={engagement}
      openComments={entryComments.open}
      highlightCommentId={entryComments.highlight}
      onEdit={() => { setOpenEntry(null); closeAllReviews(); setEditing(true); }}
    />
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{
        title: 'Song',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        // Same pair as album-detail: DM it to a friend, add it to a playlist.
        headerRight: () => (
          <View style={s.headerBtnRow}>
            <Pressable onPress={() => setSending(true)} hitSlop={8} style={({ pressed }) => [s.headerBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <FontAwesome name="paper-plane-o" size={18} color={ACCENT} />
            </Pressable>
            <Pressable onPress={() => setAddingToPlaylist(true)} hitSlop={8} style={({ pressed }) => [s.headerBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <FontAwesome name="list" size={18} color={ACCENT} />
            </Pressable>
          </View>
        ),
      }} />
      <ScrollView contentContainerStyle={s.container} showsVerticalScrollIndicator={false}>
        {/* ── Song ─────────────────────────────────────────────────────── */}
        {song.artworkUrl ? (
          <ExpoImage source={{ uri: song.artworkUrl }} style={s.artwork} contentFit="cover" cachePolicy="disk" transition={200} />
        ) : (
          <View style={[s.artwork, { backgroundColor: sectionBg, alignItems: 'center', justifyContent: 'center' }]}>
            <FontAwesome name="music" size={48} color={muted} />
          </View>
        )}
        <Text style={[s.title, { color: colors.text }]}>{song.title}</Text>
        <Pressable
          disabled={!song.artist}
          onPress={() => router.push({ pathname: '/artist-detail', params: artistId ? { id: artistId, name: song.artist } : { name: song.artist } })}>
          <Text style={s.artist}>{song.artist}{year ? ` · ${year}` : ''}</Text>
        </Pressable>
        {song.albumId && song.albumTitle ? (
          <Pressable
            style={({ pressed }) => [s.albumCard, { backgroundColor: sectionBg, borderColor: border, opacity: pressed ? 0.7 : 1 }]}
            onPress={() => router.push({
              pathname: '/album-detail',
              params: { id: song.albumId!, title: song.albumTitle!, artist: song.artist, year, artworkUrl: song.artworkUrl ?? '' },
            } as any)}>
            {song.artworkUrl ? (
              <ExpoImage source={{ uri: song.artworkUrl }} style={s.albumCardArt} contentFit="cover" cachePolicy="disk" />
            ) : (
              <View style={[s.albumCardArt, { backgroundColor: border }]} />
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[s.albumCardLabel, { color: muted }]}>FROM THE ALBUM</Text>
              <Text style={[s.albumCardTitle, { color: colors.text }]} numberOfLines={1}>{song.albumTitle}</Text>
              <Text style={[s.albumCardSub, { color: colors.subtext }]} numberOfLines={1}>
                {song.artist}{year ? ` · ${year}` : ''}
              </Text>
            </View>
            <FontAwesome name="chevron-right" size={13} color={muted} />
          </Pressable>
        ) : null}

        {/* ── You ──────────────────────────────────────────────────────── */}
        {/* Same layout as the album page: your logged listen in one card
            (Edit changes it), then "Listen again" to log a new one. */}
        {mine ? (
          <>
            <View style={[s.yourCard, { backgroundColor: sectionBg, borderColor: border }]}>
              <View style={s.yourHeader}>
                <Text style={[s.yourLabel, { color: colors.subtext }]} numberOfLines={1}>
                  {mine.reListenCount ? 'Latest listen' : 'Your listen'} · {formatListenDate(mine.lastListenedAt ?? mine.listenedAt)}
                </Text>
                {mine.isFavorite && (
                  <View style={s.favTag}>
                    <Ionicons name="trophy" size={12} color={ACCENT} />
                    <Text style={s.favTagText}>Favourite</Text>
                  </View>
                )}
              </View>
              <View style={s.yourRow}>
                {mine.rating > 0 ? (
                  <View style={s.youRight}>
                    <FontAwesome name="volume-up" size={14} color={ACCENT} />
                    <VolumeBars rating={mine.rating} activeColor={ACCENT} inactiveColor={inactive} heights={[4, 5, 7, 8, 10, 11, 13, 14, 16, 18]} barWidth={3} gap={1.5} />
                    <Text style={s.youNum}>{mine.rating}</Text>
                  </View>
                ) : (
                  <Text style={[s.yourEmpty, { color: colors.subtext }]}>No rating yet</Text>
                )}
                <Pressable
                  onPress={() => setEditing(true)}
                  hitSlop={10}
                  accessibilityLabel={mine.reListenCount ? 'Edit your latest listen' : 'Edit your listen'}
                  style={({ pressed }) => [s.yourEdit, { opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="pencil" size={12} color={colors.subtext} />
                  <Text style={[s.yourEditText, { color: colors.subtext }]}>Edit</Text>
                </Pressable>
              </View>
              {mine.review ? (
                <Pressable onPress={() => ownEntry && openReview(ownEntry)} style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
                  <Text style={[s.yourReviewText, { color: colors.text }]} numberOfLines={3}>"<MentionText text={mine.review} onPress={goToUsername} />"</Text>
                </Pressable>
              ) : null}
              {mine.review && ownTarget && (engagement.likeState(ownTarget).count > 0 || engagement.commentCount(ownTarget) > 0) ? (
                <Pressable
                  onPress={() => ownEntry && openReview(ownEntry, true)}
                  hitSlop={6}
                  style={({ pressed }) => [s.yourEngagement, { opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="heart" size={12} color={muted} />
                  <Text style={[s.tileCountText, { color: muted }]}>{engagement.likeState(ownTarget).count}</Text>
                  <FontAwesome name="comment-o" size={12} color={muted} style={{ marginLeft: 8 }} />
                  <Text style={[s.tileCountText, { color: muted }]}>{engagement.commentCount(ownTarget)}</Text>
                </Pressable>
              ) : null}
              {!!mine.reListenCount && (
                <Pressable
                  onPress={() => setHistoryOpen(true)}
                  hitSlop={8}
                  style={({ pressed }) => [s.yourHistory, { borderTopColor: border, opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="repeat" size={12} color={ACCENT} />
                  <Text style={s.yourHistoryText}>{mine.reListenCount + 1} listens · See history</Text>
                  <FontAwesome name="chevron-right" size={11} color={colors.subtext} style={{ marginLeft: 'auto' }} />
                </Pressable>
              )}
            </View>
            <Pressable
              onPress={() => setReListening(true)}
              style={({ pressed }) => [s.rateBtn, { marginTop: 12, opacity: pressed ? 0.85 : 1 }]}>
              <FontAwesome name="repeat" size={15} color="#fff" />
              <Text style={s.rateBtnText}>Listen again</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => setEditing(true)}
            style={({ pressed }) => [s.rateBtn, { opacity: pressed ? 0.85 : 1 }]}>
            <FontAwesome name="headphones" size={16} color="#fff" />
            <Text style={s.rateBtnText}>Rate & Review</Text>
          </Pressable>
        )}

        {/* ── Ratings ──────────────────────────────────────────────────── */}
        <View style={[s.section, { backgroundColor: sectionBg, borderColor: border }]}>
          <Text style={[s.sectionLabel, { color: colors.subtext }]}>Ratings</Text>
          {community?.revealed ? (
            <View style={s.ratingsRow}>
              <View>
                <Text style={[s.ratingsAvg, { color: colors.text }]}>{community.avg.toFixed(1)}</Text>
                <Text style={[s.ratingsCount, { color: colors.subtext }]}>{community.count} ratings</Text>
              </View>
              <AverageVolume avg={community.avg} isDark={isDark} size="lg" showNumber={false} />
            </View>
          ) : community ? (
            <Text style={[s.emptyText, { color: muted, lineHeight: 19 }]}>
              Ratings are revealed once more listeners have rated this song.
            </Text>
          ) : (
            <Text style={[s.emptyText, { color: muted }]}>No ratings yet — be the first.</Text>
          )}
        </View>

        {/* ── Reviews ──────────────────────────────────────────────────── */}
        <View style={[s.section, { backgroundColor: sectionBg, borderColor: border }]}>
          <Text style={[s.sectionLabel, { color: colors.subtext }]}>Reviews</Text>
          {reviews === null && !reviewsFailed ? (
            <ActivityIndicator color={ACCENT} style={{ marginVertical: 12 }} />
          ) : reviewsFailed ? (
            <Text style={[s.emptyText, { color: muted }]}>Couldn't load reviews. Try again in a moment.</Text>
          ) : reviews!.length === 0 ? (
            <Text style={[s.emptyText, { color: muted }]}>No reviews yet.</Text>
          ) : (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tileRow} contentContainerStyle={s.tileRowContent}>
              {reviews!.slice(0, REVIEWS_PREVIEW).map(r => (
                <SongReviewTile
                  key={r.userId}
                  review={r}
                  onPress={() => openReview(r)}
                  onCommentPress={() => openReview(r, true)}
                  onUsernamePress={goToUsername}
                  engagement={engagement}
                  canLike={!!user}
                  colors={colors}
                  isDark={isDark}
                  textColor={isDark ? '#a07850' : '#4a3020'}
                  dateColor={colors.subtext}
                  borderColor={border}
                />
              ))}
              {reviews!.length > REVIEWS_PREVIEW && (
                <Pressable
                  onPress={() => setShowAllReviews(true)}
                  style={({ pressed }) => [s.tile, s.seeMoreTile, { backgroundColor: isDark ? '#2e2018' : '#fff', borderColor: border, opacity: pressed ? 0.7 : 1 }]}>
                  <FontAwesome name="comments" size={22} color={muted} />
                  <Text style={[s.seeMoreText, { color: colors.subtext }]}>See{'\n'}More</Text>
                </Pressable>
              )}
            </ScrollView>
          )}
        </View>

        {/* ── Friends ──────────────────────────────────────────────────── */}
        {friends.length > 0 && (
          <View style={[s.section, { backgroundColor: sectionBg, borderColor: border }]}>
            <Text style={[s.sectionLabel, { color: colors.subtext }]}>Friends</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -4 }}>
              <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 4, paddingBottom: 2 }}>
                {friends.map(f => {
                  const handle = handleOrName(f.username, f.displayName, f.userId);
                  return (
                    <Pressable
                      key={f.userId}
                      onPress={() => openReview(f)}
                      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, alignItems: 'center', gap: 6 })}>
                      <View style={{ position: 'relative' }}>
                        <View style={[s.friendAvatar, { backgroundColor: avatarColor(f.username || f.userId) }]}>
                          {f.avatarUrl
                            ? <ExpoImage source={{ uri: f.avatarUrl }} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} contentFit="cover" cachePolicy="disk" />
                            : <Text style={s.friendAvatarText}>{(f.username || '?').slice(0, 2).toUpperCase()}</Text>}
                        </View>
                        {f.rating > 0 && (
                          <View style={s.friendRatingBadge}>
                            <Text style={s.friendRatingText}>{f.rating}</Text>
                          </View>
                        )}
                        {!!f.review && (
                          <View style={s.friendPenBadge}>
                            <FontAwesome name="quote-left" size={7} color="#fff" />
                          </View>
                        )}
                      </View>
                      <Text style={[s.friendUsername, { color: colors.subtext }]} numberOfLines={1}>{handle}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}
      </ScrollView>

      <SongReviewModal
        song={editing || reListening ? song : null}
        reListen={reListening}
        isDark={isDark}
        colors={colors}
        onClose={() => { setEditing(false); setReListening(false); setRefreshTick(t => t + 1); }}
      />
      {historyOpen && mine && (
        <SongListenHistoryModal
          song={mine}
          isDark={isDark}
          colors={colors}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      <SendAlbumSheet
        visible={sending}
        song={song}
        isDark={isDark}
        colors={{ text: colors.text, subtext: colors.subtext, border: colors.border, tint: colors.tint, surface: colors.surface }}
        onClose={() => setSending(false)}
      />
      <AddToSongPlaylistSheet
        song={song}
        visible={addingToPlaylist}
        onClose={() => setAddingToPlaylist(false)}
        isDark={isDark}
        colors={{ text: colors.text, subtext: colors.subtext, border: colors.border, tint: colors.tint }}
      />
      {!showAllReviews && detailModal}

      {/* ── All reviews (See More) — same layout as the album page's ──── */}
      <Modal visible={showAllReviews} animationType="slide" onRequestClose={closeAllReviews}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}>
          <View style={[s.allHeader, { borderBottomColor: border }]}>
            <Text style={[s.allTitle, { color: colors.text }]}>Reviews</Text>
            <Pressable onPress={closeAllReviews} hitSlop={12} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
              <FontAwesome name="times" size={20} color={colors.subtext} />
            </Pressable>
          </View>

          <View style={[s.tabRow, { borderBottomColor: border }]}>
            {(['all', 'friends'] as ReviewTab[]).map(tab => {
              const active = reviewTab === tab;
              return (
                <Pressable key={tab} onPress={() => setReviewTab(tab)} style={s.tabBtn}>
                  <Text style={[s.tabText, { color: active ? ACCENT : colors.subtext }]}>{tab === 'all' ? 'All' : 'Friends'}</Text>
                  {active && <View style={s.tabUnderline} />}
                </Pressable>
              );
            })}
          </View>

          <View style={[s.sortRow, { borderBottomColor: border }]}>
            {(['popular', 'newest', 'rating'] as ReviewSort[]).map(sort => {
              const active = reviewSort === sort;
              return (
                <Pressable
                  key={sort}
                  onPress={() => setReviewSort(sort)}
                  style={[s.sortChip, active ? { backgroundColor: ACCENT } : { borderColor: isDark ? '#3a2818' : '#ddd', borderWidth: 1 }]}>
                  <Text style={[s.sortText, { color: active ? '#fff' : colors.subtext }]}>{SORT_LABELS[sort]}</Text>
                </Pressable>
              );
            })}
          </View>

          {/* Virtualised so a song with hundreds of reviews opens instantly. */}
          <FlatList
            data={listReviews}
            extraData={[engagement, expandedCommentsId]}
            keyExtractor={r => r.userId}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={6}
            maxToRenderPerBatch={8}
            windowSize={9}
            contentContainerStyle={s.allList}
            ItemSeparatorComponent={ReviewListGap}
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <Text style={[s.emptyText, { color: muted, textAlign: 'center', paddingVertical: 32 }]}>
                {reviewTab === 'friends' ? 'None of your friends have reviewed this song.' : 'No reviews yet.'}
              </Text>
            }
            renderItem={({ item }) => (
              <SongReviewTile
                review={item}
                onPress={() => openReview(item)}
                onCommentPress={() => toggleListComments(reviewTarget(item))}
                commentsExpanded={expandedCommentsId === reviewTarget(item)}
                onUsernamePress={goToUsername}
                engagement={engagement}
                canLike={!!user}
                colors={colors}
                fullWidth
                isDark={isDark}
                textColor={isDark ? '#a07850' : '#4a3020'}
                dateColor={colors.subtext}
                borderColor={border}
              />
            )}
          />
        </KeyboardAvoidingView>
        {/* Rendered inside the list so it opens on top of it. */}
        {showAllReviews && detailModal}
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  container: { alignItems: 'center', paddingTop: 28, paddingHorizontal: 20, paddingBottom: 48 },
  artwork: { width: 200, height: 200, borderRadius: 10 },
  title: { marginTop: 18, fontSize: 22, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3 },
  artist: { marginTop: 4, fontSize: 15, fontWeight: '600', color: ACCENT, textAlign: 'center' },
  headerBtnRow: { flexDirection: 'row', alignItems: 'center' },
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  albumCard: { marginTop: 18, width: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth },
  albumCardArt: { width: 52, height: 52, borderRadius: 6 },
  albumCardLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  albumCardTitle: { fontSize: 16, fontWeight: '700' },
  albumCardSub: { fontSize: 12 },

  youRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  youNum: { color: ACCENT, fontSize: 15, fontWeight: '800', marginRight: 6 },
  rateBtn: { marginTop: 22, width: '100%', height: 50, borderRadius: 12, backgroundColor: ACCENT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  rateBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  yourCard: { marginTop: 22, width: '100%', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  yourHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  yourLabel: { flexShrink: 1, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.2 },
  favTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  favTagText: { color: ACCENT, fontSize: 12, fontWeight: '600' },
  yourRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  yourEmpty: { fontSize: 14 },
  yourEdit: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 },
  yourEditText: { fontSize: 14, fontWeight: '500' },
  yourHistory: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 2 },
  yourHistoryText: { color: ACCENT, fontSize: 13, fontWeight: '600' },
  yourReviewText: { fontSize: 14, lineHeight: 20, fontStyle: 'italic' },

  section: { marginTop: 18, width: '100%', borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  sectionLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 10 },
  ratingsRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
  ratingsAvg: { fontSize: 44, fontWeight: '800', lineHeight: 48 },
  ratingsCount: { fontSize: 11, marginTop: 2 },
  friendAvatar:       { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  friendAvatarText:   { color: '#fff', fontSize: 15, fontWeight: '700' },
  friendUsername:     { fontSize: 11, maxWidth: 56, textAlign: 'center' },
  friendRatingBadge:  { position: 'absolute', bottom: -2, left: -4, backgroundColor: ACCENT, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  friendRatingText:   { color: '#fff', fontSize: 9, fontWeight: '700' },
  friendPenBadge:     { position: 'absolute', bottom: -2, left: 16, width: 16, height: 16, borderRadius: 8, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 14 },

  avatar: { width: 28, height: 28, borderRadius: 14 },
  avatarLetter: { color: '#fff', fontSize: 12, fontWeight: '700' },
  reviewHandle: { color: ACCENT, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  reviewDate: { fontSize: 12 },

  tileRow: { marginHorizontal: -4 },
  tileRowContent: { paddingHorizontal: 4, gap: 10, alignItems: 'stretch' },
  tile: { width: 210, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, padding: 12, gap: 8 },
  tileHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  tileText: { fontSize: 13, lineHeight: 19 },
  tileBody: { gap: 8, flexGrow: 1 },
  tileFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileFooterRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tileCountBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileCountText: { fontSize: 12, fontWeight: '600' },
  yourEngagement: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  seeMoreTile: { width: 90, justifyContent: 'center', alignItems: 'center', gap: 8 },
  seeMoreText: { fontSize: 12, fontWeight: '600', textAlign: 'center', lineHeight: 17 },

  allHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  allTitle: { fontSize: 18, fontWeight: '700' },
  allList: { paddingTop: 12, paddingBottom: 40, paddingHorizontal: 16 },
  tabRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tabBtn: { flex: 1, alignItems: 'center', paddingVertical: 12, position: 'relative' },
  tabText: { fontSize: 13, fontWeight: '600' },
  tabUnderline: { position: 'absolute', bottom: 0, left: '15%', right: '15%', height: 2, backgroundColor: ACCENT, borderRadius: 1 },
  sortRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  sortChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  sortText: { fontSize: 12, fontWeight: '600' },
});
