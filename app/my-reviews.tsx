import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  TextInput,
  Modal,
  Platform,
  SafeAreaView,
  KeyboardAvoidingView,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams, useFocusEffect, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useEffect, useMemo, useCallback, useRef, memo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { type ColorsShape, VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { handleOrName } from '@/lib/userHandle';
import { parseReviewTargetId, parseSongReviewTargetId } from '@/lib/reviewTargets';
import { SortBar, SortSheet, applySort, SortKey, COMMUNITY_SORTS, DURATION_SORTS } from '@/components/SortSheet';
import { primaryGenre } from '@/lib/genres';
import { useLibraryFilters } from '@/hooks/useLibraryFilters';
import { fetchCommunityStats, communityStatsKey, CommunityStats } from '@/lib/communityStats';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { fetchAllRows, fetchAllRowsIn } from '@/lib/supabaseQuery';
import { ReviewComment, CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { MentionText } from '@/components/MentionText';
import { reportContent } from '@/lib/reports';
import { ProBadge } from '@/components/ProBadge';
import { ReviewTrackRatings } from '@/components/ReviewTrackRatings';
import { SongReviewsTab } from '@/components/SongReviewsTab';
import { SongReviewCard } from '@/components/SongReviewCard';
import {
  SONG_REVIEW_COLUMNS,
  SONG_RE_LISTEN_COLUMNS,
  applySongReListens,
  rowToSongReListen,
  rowToSongReview,
  type SongReview,
} from '@/lib/songReviews';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { ReviewCard as ReviewShareCard, reviewCardImages, useOwnCardColors } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { ReviewShareButton } from '@/components/share/ReviewShareButton';

// ─── Volume badge (with number) ───────────────────────────────────────────────

const BAR_HEIGHTS = [3, 4, 5, 6, 7, 9, 11, 13, 15, 17];

function VolumeBadge({ rating, isDark, tint = '#D4A017' }: { rating: number; isDark?: boolean; tint?: string }) {
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={s.badge}>
      <FontAwesome name="volume-up" size={10} color={rating > 0 ? tint : inactive} />
      <VolumeBars rating={rating} activeColor={tint} inactiveColor={inactive} heights={BAR_HEIGHTS} barWidth={2.5} gap={1.5} />
      {rating > 0 && <Text style={[s.badgeNum, { color: tint }]}>{rating}</Text>}
    </View>
  );
}

// ─── Types ────────────────────────────────────────────────────────────────────

type LikeState    = { liked: boolean; count: number };
type LikedReview  = LoggedAlbum & {
  ownerId: string; username: string; handle: string; isPro?: boolean; avatarUrl?: string | null; likedAt: string; targetId: string;
  /** Set for a liked song review — the row then shows the song, and opens its song review card. */
  song?: SongReview;
};

// ─── Liked song reviews ───────────────────────────────────────────────────────

type LikedSongTarget = { ownerId: string; songKey: string; likedAt: string; targetId: string };

/**
 * The reviews behind liked song-review targets: each owner's latest log of
 * that song (any version) with their re-listens folded in, the same take the
 * Song page shows. Targets whose review is gone or now has no text are left out.
 */
async function fetchLikedSongReviews(likes: LikedSongTarget[]): Promise<{ like: LikedSongTarget; review: SongReview }[]> {
  if (likes.length === 0) return [];
  const byOwner = new Map<string, LikedSongTarget[]>();
  for (const l of likes) byOwner.set(l.ownerId, [...(byOwner.get(l.ownerId) ?? []), l]);
  const out: { like: LikedSongTarget; review: SongReview }[] = [];
  await Promise.all([...byOwner.entries()].map(async ([ownerId, targets]) => {
    const keys = [...new Set(targets.map(t => t.songKey))];
    const [rows, rlRows] = await Promise.all([
      fetchAllRowsIn<any>(keys, (chunk, from, to) => supabase
        .from('song_reviews')
        .select(`song_key, ${SONG_REVIEW_COLUMNS}`)
        .eq('user_id', ownerId)
        .in('song_key', chunk)
        .order('listened_at', { ascending: false })
        .range(from, to), 5),
      fetchAllRowsIn<any>(keys, (chunk, from, to) => supabase
        .from('song_re_listens')
        .select(SONG_RE_LISTEN_COLUMNS)
        .eq('user_id', ownerId)
        .in('song_key', chunk)
        .range(from, to), 5),
    ]);
    if (!rows) return;
    const reListens = (rlRows ?? []).map(rowToSongReListen);
    // Newest first, so the first row per key is their latest version.
    const latest = new Map<string, any>();
    for (const r of rows) if (!latest.has(r.song_key)) latest.set(r.song_key, r);
    for (const t of targets) {
      const row = latest.get(t.songKey);
      if (!row) continue;
      const [review] = applySongReListens([rowToSongReview(row)], reListens.filter(r => r.songKey === t.songKey));
      if (review.review) out.push({ like: t, review });
    }
  }));
  return out;
}

// ─── Review row ───────────────────────────────────────────────────────────────

const ReviewRow = memo(function ReviewRow({
  album,
  colors,
  isDark,
  onPress,
  likeCount = 0,
  isLiked = false,
  onLike,
  byUsername,
  byHandle,
  byUserIsPro,
  isSong = false,
}: {
  album: LoggedAlbum;
  colors: ColorsShape;
  isDark: boolean;
  onPress: (album: any) => void;
  likeCount?: number;
  isLiked?: boolean;
  onLike?: (album: any) => void;
  byUsername?: string;
  byHandle?: string;
  byUserIsPro?: boolean;
  /** A song review (Liked tab): "Song" in place of the album year. */
  isSong?: boolean;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => onPress(album)}
      style={({ pressed }) => [s.row, { opacity: pressed ? 0.7 : 1 }]}>
      {/* Thumbnail */}
      {album.artworkUrl ? (
        <ExpoImage source={{ uri: album.artworkUrl }} style={s.thumb} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[s.thumb, s.thumbFallback, { backgroundColor: album.coverColor }]}>
          <Text style={s.thumbInitial}>{album.title.charAt(0)}</Text>
        </View>
      )}

      {/* Text block */}
      <View style={s.info}>
        <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>
          {album.title}
        </Text>
        <Text style={[s.artist, { color: colors.subtext }]} numberOfLines={1}>
          {isSong ? <FontAwesome name="music" size={10} color={colors.subtext} /> : null}
          {isSong ? ` ${album.artist} · Song` : `${album.artist} · ${album.year}`}
        </Text>
        {byUsername ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={[s.byUser, { color: colors.tint }]} numberOfLines={1}>by {byHandle ?? `@${byUsername}`}</Text>
            {byUserIsPro && <ProBadge size="xs" />}
          </View>
        ) : null}
        <VolumeBadge rating={album.lastRating ?? album.rating} isDark={isDark} tint={colors.tint} />
        {album.isRelistened && (
          <FontAwesome name="repeat" size={9} color={colors.tint} style={{ marginTop: 2 }} />
        )}
        {album.dateLogged ? (
          <Text style={[s.dateListend, { color: colors.subtext }]}>
            Listend {new Date(album.dateLogged).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Text>
        ) : null}
        <Text style={[s.review, { color: isDark ? '#a07850' : '#7a5535' }]}>
          <MentionText text={album.lastReview ?? album.review ?? ''} onPress={(username) => navigateToProfile(username, router)} color={colors.tint} />
        </Text>

        {/* Like button (other's reviews) or read-only count (own reviews) */}
        {(onLike !== undefined || likeCount > 0) && (
          <View style={s.likeRow}>
            {onLike !== undefined ? (
              // Interactive — viewer can toggle like
              <Pressable onPress={() => onLike(album)} hitSlop={8} style={s.likeBtn}>
                <FontAwesome
                  name={isLiked ? 'heart' : 'heart-o'}
                  size={13}
                  color={isLiked ? colors.tint : '#7a5535'}
                />
                {likeCount > 0 && (
                  <Text style={[s.likeCount, { color: isLiked ? colors.tint : '#7a5535' }]}>
                    {likeCount}
                  </Text>
                )}
              </Pressable>
            ) : likeCount > 0 ? (
              // Read-only — own review, just show how many people liked it
              <View style={s.likeBtn}>
                <FontAwesome name="heart" size={13} color={colors.tint} />
                <Text style={[s.likeCount, { color: colors.tint }]}>{likeCount}</Text>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Pressable>
  );
});

// ─── Review detail modal ──────────────────────────────────────────────────────

// ─── Review detail modal ──────────────────────────────────────────────────────

function ReviewDetailModal({
  album,
  reviewId,
  isDark,
  colors,
  reviewerUsername,
  reviewerHandle,
  reviewerIsPro = false,
  reviewerAvatarUrl,
  likeState,
  onLike,
  onClose,
  onAlbumPress,
  onUsernamePress,
  onReport,
  canShare = false,
  reviewerId,
}: {
  album: LoggedAlbum;
  reviewId: string;
  isDark: boolean;
  colors: ColorsShape;
  reviewerUsername: string;
  reviewerHandle?: string;
  reviewerIsPro?: boolean;
  reviewerAvatarUrl?: string | null;
  likeState: LikeState;
  onLike?: () => void;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  onReport?: () => void;
  /** Your own review: show the share-card button. */
  canShare?: boolean;
  /**
   * Someone else's review: shows a share button credited to them (hidden for
   * private or blocked accounts) next to Report.
   */
  reviewerId?: string;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [shareOpen, setShareOpen] = useState(false);
  const shareColors = useOwnCardColors();
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [localComments,    setLocalComments]    = useState<ReviewComment[]>([]);
  const border = isDark ? '#2a1e14' : '#e5e5e5';
  const dateStr = album.dateLogged
    ? new Date(album.dateLogged).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  useEffect(() => {
    fetchReviewComments(reviewId).then(setLocalComments);
  }, [reviewId]);

  function handleAddComment(body: string, parentId?: string | null, commenterUsername?: string, replyToUsername?: string, avatarUrl?: string | null, commenterHandle?: string) {
    if (!user?.id) return;
    const tempId = `rev_${Date.now()}`;
    setLocalComments(prev => [...prev, {
      id: tempId,
      reviewId,
      userId: user.id,
      username: commenterUsername ?? reviewerUsername,
      handle:   commenterHandle ?? reviewerHandle ?? `@${reviewerUsername}`,
      avatarUrl: avatarUrl ?? null,
      body,
      parentCommentId: parentId ?? undefined,
      replyToUsername: replyToUsername ?? null,
      createdAt: 'just now',
    }]);
    insertReviewComment(reviewId, user.id, body, parentId ?? null).then(realId => {
      if (realId) {
        setLocalComments(prev => prev.map(item => item.id === tempId ? { ...item, id: realId } : item));
      }
    });
  }

  // RN's SafeAreaView is a no-op on Android, so add the nav bar on top.
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const keyboardPad = keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      {canShare && (
        <ShareCardSheet
          visible={shareOpen}
          onClose={() => setShareOpen(false)}
          kind="review"
          images={reviewCardImages(album)}
          renderCard={h => (
            <ReviewShareCard
              album={{ title: album.title, artist: album.artist, year: album.year || undefined, artworkUrl: album.artworkUrl }}
              rating={album.lastRating ?? album.rating}
              review={album.lastReview ?? album.review}
              colors={shareColors}
              handle={h} />
          )}
        />
      )}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardPad }}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={[mrd.header, { borderBottomColor: border }]}>
            <Pressable onPress={onClose} hitSlop={12}>
              <FontAwesome name="chevron-down" size={16} color={isDark ? '#A08060' : '#6B4C35'} />
            </Pressable>
            <Text style={[mrd.headerTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>Review</Text>
            {canShare ? (
              <Pressable onPress={() => setShareOpen(true)} hitSlop={12}>
                <ShareIcon size={19} color={colors.tint} />
              </Pressable>
            ) : reviewerId || onReport ? (
              <View style={mrd.headerActions}>
                {reviewerId && (
                  <ReviewShareButton
                    reviewerId={reviewerId}
                    album={{ title: album.title, artist: album.artist, year: album.year || undefined, artworkUrl: album.artworkUrl }}
                    rating={album.lastRating ?? album.rating}
                    review={album.lastReview ?? album.review}
                    color={colors.tint} />
                )}
                {onReport && (
                  <Pressable onPress={onReport} hitSlop={12}>
                    <FontAwesome name="flag-o" size={15} color={isDark ? '#A08060' : '#6B4C35'} />
                  </Pressable>
                )}
              </View>
            ) : (
              <View style={{ width: 24 }} />
            )}
          </View>

          <ScrollView
            contentContainerStyle={{ paddingBottom: 40 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            {/* Album row — tappable */}
            <Pressable
              onPress={onAlbumPress}
              style={({ pressed }) => [mrd.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
              {album.artworkUrl ? (
                <ExpoImage source={{ uri: album.artworkUrl }} style={mrd.art} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[mrd.art, { backgroundColor: album.coverColor, justifyContent: 'center', alignItems: 'center' }]}>
                  <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: 28, fontWeight: '700' }}>{album.title.charAt(0)}</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={[mrd.albumTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={2}>{album.title}</Text>
                <Text style={[mrd.albumArtist, { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={1}>
                  {album.artist} · {album.year}
                </Text>
                <View style={mrd.ratingRow}>
                  <VolumeBadge rating={album.lastRating ?? album.rating} isDark={isDark} tint={colors.tint} />
                </View>
              </View>
            </Pressable>

            {/* Author row */}
            <Pressable
              style={mrd.authorRow}
              onPress={() => onUsernamePress?.(reviewerUsername)}
              disabled={!onUsernamePress}>
              {reviewerAvatarUrl ? (
                <ExpoImage source={{ uri: reviewerAvatarUrl }} style={mrd.avatar} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[mrd.avatar, { backgroundColor: reviewerUsername === 'you' ? colors.tint : avatarColor(reviewerUsername) }]}>
                  <Text style={mrd.avatarLetter}>{(reviewerHandle ?? reviewerUsername).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
                </View>
              )}
              <View style={{ gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={mrd.username}>{reviewerHandle ?? `@${reviewerUsername}`}</Text>
                  {reviewerIsPro && <ProBadge size="xs" />}
                </View>
                {dateStr ? (
                  <Text style={[mrd.listenedDate, { color: isDark ? '#A08060' : '#6B4C35' }]}>
                    Listend {dateStr}
                  </Text>
                ) : null}
              </View>
            </Pressable>

            {/* Review text */}
            {(album.lastReview ?? album.review) ? (
              <Text style={[mrd.reviewText, { color: isDark ? '#A08060' : '#6B4C35' }]}>
                "<MentionText text={(album.lastReview ?? album.review)!} onPress={(username) => { onClose(); navigateToProfile(username, router); }} />"
              </Text>
            ) : (
              <Text style={[mrd.reviewText, { color: isDark ? '#4a3020' : '#C8B89A', fontStyle: 'italic' }]}>
                No written review.
              </Text>
            )}

            <ReviewTrackRatings
              userId={parseReviewTargetId(reviewId)?.userId}
              album={{ id: album.id, title: album.title, artist: album.artist }}
              isDark={isDark}
              colors={colors}
              onUsernamePress={(username) => { onClose(); navigateToProfile(username, router); }}
            />

            {/* Like + comments row */}
            <View style={[mrd.likeCommentRow, { borderColor: border }]}>
              {onLike ? (
                <Pressable onPress={onLike} hitSlop={8} style={mrd.likeBtn}>
                  <FontAwesome
                    name={likeState.liked ? 'heart' : 'heart-o'}
                    size={15}
                    color={likeState.liked ? colors.tint : (isDark ? '#A08060' : '#6B4C35')}
                  />
                  <Text style={[mrd.likeCount, { color: likeState.liked ? colors.tint : (isDark ? '#A08060' : '#6B4C35') }]}>
                    {likeState.count}
                  </Text>
                </Pressable>
              ) : (
                <View style={mrd.likeBtn}>
                  <FontAwesome name="heart" size={15} color={likeState.count > 0 ? colors.tint : (isDark ? '#3a2818' : '#ddd')} />
                  <Text style={[mrd.likeCount, { color: likeState.count > 0 ? colors.tint : (isDark ? '#3a2818' : '#bbb') }]}>
                    {likeState.count}
                  </Text>
                </View>
              )}
              <Pressable
                onPress={() => setCommentsExpanded(p => !p)}
                hitSlop={8}
                style={[mrd.commentsToggle, { borderColor: border, flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={commentsExpanded ? '#D4A017' : (isDark ? '#6B4C35' : '#A08060')}
                />
                <Text style={[mrd.commentsToggleText, { color: commentsExpanded ? '#D4A017' : (isDark ? '#6B4C35' : '#A08060') }]}>
                  {localComments.length === 0
                    ? 'No comments yet'
                    : `${localComments.length} comment${localComments.length !== 1 ? 's' : ''}`}
                </Text>
                <FontAwesome
                  name={commentsExpanded ? 'chevron-up' : 'chevron-down'}
                  size={10}
                  color={isDark ? '#6B4C35' : '#A08060'}
                  style={{ marginLeft: 'auto' }}
                />
              </Pressable>
            </View>

            {commentsExpanded && (
              <CommentsSection
                comments={localComments}
                isDark={isDark}
                colors={colors}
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

// ─── Screen ───────────────────────────────────────────────────────────────────

// A library big enough to need more pages than this isn't one we can render.
const MAX_LIBRARY_PAGES = 20;

const COVER_COLORS = ['#2d5a27','#7a4a2e','#1a3018','#d4a017','#7a3a1a','#8b1a1a','#1a5a5a','#4a2818'];

export default function MyReviewsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const { userId: paramUserId, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; proTheme?: string }>();
  const _themeKey = !paramUserId ? ownProTheme : (paramProTheme ?? 'default');
  // Memoised: themeToColors builds a fresh object every call, and a new colors
  // object on every render would defeat the memo on every row.
  const colors = useMemo(
    () => (((!paramUserId ? isPro : !!paramProTheme) && _themeKey !== 'default')
      ? themeToColors(getProTheme(_themeKey))
      : Colors[colorScheme ?? 'dark']),
    [paramUserId, paramProTheme, isPro, _themeKey, colorScheme],
  );
  const isDark = colors.isDark;
  const router = useRouter();
  const { loggedAlbums, updateDurations } = useAlbums();
  const { user } = useAuth();

  const viewingOther = paramUserId || null;
  const [activeTab, setActiveTab]         = useState<'reviews' | 'songs' | 'liked'>('reviews');
  const [cardSong, setCardSong]           = useState<SongReview | null>(null);
  const [query, setQuery]                 = useState('');
  const [searchOpen, setSearchOpen]       = useState(false);
  const searchInputRef = useRef<import('react-native').TextInput>(null);
  const [otherReviews, setOtherReviews]   = useState<LoggedAlbum[]>([]);
  const [likesMap, setLikesMap]           = useState<Map<string, LikeState>>(new Map());
  const [sortKey, setSortKey]             = useState<SortKey>('date_new');
  const [shuffled, setShuffled]           = useState<LoggedAlbum[] | null>(null);
  const [sheetOpen, setSheetOpen]         = useState(false);
  const [selectedReview, setSelectedReview] = useState<LoggedAlbum | null>(null);
  const [profileUsername, setProfileUsername] = useState('you');
  const [profileHandle,   setProfileHandle]   = useState('@you');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);

  const [likedReviews,  setLikedReviews]  = useState<LikedReview[]>([]);
  const [likedLikesMap, setLikedLikesMap] = useState<Map<string, LikeState>>(new Map());
  const [likedLoading,  setLikedLoading]  = useState(false);
  const [selectedLiked, setSelectedLiked] = useState<LikedReview | null>(null);
  const [likedFetchTick, setLikedFetchTick] = useState(0);
  const [queryLiked, setQueryLiked]         = useState('');
  const [searchOpenLiked, setSearchOpenLiked] = useState(false);
  const searchInputLikedRef = useRef<import('react-native').TextInput>(null);

  // Re-fetch liked reviews whenever this screen gains focus (covers the case
  // where the user liked a review on another screen and then navigated back)
  useFocusEffect(useCallback(() => {
    setLikedFetchTick(t => t + 1);
  }, []));
  // Fetch reviewer username for the modal
  useEffect(() => {
    const uid = viewingOther ?? user?.id;
    if (!uid) return;
    supabase
      .from('profiles')
      .select('username, display_name, avatar_url')
      .eq('id', uid)
      .single()
      .then(({ data }) => {
        if (data?.username) setProfileUsername(data.username);
        setProfileHandle(handleOrName(data?.username, (data as any)?.display_name, uid, 'You'));
        setProfileAvatarUrl(data?.avatar_url ?? null);
      });
  }, [viewingOther, user?.id]);

  // ── Load other user's reviews + like state ────────────────────────────────
  useEffect(() => {
    if (!viewingOther) return;

    async function loadReviewsAndLikes() {
      // 1. Fetch the reviews (+ latest re-listen rating/review per album, so a
      // re-listen-only review still surfaces even when the original log has none)
      // Paged: a single select stops at PostgREST's 1000-row cap, which a heavy
      // account passes on logs alone, and again on re-listens.
      const [data, reListenData] = await Promise.all([
        fetchAllRows<any>((from, to) => supabase
          .from('user_albums')
          .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at, duration_ms, is_relistened, genre_tags')
          .eq('user_id', viewingOther!)
          .order('listened_at', { ascending: false })
          .range(from, to), MAX_LIBRARY_PAGES),
        fetchAllRows<any>((from, to) => supabase
          .from('re_listens')
          .select('spotify_id, rating, review, listened_at')
          .eq('user_id', viewingOther!)
          .order('listened_at', { ascending: false })
          .range(from, to), MAX_LIBRARY_PAGES),
      ]);

      // null means the query failed — never write that back over real reviews.
      if (!data) return;

      const latestReListenRating = new Map<string, number>();
      const latestReListenReview = new Map<string, string>();
      const latestReListenDate   = new Map<string, string>();
      for (const r of (reListenData ?? []) as any[]) {
        if (!latestReListenDate.has(r.spotify_id) && r.listened_at) latestReListenDate.set(r.spotify_id, r.listened_at);
        if (!latestReListenRating.has(r.spotify_id) && r.rating) latestReListenRating.set(r.spotify_id, r.rating);
        if (!latestReListenReview.has(r.spotify_id) && r.review) latestReListenReview.set(r.spotify_id, r.review);
      }

      setOtherReviews(
        data
          .filter((a: any) => !!a.review || !!latestReListenReview.get(a.spotify_id))
          .map((a: any, i) => ({
            id:            a.spotify_id,
            title:         a.title      ?? '',
            artist:        a.artist     ?? '',
            year:          a.year       ?? 0,
            rating:        a.rating     ?? 0,
            review:        a.review     ?? undefined,
            dateLogged:    a.listened_at ?? new Date().toISOString(),
            artworkUrl:    a.artwork_url ?? undefined,
            coverColor:    COVER_COLORS[i % COVER_COLORS.length],
            durationMs:    a.duration_ms ?? undefined,
            genreTags:     a.genre_tags ?? [],
            isRelistened:  a.is_relistened ?? false,
            lastRating:    a.is_relistened ? latestReListenRating.get(a.spotify_id) : undefined,
            lastReview:    a.is_relistened ? latestReListenReview.get(a.spotify_id) : undefined,
            lastListenedAt: a.is_relistened ? latestReListenDate.get(a.spotify_id) : undefined,
          }))
      );

      // 2. Fetch all likes for this user's reviews (one query for counts + own state)
      const allLikes = await fetchAllRows<any>((from, to) => supabase
        .from('likes')
        .select('user_id, target_id')
        .eq('target_type', 'review')
        .eq('target_owner_id', viewingOther!)
        .range(from, to), MAX_LIBRARY_PAGES);

      const newMap = new Map<string, LikeState>();
      for (const like of (allLikes ?? []) as any[]) {
        const existing = newMap.get(like.target_id) ?? { liked: false, count: 0 };
        newMap.set(like.target_id, {
          count: existing.count + 1,
          liked: existing.liked || like.user_id === user?.id,
        });
      }
      setLikesMap(newMap);
    }

    loadReviewsAndLikes();
  }, [viewingOther, user?.id]);

  // ── Load like counts for own reviews (informational, no button) ───────────
  useEffect(() => {
    if (viewingOther || !user) return;

    supabase
      .from('likes')
      .select('target_id')
      .eq('target_type', 'review')
      .eq('target_owner_id', user.id)
      .then(({ data }) => {
        const newMap = new Map<string, LikeState>();
        for (const like of (data ?? []) as any[]) {
          const existing = newMap.get(like.target_id) ?? { liked: false, count: 0 };
          newMap.set(like.target_id, { count: existing.count + 1, liked: false });
        }
        setLikesMap(newMap);
      });
  }, [viewingOther, user?.id]);

  // ── Fetch liked reviews (own or other user) when liked tab is active ─────
  useEffect(() => {
    if (activeTab !== 'liked') return;
    const uid = viewingOther ?? user?.id;
    if (!uid) return;
    setLikedLoading(true);

    (async () => {
      const { data: likedRows } = await supabase
        .from('likes')
        .select('target_id, target_owner_id, created_at')
        .eq('user_id', uid)
        .eq('target_type', 'review')
        .order('created_at', { ascending: false });

      if (!likedRows || likedRows.length === 0) {
        setLikedReviews([]);
        setLikedLikesMap(new Map());
        setLikedLoading(false);
        return;
      }

      // Ids are either "{owner_uuid}_{spotify_id}" or, for a review written on a
      // re-listen, "relisten_{owner_uuid}_{spotify_id}_{listened_at}". Slicing at
      // 36 chars mangled the latter into a non-uuid owner, which 400'd the
      // profiles lookup below and emptied the whole tab.
      const parsed = (likedRows as any[])
        .map(r => {
          const t = parseReviewTargetId(r.target_id as string);
          return t ? { ownerId: t.userId, albumId: t.spotifyId, likedAt: r.created_at as string, targetId: t.targetId } : null;
        })
        .filter((p): p is { ownerId: string; albumId: string; likedAt: string; targetId: string } => p !== null);
      // Song reviews: `song_{owner_uuid}_{encoded song key}` (lib/reviewTargets).
      const songParsed = (likedRows as any[])
        .map(r => {
          const t = parseSongReviewTargetId(r.target_id as string);
          return t ? { ownerId: t.userId, songKey: t.songKey, likedAt: r.created_at as string, targetId: t.targetId } : null;
        })
        .filter((p): p is { ownerId: string; songKey: string; likedAt: string; targetId: string } => p !== null);
      if (parsed.length === 0 && songParsed.length === 0) {
        setLikedReviews([]);
        setLikedLikesMap(new Map());
        setLikedLoading(false);
        return;
      }

      // Group albumIds by ownerId to batch queries
      const byOwner = new Map<string, string[]>();
      for (const { ownerId, albumId } of parsed) {
        byOwner.set(ownerId, [...(byOwner.get(ownerId) ?? []), albumId]);
      }

      const ownerIds = [...new Set([...byOwner.keys(), ...songParsed.map(p => p.ownerId)])];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, display_name, is_pro, avatar_url')
        .in('id', ownerIds);
      const usernameById = new Map<string, string>(
        (profiles ?? []).map((p: any) => [p.id as string, (p.username ?? '') as string])
      );
      const handleById = new Map<string, string>(
        (profiles ?? []).map((p: any) => [p.id as string, handleOrName(p.username, p.display_name, p.id)])
      );
      const isProById = new Map<string, boolean>(
        (profiles ?? []).map((p: any) => [p.id as string, !!(p.is_pro)])
      );
      const avatarById = new Map<string, string | null>(
        (profiles ?? []).map((p: any) => [p.id as string, (p.avatar_url ?? null) as string | null])
      );

      const allReviews: LikedReview[] = [];
      for (const [ownerId, albumIds] of byOwner.entries()) {
        const [{ data }, { data: reListenData }] = await Promise.all([
          supabase
            .from('user_albums')
            .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at, is_relistened')
            .eq('user_id', ownerId)
            .in('spotify_id', albumIds),
          supabase
            .from('re_listens')
            .select('spotify_id, rating, review, listened_at')
            .eq('user_id', ownerId)
            .in('spotify_id', albumIds)
            .order('listened_at', { ascending: false }),
        ]);
        if (!data) continue;

        const latestReListenRating = new Map<string, number>();
        const latestReListenReview = new Map<string, string>();
        const latestReListenDate   = new Map<string, string>();
        for (const r of (reListenData ?? []) as any[]) {
          if (!latestReListenDate.has(r.spotify_id) && r.listened_at) latestReListenDate.set(r.spotify_id, r.listened_at);
          if (!latestReListenRating.has(r.spotify_id) && r.rating) latestReListenRating.set(r.spotify_id, r.rating);
          if (!latestReListenReview.has(r.spotify_id) && r.review) latestReListenReview.set(r.spotify_id, r.review);
        }

        for (const a of (data as any[]).filter(a => !!a.review || !!latestReListenReview.get(a.spotify_id))) {
          const likedEntry = parsed.find(p => p.ownerId === ownerId && p.albumId === a.spotify_id);
          allReviews.push({
            id:         a.spotify_id,
            title:      a.title      ?? '',
            artist:     a.artist     ?? '',
            year:       a.year       ?? 0,
            rating:     a.rating     ?? 0,
            review:     a.review     ?? undefined,
            dateLogged: a.listened_at ?? undefined,
            artworkUrl: a.artwork_url ?? undefined,
            coverColor: COVER_COLORS[allReviews.length % COVER_COLORS.length],
            isRelistened:   a.is_relistened ?? false,
            lastRating:     a.is_relistened ? latestReListenRating.get(a.spotify_id) : undefined,
            lastReview:     a.is_relistened ? latestReListenReview.get(a.spotify_id) : undefined,
            lastListenedAt: a.is_relistened ? latestReListenDate.get(a.spotify_id) : undefined,
            ownerId,
            username:   usernameById.get(ownerId) ?? '',
            handle:     handleById.get(ownerId) ?? 'User',
            isPro:      isProById.get(ownerId) ?? false,
            avatarUrl:  avatarById.get(ownerId) ?? null,
            likedAt:    likedEntry?.likedAt ?? '',
            // The real liked id — never re-compose it, a re-listen's differs.
            targetId:   likedEntry?.targetId ?? `${ownerId}_${a.spotify_id}`,
          });
        }
      }
      // Liked song reviews. Separate from the albums above so a failure here
      // only drops the songs, never the whole tab.
      try {
        const songs = await fetchLikedSongReviews(songParsed);
        for (const { like, review } of songs) {
          allReviews.push({
            id:           like.targetId,
            title:        review.title,
            artist:       review.artist,
            year:         0,
            rating:       review.rating,
            review:       review.review,
            dateLogged:   review.lastListenedAt ?? review.listenedAt,
            artworkUrl:   review.artworkUrl,
            coverColor:   COVER_COLORS[allReviews.length % COVER_COLORS.length],
            isRelistened: !!review.reListenCount,
            ownerId:      like.ownerId,
            username:     usernameById.get(like.ownerId) ?? '',
            handle:       handleById.get(like.ownerId) ?? 'User',
            isPro:        isProById.get(like.ownerId) ?? false,
            avatarUrl:    avatarById.get(like.ownerId) ?? null,
            likedAt:      like.likedAt,
            targetId:     like.targetId,
            song:         review,
          } as LikedReview);
        }
      } catch (e) {
        console.warn('[my-reviews] liked song reviews failed:', e);
      }
      allReviews.sort((a, b) => b.likedAt.localeCompare(a.likedAt));

      // Fetch like counts for all these reviews
      const likedMap = new Map<string, LikeState>();
      for (const ownerId of ownerIds) {
        const { data: lks } = await supabase
          .from('likes')
          .select('user_id, target_id')
          .eq('target_type', 'review')
          .eq('target_owner_id', ownerId);
        for (const lk of (lks ?? []) as any[]) {
          const ex = likedMap.get(lk.target_id) ?? { liked: false, count: 0 };
          likedMap.set(lk.target_id, {
            count: ex.count + 1,
            liked: ex.liked || lk.user_id === user?.id,
          });
        }
      }

      setLikedReviews(allReviews);
      setLikedLikesMap(likedMap);
      setLikedLoading(false);
    })();
  }, [activeTab, viewingOther, user?.id, likedFetchTick]);

  // ── Unlike a review from the liked tab (own user) ─────────────────────────
  const handleUnlikeLikedReview = useCallback(async function (review: LikedReview) {
    if (!user) return;
    const targetId = review.targetId;
    setLikedReviews(prev => prev.filter(r => !(r.ownerId === review.ownerId && r.id === review.id)));
    setSelectedLiked(null);
    setLikedLikesMap(prev => {
      const m = new Map(prev);
      const ex = m.get(targetId) ?? { liked: true, count: 1 };
      m.set(targetId, { liked: false, count: Math.max(0, ex.count - 1) });
      return m;
    });
    await supabase.from('likes').delete()
      .eq('user_id', user.id)
      .eq('target_type', 'review')
      .eq('target_id', targetId);
  // Only reads `user`; everything else goes through a setState updater.
  }, [user]);

  // ── Toggle like on a review in another user's liked-reviews tab ───────────
  const handleToggleLikedReviewLike = useCallback(async function (review: LikedReview) {
    if (!user) return;
    const targetId = review.targetId;
    const current  = likedLikesMap.get(targetId) ?? { liked: false, count: 0 };
    setLikedLikesMap(prev => {
      const m = new Map(prev);
      m.set(targetId, { liked: !current.liked, count: Math.max(0, current.liked ? current.count - 1 : current.count + 1) });
      return m;
    });
    if (current.liked) {
      await supabase.from('likes').delete()
        .eq('user_id', user.id)
        .eq('target_type', 'review')
        .eq('target_id', targetId);
    } else {
      await supabase.from('likes').insert({
        user_id: user.id, target_type: 'review',
        target_id: targetId, target_owner_id: review.ownerId,
      });
    }
  // likedLikesMap is read directly for the optimistic update, so it has to be a
  // dep — it only changes when the rows need re-rendering anyway, not on typing.
  }, [user, likedLikesMap]);

  // ── Toggle like on another user's review ─────────────────────────────────
  const handleToggleLike = useCallback(async function (album: LoggedAlbum) {
    if (!user || !viewingOther) return;
    const targetId = `${viewingOther}_${album.id}`;
    const current  = likesMap.get(targetId) ?? { liked: false, count: 0 };

    // Optimistic update
    const updated = new Map(likesMap);
    updated.set(targetId, {
      liked: !current.liked,
      count: Math.max(0, current.liked ? current.count - 1 : current.count + 1),
    });
    setLikesMap(updated);

    if (current.liked) {
      // Unlike
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('user_id',     user.id)
        .eq('target_type', 'review')
        .eq('target_id',   targetId);
      if (error) {
        console.error('[Reviews] unlike error:', error.message);
        setLikesMap(new Map(likesMap)); // revert
      }
    } else {
      // Like
      const { error } = await supabase
        .from('likes')
        .insert({
          user_id:         user.id,
          target_type:     'review',
          target_id:       targetId,
          target_owner_id: viewingOther,
        });
      if (error) {
        console.error('[Reviews] like error:', error.message);
        setLikesMap(new Map(likesMap)); // revert
      } else {
        // Notify the review owner
        supabase.from('notifications').insert({
          user_id:   viewingOther,  // recipient = review owner (user B)
          type:      'like_review',
          actor_id:  user.id,       // sender   = liker        (user A)
          target_id: targetId,      // {reviewOwner_id}_{albumId} — for deep-link
        }).then(({ error: notifErr }) => {
          if (notifErr) {
            console.error('[Reviews] notification insert error:', notifErr.message, notifErr.code, notifErr.details);
          } else {
            console.log('[Reviews] notification inserted — user_id (owner):', viewingOther, 'actor_id (liker):', user.id);
          }
        });
      }
    }
  // Same here: likesMap is read directly for the optimistic update and revert.
  }, [user, viewingOther, likesMap]);

  // ── Data ──────────────────────────────────────────────────────────────────
  // Memoised: the own-user branch builds a new array every call, so without this
  // every memo below it re-runs on every render — including each keystroke.
  const sourceReviews = useMemo(
    () => (viewingOther ? otherReviews : loggedAlbums.filter((a) => !!(a.lastReview ?? a.review))),
    [viewingOther, otherReviews, loggedAlbums],
  );

  // ── Community stats (avg rating + popularity) — same source as My Listend ──
  const [communityStatsMap, setCommunityStatsMap] = useState<Map<string, CommunityStats>>(new Map());

  // Loaded lazily — see COMMUNITY_SORTS. Keyed on list length so a list that
  // grows while the screen is open re-asks, without looping on every render.
  const statsForCount = useRef(-1);
  useEffect(() => {
    if (!COMMUNITY_SORTS.has(sortKey)) return;
    if (sourceReviews.length === 0 || statsForCount.current === sourceReviews.length) return;
    statsForCount.current = sourceReviews.length;
    fetchCommunityStats(sourceReviews)
      .then(setCommunityStatsMap)
      .catch(() => { statsForCount.current = -1; });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, sourceReviews.length]);

  // Durations for any reviewed album that doesn't have one yet — also lazy, and
  // batched both ways: the endpoint rejects a whole library's worth of ids in
  // one query, and applying them one at a time re-rendered the list per album.
  const durationsForCount = useRef(-1);
  useEffect(() => {
    if (!DURATION_SORTS.has(sortKey)) return;
    const missing = sourceReviews.filter(a => !a.durationMs).map(a => a.id);
    if (missing.length === 0 || durationsForCount.current === missing.length) return;
    durationsForCount.current = missing.length;

    let cancelled = false;
    (async () => {
      const found = await fetchAlbumDurations(missing, () => cancelled);
      if (cancelled || Object.keys(found).length === 0) return;

      if (viewingOther) {
        setOtherReviews(prev => prev.map(a => (found[a.id] ? { ...a, durationMs: found[a.id] } : a)));
      } else {
        updateDurations(found);
      }
    })();

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortKey, sourceReviews.length, viewingOther]);

  // Sorting is kept out of the search memo so typing doesn't re-sort — and
  // re-key — every review on every keystroke.
  const sortedReviews = useMemo(() => {
    if (shuffled) return shuffled;
    const enriched = communityStatsMap.size === 0 ? sourceReviews : sourceReviews.map(a => {
      const stats = communityStatsMap.get(communityStatsKey(a.title, a.artist));
      return stats ? { ...a, communityAvgRating: stats.avg, communityRatingCount: stats.count } : a;
    });
    return applySort(enriched, sortKey);
  }, [sourceReviews, sortKey, shuffled, communityStatsMap]);

  const { filters, filtered: filteredReviews, label: filterLabel, filterActive } =
    useLibraryFilters(sourceReviews, sortedReviews, primaryGenre);

  const reviewed = useMemo(() => {
    if (!query.trim()) return filteredReviews;
    const q = query.toLowerCase();
    return filteredReviews.filter(a =>
      a.title.toLowerCase().includes(q) || a.artist.toLowerCase().includes(q)
    );
  }, [filteredReviews, query]);

  function handleSelectSort(key: SortKey) {
    if (key === 'shuffle') {
      setShuffled([...sourceReviews].sort(() => Math.random() - 0.5));
    } else {
      setShuffled(null);
    }
    setSortKey(key);
  }

  // Build the target_id prefix used for likes map lookups
  const ownerId = viewingOther ?? user?.id ?? '';

  // Both lists render through stable callbacks so the memo on ReviewRow can
  // actually skip: an inline renderItem rebuilds every row's onPress/onLike on
  // every render, which makes the memo compare unequal and do nothing.
  const renderReviewRow = useCallback(({ item }: { item: LoggedAlbum }) => {
    const likeState = likesMap.get(`${ownerId}_${item.id}`) ?? { liked: false, count: 0 };
    return (
      <ReviewRow
        album={item}
        colors={colors}
        isDark={isDark}
        onPress={setSelectedReview}
        likeCount={likeState.count}
        isLiked={likeState.liked}
        onLike={viewingOther ? handleToggleLike : undefined}
      />
    );
  }, [likesMap, ownerId, colors, isDark, viewingOther, handleToggleLike]);

  // Song reviews open their own card (likes + comments live there); albums
  // keep the album review modal.
  const [likedSongCard, setLikedSongCard] = useState<LikedReview | null>(null);
  const openLikedReview = useCallback((item: LikedReview) => {
    if (item.song) setLikedSongCard(item); else setSelectedLiked(item);
  }, []);
  // The card likes/unlikes on its own — re-read that one review's likes after,
  // without reloading the list (and losing the scroll position).
  const closeLikedSongCard = useCallback(() => {
    const item = likedSongCard;
    setLikedSongCard(null);
    if (!item || !user) return;
    supabase.from('likes').select('user_id').eq('target_type', 'review').eq('target_id', item.targetId)
      .then(({ data, error }) => {
        if (error || !data) return;
        const liked = data.some((l: any) => l.user_id === user.id);
        setLikedLikesMap(prev => new Map(prev).set(item.targetId, { liked, count: data.length }));
        if (!liked && !viewingOther) setLikedReviews(prev => prev.filter(r => r.targetId !== item.targetId));
      });
  }, [likedSongCard, user, viewingOther]);

  const displayLikedReviews = useMemo(() => {
    const q = queryLiked.trim().toLowerCase();
    if (!q) return likedReviews;
    return likedReviews.filter(r =>
      r.title.toLowerCase().includes(q) || r.artist.toLowerCase().includes(q)
    );
  }, [likedReviews, queryLiked]);

  const renderLikedRow = useCallback(({ item }: { item: LikedReview }) => {
    // By the real liked id — a re-listen's or a song's isn't `{owner}_{album}`.
    const likeState = likedLikesMap.get(item.targetId) ?? { liked: false, count: 0 };
    return (
      <ReviewRow
        album={item}
        colors={colors}
        isDark={isDark}
        byUsername={item.username}
        byHandle={item.handle}
        byUserIsPro={item.isPro}
        isSong={!!item.song}
        onPress={openLikedReview}
        likeCount={likeState.count}
        isLiked={likeState.liked}
        onLike={!viewingOther ? handleUnlikeLikedReview : handleToggleLikedReviewLike}
      />
    );
  }, [likedLikesMap, colors, isDark, viewingOther, handleUnlikeLikedReview, handleToggleLikedReviewLike, openLikedReview]);

  const isDarkBorder = isDark ? '#2e2018' : '#e8e8e8';

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />

      {/* ── Tab bar ──────────────────────────────────────────────────────── */}
      <View style={[s.tabRow, { borderBottomColor: isDarkBorder }]}>
        <Pressable onPress={() => setActiveTab('reviews')} style={[s.tab, activeTab === 'reviews' && [s.tabActive, { borderBottomColor: colors.tint }]]}>
          <Text style={[s.tabText, { color: activeTab === 'reviews' ? colors.tint : '#a07850' }]}>Albums</Text>
        </Pressable>
        <Pressable onPress={() => setActiveTab('songs')} style={[s.tab, activeTab === 'songs' && [s.tabActive, { borderBottomColor: colors.tint }]]}>
          <Text style={[s.tabText, { color: activeTab === 'songs' ? colors.tint : '#a07850' }]}>Songs</Text>
        </Pressable>
        <Pressable onPress={() => setActiveTab('liked')} style={[s.tab, activeTab === 'liked' && [s.tabActive, { borderBottomColor: colors.tint }]]}>
          <Text style={[s.tabText, { color: activeTab === 'liked' ? colors.tint : '#a07850' }]}>Liked</Text>
        </Pressable>
        {activeTab === 'liked' && (
          <Pressable
            onPress={() => {
              const next = !searchOpenLiked;
              setSearchOpenLiked(next);
              if (!next) setQueryLiked('');
              else setTimeout(() => searchInputLikedRef.current?.focus(), 50);
            }}
            hitSlop={8}
            style={[s.searchToggleTab, searchOpenLiked && { backgroundColor: colors.tint, borderRadius: 6 }]}>
            <FontAwesome name="search" size={13} color={searchOpenLiked ? '#fff' : colors.tint} />
          </Pressable>
        )}
      </View>

      {/* ── Reviews tab ──────────────────────────────────────────────────── */}
      {activeTab === 'reviews' && (
        <>
          <SortBar
            sortKey={sortKey}
            count={filteredReviews.length}
            noun={filterLabel ? `${filterLabel} reviews` : 'reviews'}
            isDark={isDark}
            onPress={() => setSheetOpen(true)}
            onSearchPress={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) setQuery('');
              else setTimeout(() => searchInputRef.current?.focus(), 50);
            }}
            searchActive={searchOpen}
            filterActive={filterActive}
            tint={colors.tint}
            bg={colors.background}
            surface={colors.surface}
            border={colors.border}
            subtext={colors.subtext}
            labelColor={colors.text}
          />
          {searchOpen && (
            <View style={[s.searchBar, { borderBottomColor: isDark ? '#2e2018' : '#e8e8e8' }]}>
              <FontAwesome name="search" size={14} color={colors.subtext} />
              <TextInput
                ref={searchInputRef}
                style={[s.searchInput, { color: colors.text }]}
                value={query}
                onChangeText={setQuery}
                placeholder="Search reviews…"
                placeholderTextColor={colors.subtext}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
                clearButtonMode="while-editing"
              />
            </View>
          )}
          <FlatList
            data={reviewed}
            keyExtractor={(item) => item.id}
            style={{ flex: 1 }}
            contentContainerStyle={s.listContent}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => (
              <View style={[s.separator, { backgroundColor: isDark ? '#2e2018' : '#ebebeb' }]} />
            )}
            ListEmptyComponent={() => (
              <View style={s.empty}>
                <Text style={[s.emptyTitle, { color: colors.text }]}>
                  {query.trim()
                    ? `No ${filterLabel ? `${filterLabel} ` : ''}reviews matching "${query}"`
                    : 'No reviews yet'}
                </Text>
                {!query.trim() && (
                  <Text style={[s.emptySubtext, { color: colors.subtext }]}>
                    Log an album and write your thoughts on it.
                  </Text>
                )}
              </View>
            )}
            renderItem={renderReviewRow}
          />
          <SortSheet
            visible={sheetOpen}
            activeKey={sortKey}
            onSelect={handleSelectSort}
            onClose={() => setSheetOpen(false)}
            isDark={isDark}
            tint={colors.tint}
            filters={filters}
          />
        </>
      )}

      {/* ── Song reviews tab ─────────────────────────────────────────────── */}
      {activeTab === 'songs' && (
        <SongReviewsTab
          viewingUserId={viewingOther}
          colors={colors}
          isDark={isDark}
          onOpen={setCardSong}
        />
      )}
      <SongReviewCard
        userId={viewingOther ?? user?.id}
        review={cardSong}
        onClose={() => setCardSong(null)}
        isDark={isDark}
        colors={colors}
      />

      <SongReviewCard
        userId={likedSongCard?.ownerId}
        review={likedSongCard?.song ?? null}
        onClose={closeLikedSongCard}
        isDark={isDark}
        colors={colors}
      />

      {/* ── Liked Reviews tab ────────────────────────────────────────────── */}
      {activeTab === 'liked' && searchOpenLiked && (
        <View style={[s.searchBar, { borderBottomColor: isDarkBorder }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputLikedRef}
            style={[s.searchInput, { color: colors.text }]}
            value={queryLiked}
            onChangeText={setQueryLiked}
            placeholder="Search liked reviews…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      {activeTab === 'liked' && (
        likedLoading ? (
          <View style={s.likedLoading}>
            <ActivityIndicator color="#D4A017" size="large" />
          </View>
        ) : (
          <FlatList
            data={displayLikedReviews}
            keyExtractor={(item) => `${item.ownerId}_${item.id}`}
            style={{ flex: 1 }}
            contentContainerStyle={s.listContent}
            showsVerticalScrollIndicator={false}
            ItemSeparatorComponent={() => (
              <View style={[s.separator, { backgroundColor: isDark ? '#2e2018' : '#ebebeb' }]} />
            )}
            ListEmptyComponent={() => (
              <View style={s.empty}>
                <Text style={[s.emptyTitle, { color: colors.text }]}>
                  {queryLiked.trim() ? `No reviews matching "${queryLiked}"` : 'No liked reviews'}
                </Text>
                {!queryLiked.trim() && (
                  <Text style={[s.emptySubtext, { color: colors.subtext }]}>
                    {viewingOther ? 'This user has not liked any reviews yet.' : 'Like reviews from other users to find them here.'}
                  </Text>
                )}
              </View>
            )}
            renderItem={renderLikedRow}
          />
        )
      )}

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      {selectedReview && (() => {
        const targetId  = `${ownerId}_${selectedReview.id}`;
        const likeState = likesMap.get(targetId) ?? { liked: false, count: 0 };
        return (
          <ReviewDetailModal
            album={selectedReview}
            reviewId={targetId}
            isDark={isDark}
            colors={colors}
            reviewerUsername={profileUsername}
            reviewerHandle={profileHandle}
            reviewerAvatarUrl={profileAvatarUrl}
            likeState={likeState}
            onLike={viewingOther ? () => handleToggleLike(selectedReview) : undefined}
            canShare={!viewingOther}
            reviewerId={viewingOther ? ownerId : undefined}
            onClose={() => setSelectedReview(null)}
            onAlbumPress={() => {
              const a = selectedReview;
              setSelectedReview(null);
              router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year ?? ''), artworkUrl: a.artworkUrl ?? '' } });
            }}
            onUsernamePress={viewingOther ? (username) => { setSelectedReview(null); navigateToProfile(username, router); } : undefined}
            onReport={viewingOther ? () => reportContent({
              contentType: 'review',
              contentId: `${ownerId}_${selectedReview.id}`,
              reportedUser: ownerId,
              label: 'review',
            }) : undefined}
          />
        );
      })()}

      {selectedLiked && (() => {
        const targetId  = `${selectedLiked.ownerId}_${selectedLiked.id}`;
        const likeState = likedLikesMap.get(selectedLiked.targetId) ?? { liked: false, count: 0 };
        return (
          <ReviewDetailModal
            album={selectedLiked}
            reviewId={targetId}
            isDark={isDark}
            colors={colors}
            reviewerUsername={selectedLiked.username}
            reviewerHandle={selectedLiked.handle}
            reviewerIsPro={selectedLiked.isPro}
            reviewerAvatarUrl={selectedLiked.avatarUrl}
            likeState={likeState}
            onLike={!viewingOther
              ? () => handleUnlikeLikedReview(selectedLiked)
              : () => handleToggleLikedReviewLike(selectedLiked)
            }
            reviewerId={selectedLiked.ownerId}
            onClose={() => setSelectedLiked(null)}
            onAlbumPress={() => {
              const a = selectedLiked;
              setSelectedLiked(null);
              router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year ?? ''), artworkUrl: a.artworkUrl ?? '' } });
            }}
            onUsernamePress={(username) => { setSelectedLiked(null); navigateToProfile(username, router); }}
            onReport={selectedLiked.ownerId !== user?.id ? () => reportContent({
              contentType: 'review',
              contentId: `${selectedLiked.ownerId}_${selectedLiked.id}`,
              reportedUser: selectedLiked.ownerId,
              label: 'review',
            }) : undefined}
          />
        );
      })()}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  container:   { flex: 1 },
  listContent: { paddingVertical: 8, paddingBottom: 48 },

  // Tab bar
  tabRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: {
    flex: 1, paddingVertical: 12, alignItems: 'center',
    borderBottomWidth: 2, borderBottomColor: 'transparent',
  },
  tabActive:   { borderBottomColor: '#D4A017' },
  tabText:     { fontSize: 14, fontWeight: '600' },
  searchToggleTab: {
    flex: 0, paddingHorizontal: 14, paddingVertical: 12,
    alignItems: 'center', justifyContent: 'center',
    borderBottomWidth: 2, borderBottomColor: 'transparent',
  },
  likedLoading:{ flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Tab bar
  tabRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tab: {
    flex: 1, paddingVertical: 12, alignItems: 'center',
    borderBottomWidth: 2, borderBottomColor: 'transparent',
  },
  tabActive:   { borderBottomColor: '#D4A017' },
  tabText:     { fontSize: 14, fontWeight: '600' },
  likedLoading:{ flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Row
  row:       { flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 16, gap: 14 },
  separator: { height: StyleSheet.hairlineWidth, marginLeft: 94 },

  // Thumbnail
  thumb:         { width: 64, height: 64, borderRadius: 6, flexShrink: 0 },
  thumbFallback: { justifyContent: 'center', alignItems: 'center' },
  thumbInitial:  { color: 'rgba(255,255,255,0.5)', fontSize: 22, fontWeight: '700' },

  // Text block
  info:   { flex: 1, gap: 4 },
  title:  { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  artist: { fontSize: 13 },
  byUser:      { fontSize: 12, fontWeight: '600' },
  review:      { fontSize: 13, lineHeight: 20, fontStyle: 'italic', marginTop: 2 },
  dateListend: { fontSize: 11, marginTop: 3 },

  // Volume badge
  badge:     { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  badgeNum:  { color: '#D4A017', fontSize: 10, fontWeight: '700', lineHeight: 15 },

  // Like
  likeRow:   { marginTop: 4 },
  likeBtn:   { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  likeCount: { fontSize: 12, fontWeight: '600' },

  // Empty state
  empty:        { alignItems: 'center', marginTop: 80, paddingHorizontal: 32 },
  emptyTitle:   { fontSize: 17, fontWeight: '600', marginBottom: 8 },
  emptySubtext: { fontSize: 14, textAlign: 'center', lineHeight: 20 },

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 16, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  searchInput: { flex: 1, fontSize: 15, height: 36 },
});

// ─── Modal styles ──────────────────────────────────────────────────────────────

const mrd = StyleSheet.create({
  header:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  headerTitle:  { fontSize: 16, fontWeight: '700' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  albumRow:     { flexDirection: 'row', gap: 14, padding: 20, paddingBottom: 12 },
  art:          { width: 80, height: 80, borderRadius: 8, flexShrink: 0 },
  albumTitle:   { fontSize: 16, fontWeight: '700', letterSpacing: -0.3 },
  albumArtist:  { fontSize: 13 },
  ratingRow:    { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  authorRow:    { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingVertical: 10 },
  avatar:       { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { color: '#fff', fontSize: 12, fontWeight: '700' },
  username:     { color: '#D4A017', fontWeight: '600', fontSize: 14 },
  listenedDate: { fontSize: 12 },
  reviewText:   { fontSize: 14, lineHeight: 22, fontStyle: 'italic', paddingHorizontal: 20, paddingVertical: 6 },
  likeCommentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, marginTop: 6 },
  likeBtn:        { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 6 },
  likeCount:      { fontSize: 13, fontWeight: '600' },
  commentsToggle:     { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth },
  commentsToggleText: { fontSize: 12 },
});
