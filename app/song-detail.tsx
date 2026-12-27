import { wholeRating } from '@/lib/volume';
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
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ProRing } from '@/components/ProRing';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useCoverPage } from '@/hooks/useCoverPage';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { FilterTabs, SheetHeader } from '@/components/ListChrome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CoverScore, CoverTopBar, MyRating, ReviewSortBar, type ReviewSort } from '@/components/CoverPageParts';
import { CompactRating } from '@/components/CompactRating';
import { avatarColor, CommentsSection } from '@/components/ReviewComments';
import { SongReviewModal } from '@/components/SongReviewModal';
import { SongListenHistoryModal } from '@/components/SongListenHistoryModal';
import { SongReviewDetailModal, type SongReviewEntry } from '@/components/SongReviewDetailModal';
import { AddToSongPlaylistSheet } from '@/components/AddToSongPlaylistSheet';
import { SendAlbumSheet } from '@/components/SendAlbumSheet';
import { useAuth } from '@/context/AuthContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { formatDuration } from '@/lib/formatDuration';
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
  SONG_MIN_RATINGS,
  withOwnRating,
  type CommunitySongReview,
  type SongMeta,
  type SongRatingStats,
} from '@/lib/songReviews';
import { useAppColors } from '@/hooks/useAppColors';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
const ACCENT = '#D4A017';
/** Review cards shown on the song page; the rest are behind "See all". */
const REVIEWS_PREVIEW = 4;

type ReviewTab  = 'all' | 'friends';

/** Likes/comments key for one person's review of this song (lib/reviewTargets). */
function reviewTarget(r: { userId: string; title: string; artist: string }): string {
  return songReviewTargetId(r.userId, songKey(r.title, r.artist));
}

function ReviewListGap() {
  return <View style={{ height: 12 }} />;
}

/** One review card — the album page's review card. Narrow in the row, full
 *  width in the See all list, where the comment count opens the thread inline. */
function SongReviewTile({
  review, onPress, fullWidth = false, isDark, textColor, dateColor,
  engagement, canLike, onCommentPress, commentsExpanded = false, onUsernamePress, colors, iconColor, coverAccent,
}: {
  review: CommunitySongReview;
  onPress: () => void;
  fullWidth?: boolean;
  isDark: boolean;
  textColor: string;
  dateColor: string;
  engagement: ReviewEngagement;
  /** False for signed-out viewers (and your own review). */
  canLike: boolean;
  onCommentPress: () => void;
  commentsExpanded?: boolean;
  onUsernamePress?: (username: string) => void;
  colors: { text: string; subtext: string; background: string; surface: string; tint: string };
  iconColor: string;
  /** Set when the page is in the cover's colour: used instead of gold in the comments. */
  coverAccent?: string;
}) {
  const handle = handleOrName(review.username, review.displayName, review.userId);
  const target = reviewTarget(review);
  const likes  = engagement.likeState(target);
  const commentCount = engagement.commentCount(target);
  const accent = colors.tint;
  return (
    <View style={[s.tile, { backgroundColor: colors.surface }, fullWidth && { width: '100%' }]}>
    {/* Only the review itself opens it — not the footer buttons or the comment thread. */}
    <Pressable onPress={onPress} style={({ pressed }) => [s.tileBody, pressed && { opacity: 0.75 }]}>
      <View style={s.tileHead}>
        <ProRing who={review.userId} size={28} on={colors.surface}>
          {review.avatarUrl ? (
            <ExpoImage source={{ uri: review.avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={[s.avatar, { backgroundColor: avatarColor(review.username || review.userId), alignItems: 'center', justifyContent: 'center' }]}>
              <Text style={s.avatarLetter}>{handle.replace(/^@/, '').charAt(0).toUpperCase() || '?'}</Text>
            </View>
          )}
        </ProRing>
        <View style={{ gap: 3, flexShrink: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={[s.reviewHandle, { color: accent }]} numberOfLines={1}>{handle}</Text>
            {review.isFavorite && <Ionicons name="trophy" size={11} color={accent} />}
          </View>
          {review.rating > 0 && <CompactRating value={review.rating} color={accent} />}
        </View>
      </View>
      <Text style={[s.tileText, { color: textColor }]} numberOfLines={fullWidth ? 0 : 3}><MentionText text={review.review ?? ''} onPress={(username) => onUsernamePress?.(username)} color={accent} /></Text>
    </Pressable>

      {/* Footer: date | comments | like — as on the album page's cards */}
      <View style={s.tileFooter}>
        <Text style={[s.reviewDate, { color: dateColor }]}>{formatDate(review.listenedAt)}</Text>
        <View style={s.tileFooterRight}>
          {commentCount > 0 || fullWidth ? (
            <Pressable onPress={onCommentPress} hitSlop={8} style={s.tileCountBtn} accessibilityLabel="Comments">
              <FontAwesome name="comment-o" size={11} color={commentsExpanded ? accent : iconColor} />
              <Text style={[s.tileCountText, { color: commentsExpanded ? accent : iconColor }]}>{commentCount}</Text>
            </Pressable>
          ) : null}
          {canLike ? (
            <Pressable
              onPress={() => engagement.toggleLike(target)}
              hitSlop={8}
              style={s.tileCountBtn}
              accessibilityLabel={likes.liked ? 'Unlike review' : 'Like review'}>
              <FontAwesome name={likes.liked ? 'heart' : 'heart-o'} size={12} color={likes.liked ? accent : iconColor} />
              <Text style={[s.tileCountText, { color: likes.liked ? accent : iconColor }]}>{likes.count}</Text>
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
          // Fields sit on the card, so they take the page's shade to show up.
          colors={coverAccent ? { ...colors, surface: colors.background } : colors}
          accent={coverAccent}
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
  const app = useAppColors();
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
  // Painted in the cover's colour, like the album page.
  const { page, colors, card, sheet, accent, onAccent } = useCoverPage(params.artworkUrl);
  const isDark = colors.isDark;
  const { user } = useAuth();
  const { getSongReview } = useSongReviews();

  const [fetched, setFetched] = useState<{ albumId?: string; albumTitle?: string; artist?: string; releaseDate?: string; durationMs?: number } | null>(null);
  const [stats, setStats] = useState<SongRatingStats | undefined>(undefined);
  const [statsReady, setStatsReady] = useState(false);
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
  // Only reviews with this rating. Null shows all.
  const [reviewRating, setReviewRating] = useState<number | null>(null);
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
    durationMs: params.durationMs ? Number(params.durationMs) : fetched?.durationMs || undefined,
  };
  const releaseDate = params.releaseDate || fetched?.releaseDate || '';
  // Your log of this song — this version or another one (single vs album).
  const mine = getSongReview({ id: params.id, title: params.title ?? '', artist: params.artist || fetched?.artist || '' });

  // Fill in album / artist / date / length the caller didn't have.
  useEffect(() => {
    if (!params.id || (params.albumId && params.albumTitle && params.artist && params.releaseDate && params.durationMs)) return;
    let cancelled = false;
    fetch(`${API_URL}/catalog/track/${params.id}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data) return;
        setFetched({ albumId: data.albumId, albumTitle: data.albumTitle, artist: data.artist, releaseDate: data.releaseDate, durationMs: data.durationMs ?? undefined });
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
    fetchSongCommunityRatings([ref]).then(m => { if (!cancelled && m) { setStats(m.get(params.id)); setStatsReady(true); } });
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
    setStatsReady(false);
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
  // Everyone's rating, yours included, for the bars beside the score.
  const allRatings = [...others.map(r => r.rating), mine?.rating ?? 0].filter(r => r > 0);
  // The See all list — reviews arrive newest first. Most Popular is sorted
  // once, when the list opens or the sort changes, so liking a card doesn't
  // make it jump under your finger.
  const listReviews = useMemo(() => {
    const base = (reviews ?? []).filter(r => reviewTab === 'all' || friendIds.has(r.userId));
    if (reviewSort === 'popular') {
      const score = (r: CommunitySongReview) => {
        const t = reviewTarget(r);
        return engagement.likeState(t).count + engagement.commentCount(t);
      };
      return [...base].sort((a, b) => score(b) - score(a));  // stable: ties stay newest first
    }
    return base;
  }, [reviews, reviewTab, reviewSort, friendIds, showAllReviews]);
  const ratingsInList = useMemo(() => new Set(listReviews.map(r => wholeRating(r.rating))), [listReviews]);
  const shownReviews = reviewRating === null ? listReviews : listReviews.filter(r => wholeRating(r.rating) === reviewRating);
  const closeAllReviews = () => { setShowAllReviews(false); setReviewTab('all'); setReviewSort('popular'); setReviewRating(null); setExpandedCommentsId(null); };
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
  // As on the album page: one panel in the card's shade, with boxes on it in
  // the page's shade.
  const pn = { ...colors, background: card.bg, card: card.chip, surface: card.chip };
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const artSize = Math.round(Math.min(windowWidth * 0.67, windowHeight * 0.3));
  const border    = page?.off ?? colors.border;
  const muted     = colors.subtext;

  const year = releaseDate.slice(0, 4);
  const length = formatDuration(song.durationMs);

  // One review, opened from the page or from the See all list. Leaving for a
  // profile closes the list first (router pushes don't land from inside a Modal).
  const detailModal = (
    <SongReviewDetailModal
      song={song}
      // Your own review reads live: a notification can open it before your
      // profile has loaded, and a stored copy would keep "…" and a "?" avatar.
      entry={openEntry && openEntry.userId === user?.id && ownEntry ? ownEntry : openEntry}
      isDark={isDark}
      colors={colors}
      card={page ? card : undefined}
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
        contentStyle: { backgroundColor: colors.background },
        headerShown: false,
      }} />
      <CoverStatusBar cover={page} />
      <CoverTopBar text={colors.text} chip={card.bg} onSend={() => setSending(true)} onAddToPlaylist={() => setAddingToPlaylist(true)} />
      {/* Keyed, so a link to another song while this is open starts at the top. */}
      <ScrollView key={params.id} style={{ backgroundColor: pn.background }} contentContainerStyle={s.container} showsVerticalScrollIndicator={false}>
        {/* Carries the colour on when the page is pulled down past its top. */}
        <View style={[s.heroOverscroll, { backgroundColor: colors.background }]} />
        <View style={[s.hero, { backgroundColor: colors.background }]}>
          {song.artworkUrl ? (
            <ExpoImage source={{ uri: song.artworkUrl }} style={[s.artwork, { width: artSize, height: artSize }]} contentFit="cover" cachePolicy="disk" transition={200} />
          ) : (
            <View style={[s.artwork, { width: artSize, height: artSize, backgroundColor: card.bg, alignItems: 'center', justifyContent: 'center' }]}>
              <FontAwesome name="music" size={48} color={colors.subtext} />
            </View>
          )}
          <Text style={[s.title, song.title.length > 26 && s.titleLong, { color: colors.text }]} numberOfLines={3}>{song.title}</Text>
          <Pressable
            disabled={!song.artist}
            style={{ alignSelf: 'flex-start' }}
            onPress={() => router.push({ pathname: '/artist-detail', params: artistId ? { id: artistId, name: song.artist } : { name: song.artist } })}>
            <Text style={[s.artist, { color: colors.subtext }]}>{song.artist}{year ? `, ${year}` : ''}{length ? ` · ${length}` : ''}</Text>
          </Pressable>
          <CoverScore
            ratings={allRatings}
            avg={community?.avg}
            count={community?.count ?? 0}
            minimum={SONG_MIN_RATINGS}
            noun="song"
            ready={statsReady && (reviews !== null || reviewsFailed)}
            colors={colors}
            color={accent}
          />
        </View>

        <View style={[s.panel, { backgroundColor: pn.background }]}>
        {/* ── You ──────────────────────────────────────────────────────── */}
        {/* Your logged listen (Edit changes it), then "Listen again" to log
            a new one. */}
        {mine ? (
          <>
            <View style={s.yours}>
              <View style={s.yoursHeader}>
                <View style={s.yoursTitle}>
                  <Text style={[s.sectionLabel, { color: colors.text }]} numberOfLines={1}>
                    {mine.reListenCount ? 'Latest listen' : mine.rating > 0 ? 'Your rating' : 'Your listen'}
                  </Text>
                  {mine.isFavorite && (
                    <View style={s.favTag}>
                      <Ionicons name="trophy" size={12} color={accent} />
                      <Text style={[s.favTagText, { color: accent }]}>Favourite</Text>
                    </View>
                  )}
                </View>
                <Text style={[s.yoursDate, { color: colors.subtext }]}>{formatListenDate(mine.lastListenedAt ?? mine.listenedAt)}</Text>
              </View>
              {mine.rating > 0 && <MyRating rating={mine.rating} color={accent} offColor={card.off} textColor={colors.text} />}
              <View style={s.yoursRow}>
                {mine.review ? (
                  <Pressable onPress={() => ownEntry && openReview(ownEntry)} style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}>
                    <Text style={[s.yoursReview, { color: colors.text }]} numberOfLines={3}><MentionText text={mine.review} onPress={goToUsername} color={accent} /></Text>
                  </Pressable>
                ) : (
                  <Text style={[s.yoursReview, { flex: 1, color: colors.subtext }]}>{mine.rating > 0 ? '' : 'No rating yet'}</Text>
                )}
                <Pressable
                  onPress={() => setEditing(true)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={mine.reListenCount ? 'Edit your latest listen' : 'Edit your listen'}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                  <Text style={[s.yoursAction, { color: colors.subtext }]}>Edit</Text>
                </Pressable>
              </View>
              {mine.review && ownTarget && (engagement.likeState(ownTarget).count > 0 || engagement.commentCount(ownTarget) > 0) ? (
                <Pressable
                  onPress={() => ownEntry && openReview(ownEntry, true)}
                  hitSlop={6}
                  style={({ pressed }) => [s.yoursEngagement, { opacity: pressed ? 0.6 : 1 }]}>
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
                  style={({ pressed }) => [s.yoursHistory, { backgroundColor: pn.surface, opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="repeat" size={12} color={accent} />
                  <Text style={[s.yoursHistoryText, { color: accent }]}>{mine.reListenCount + 1} listens · See history</Text>
                  <FontAwesome name="chevron-right" size={11} color={colors.subtext} style={{ marginLeft: 'auto' }} />
                </Pressable>
              )}
            </View>
            <Pressable
              onPress={() => setReListening(true)}
              style={({ pressed }) => [s.rateBtn, { backgroundColor: accent, marginTop: 20, opacity: pressed ? 0.8 : 1 }]}>
              <FontAwesome name="repeat" size={15} color={onAccent} />
              <Text style={[s.rateBtnText, { color: onAccent }]}>Listen again</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            onPress={() => setEditing(true)}
            style={({ pressed }) => [s.rateBtn, { backgroundColor: accent, opacity: pressed ? 0.8 : 1 }]}>
            <FontAwesome name="headphones" size={16} color={onAccent} />
            <Text style={[s.rateBtnText, { color: onAccent }]}>Rate & Review</Text>
          </Pressable>
        )}

        {/* ── Friends ──────────────────────────────────────────────────── */}
        {friends.length > 0 && (
          <View style={s.section}>
            <Text style={[s.sectionLabel, { color: colors.text, marginBottom: 12 }]}>Friends</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20, marginTop: -6 }}>
              <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 2 }}>
                {friends.map(f => {
                  const handle = handleOrName(f.username, f.displayName, f.userId);
                  return (
                    <Pressable
                      key={f.userId}
                      onPress={() => openReview(f)}
                      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, alignItems: 'center', gap: 6 })}>
                      <View style={{ position: 'relative' }}>
                        <ProRing who={f.userId} size={48} on={pn.background}>
                          <View style={[s.friendAvatar, { backgroundColor: avatarColor(f.username || f.userId) }]}>
                            {f.avatarUrl
                              ? <ExpoImage source={{ uri: f.avatarUrl }} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} contentFit="cover" cachePolicy="disk" />
                              : <Text style={s.friendAvatarText}>{(f.username || '?').slice(0, 2).toUpperCase()}</Text>}
                          </View>
                        </ProRing>
                        {f.rating > 0 && (
                          <View style={[s.friendRatingBadge, { backgroundColor: app.tint }]}>
                            <Text style={[s.friendRatingText, { color: app.onTint }]}>{f.rating}</Text>
                          </View>
                        )}
                        {!!f.review && (
                          <View style={[s.friendPenBadge, { backgroundColor: app.tint }]}>
                            <FontAwesome name="quote-left" size={7} color={app.onTint} />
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

        {/* ── Reviews ──────────────────────────────────────────────────── */}
        <View style={s.section}>
          <View style={s.sectionHeader}>
            <Text style={[s.sectionLabel, { color: colors.text }]}>Reviews</Text>
            {!!reviews?.length && (
              <Pressable onPress={() => setShowAllReviews(true)} hitSlop={12} accessibilityRole="button" accessibilityLabel="See all reviews">
                <Text style={[s.seeAll, { color: colors.subtext }]}>See all</Text>
              </Pressable>
            )}
          </View>
          {reviews === null && !reviewsFailed ? (
            <ActivityIndicator color={accent} style={{ marginVertical: 12 }} />
          ) : reviewsFailed ? (
            <Text style={[s.emptyText, { color: muted }]}>Couldn't load reviews. Try again in a moment.</Text>
          ) : reviews!.length === 0 ? (
            <Text style={[s.emptyText, { color: muted }]}>No reviews yet. Be the first!</Text>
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
                  colors={pn}
                  isDark={isDark}
                  textColor={colors.text}
                  dateColor={colors.subtext}
                  iconColor={muted}
                  coverAccent={page ? accent : undefined}
                />
              ))}
            </ScrollView>
          )}
        </View>

        {/* ── Album ────────────────────────────────────────────────────── */}
        {song.albumId && song.albumTitle ? (
          <View style={s.section}>
            <Text style={[s.sectionLabel, { color: colors.text, marginBottom: 12 }]}>From the album</Text>
            <Pressable
              style={({ pressed }) => [s.albumCard, { backgroundColor: pn.surface, opacity: pressed ? 0.7 : 1 }]}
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
                <Text style={[s.albumCardTitle, { color: colors.text }]} numberOfLines={1}>{song.albumTitle}</Text>
                <Text style={[s.albumCardSub, { color: colors.subtext }]} numberOfLines={1}>{song.artist}{year ? `, ${year}` : ''}</Text>
              </View>
              <FontAwesome name="chevron-right" size={13} color={muted} />
            </Pressable>
          </View>
        ) : null}
        </View>
      </ScrollView>

      <SongReviewModal
        song={editing || reListening ? song : null}
        reListen={reListening}
        isDark={isDark}
        colors={colors}
        offColor={page?.off}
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
        colors={sheet}
        sheetBg={page?.card}
        onClose={() => setSending(false)}
      />
      <AddToSongPlaylistSheet
        song={song}
        visible={addingToPlaylist}
        onClose={() => setAddingToPlaylist(false)}
        isDark={isDark}
        colors={sheet}
        sheetBg={page?.card}
      />
      {!showAllReviews && detailModal}

      {/* ── All reviews — same layout as the album page's ─────────────── */}
      <Modal visible={showAllReviews} animationType="slide" onRequestClose={closeAllReviews}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}>
          <View style={{ height: 52 }} />
          <SheetHeader title="Reviews" onClose={closeAllReviews} colors={colors} />
          <FilterTabs
            tabs={[{ key: 'all', label: 'All' }, { key: 'friends', label: 'Friends' }]}
            active={reviewTab}
            onChange={(k) => setReviewTab(k as ReviewTab)}
            colors={colors} />

          <ReviewSortBar
            sort={reviewSort}
            onSort={setReviewSort}
            rating={reviewRating}
            onRating={(n) => { setExpandedCommentsId(null); setReviewRating(n); }}
            available={ratingsInList}
            colors={colors}
            accent={accent}
            onAccent={onAccent}
          />

          {/* Virtualised so a song with hundreds of reviews opens instantly. */}
          <FlatList
            key={reviewRating ?? 'all'}
            data={shownReviews}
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
                {reviewRating !== null ? `${reviewTab === 'friends' ? 'None of your friends' : 'Nobody'} gave this a ${reviewRating}.` : reviewTab === 'friends' ? 'None of your friends have reviewed this song.' : 'No reviews yet.'}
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
                textColor={colors.text}
                dateColor={colors.subtext}
                  iconColor={muted}
                  coverAccent={page ? accent : undefined}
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
  container: { flexGrow: 1 },
  panel: { flexGrow: 1, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 24, paddingBottom: 48 },
  // Runs on under the panel's rounded top corners.
  hero: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 6, paddingBottom: 52, marginBottom: -28 },
  heroOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },
  artwork: { borderRadius: 14 },
  title: { alignSelf: 'stretch', marginTop: 24, fontSize: 32, lineHeight: 36, fontWeight: '900', letterSpacing: -1.2 },
  titleLong: { fontSize: 25, lineHeight: 29, letterSpacing: -0.8 },
  artist: { marginTop: 4, fontSize: 16, fontWeight: '600' },

  albumCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18 },
  albumCardArt: { width: 58, height: 58, borderRadius: 8 },
  albumCardTitle: { fontSize: 16, fontWeight: '700' },
  albumCardSub: { fontSize: 13 },

  rateBtn: { width: '100%', height: 46, borderRadius: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  rateBtnText: { fontSize: 15, fontWeight: '800' },
  yours: { gap: 12 },
  yoursHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  yoursTitle: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  yoursDate: { fontSize: 13 },
  yoursRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  yoursReview: { fontSize: 15, fontWeight: '500', lineHeight: 21 },
  yoursAction: { fontSize: 14, fontWeight: '700', lineHeight: 21 },
  yoursEngagement: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  yoursHistory: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12 },
  yoursHistoryText: { fontSize: 13, fontWeight: '600' },
  favTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  favTagText: { fontSize: 12, fontWeight: '600' },

  section: { marginTop: 32 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  sectionLabel: { fontSize: 17, fontWeight: '800', letterSpacing: -0.3 },
  seeAll: { fontSize: 14, fontWeight: '700' },
  friendAvatar:       { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  friendAvatarText:   { color: '#fff', fontSize: 15, fontWeight: '700' },
  friendUsername:     { fontSize: 11, maxWidth: 56, textAlign: 'center' },
  friendRatingBadge:  { position: 'absolute', bottom: -2, left: -4, backgroundColor: ACCENT, borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  friendRatingText:   { color: '#1A0F0A', fontSize: 9, fontWeight: '700' },
  friendPenBadge:     { position: 'absolute', bottom: -2, left: 16, width: 16, height: 16, borderRadius: 8, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  emptyText: { fontSize: 14 },

  avatar: { width: 28, height: 28, borderRadius: 14 },
  avatarLetter: { color: '#fff', fontSize: 12, fontWeight: '700' },
  reviewHandle: { color: ACCENT, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  reviewDate: { fontSize: 12 },

  // Full width, so the row of cards runs off the edge of the screen.
  tileRow: { marginHorizontal: -20 },
  tileRowContent: { paddingHorizontal: 20, gap: 10, alignItems: 'stretch' },
  tile: { width: 236, borderRadius: 18, padding: 14, gap: 8 },
  tileHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  tileText: { fontSize: 14, lineHeight: 20 },
  tileBody: { gap: 8, flexGrow: 1 },
  tileFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tileFooterRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tileCountBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  tileCountText: { fontSize: 12, fontWeight: '600' },

  allList: { paddingTop: 12, paddingBottom: 40, paddingHorizontal: 16 },
});
