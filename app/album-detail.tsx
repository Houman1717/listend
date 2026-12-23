import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ActivityIndicator,
  Linking,
  Alert,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { useRouter, useLocalSearchParams, Stack, useFocusEffect } from 'expo-router';
import { useHeaderHeight } from '@react-navigation/elements';
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { CompactRating } from '@/components/CompactRating';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { usePro } from '@/context/ProContext';
import { reportContent } from '@/lib/reports';
import { supabase } from '@/lib/supabase';
import { fetchAllRows, fetchAllRowsIn } from '@/lib/supabaseQuery';
import { handleOrName } from '@/lib/userHandle';
import { ReviewComment, CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { MentionText } from '@/components/MentionText';
import { MentionInput } from '@/components/MentionInput';
import { fetchReviewComments, insertReviewComment, countReviewComments } from '@/lib/reviewComments';
import { ProBadge } from '@/components/ProBadge';
import { EditListenDateModal } from '@/components/EditListenDateModal';
import { SendAlbumSheet } from '@/components/SendAlbumSheet';
import { openSongPage } from '@/lib/openSong';
import { TrackRatingsEditor, useTrackRatingsDraft } from '@/components/TrackRatingsEditor';
import { ReviewTrackRatings } from '@/components/ReviewTrackRatings';
import { parseReviewTargetId } from '@/lib/reviewTargets';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { ReviewCard as ReviewShareCard, reviewCardImages, useOwnCardColors } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { AlbumListenHistoryModal, fetchAlbumListenHistory, withoutEntry, type AlbumHistoryData } from '@/components/AlbumListenHistoryModal';
import { ReviewShareButton } from '@/components/share/ReviewShareButton';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';
import { useSongReviews } from '@/context/SongReviewsContext';
import { fetchSongCommunityRatings, fetchSongReviewCounts, withOwnRating, type SongMeta, type SongRatingStats } from '@/lib/songReviews';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDuration(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}

function stripHtml(html: string): string {
  return html
    .replace(/<a[^>]*>.*?<\/a>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

function formatListeners(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M listeners`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K listeners`;
  return `${n} listeners`;
}

function formatRuntime(totalMs: number): string {
  const totalSec = Math.floor(totalMs / 1000);
  const hours    = Math.floor(totalSec / 3600);
  const mins     = Math.round((totalSec % 3600) / 60);
  if (hours > 0) return `${hours} hr ${mins} min`;
  return `${mins} min`;
}

function formatLoggedDate(raw: string): string {
  const d = new Date(raw);
  if (!isNaN(d.getTime())) {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  return raw;
}

// ─── Types ────────────────────────────────────────────────────────────────────

type Track = {
  number: number;
  id: string;
  title: string;
  durationMs: number;
  featuredArtists: string[];
};

type LastfmAlbum = {
  listeners: number;
  description: string;
  tags: string[];
};

type GeniusCredits = {
  producers: string[] | null;
  writers:   string[] | null;
  credits:   { label: string; artists: string[] }[];
};

type SimilarAlbum = {
  id:         string;
  title:      string;
  artist:     string;
  artworkUrl: string;
  year:       number;
};

type LikeState = { liked: boolean; count: number };

type CommunityReview = {
  id:           string;   // `${userId}_${albumId}`
  userId:       string;
  username:     string;
  displayName?: string | null;
  avatarUrl?:   string | null;
  isPro?:       boolean;
  rating:       number;
  text?:        string;
  dateStr?:     string;
  listenedAt?:  string;
  likeCount:    number;
  commentCount: number;
};

/** The label to show on a review card — real "@handle", else display name. */
function reviewHandle(r: Pick<CommunityReview, 'username' | 'displayName' | 'userId'>): string {
  return handleOrName(r.username, r.displayName, r.userId);
}

type ReviewSort = 'popular' | 'newest' | 'rating';
type ReviewTab  = 'all' | 'friends' | 'own';

type FriendActivity = {
  userId:    string;
  /** The friend's own catalog id for this album — review ids are `{userId}_{spotifyId}`. */
  spotifyId?: string;
  username:  string;
  displayName?: string | null;
  avatarUrl?: string | null;
  isPro?:    boolean;
  rating:    number;
  hasReview: boolean;
  review?:   string;
  listenedAt?: string;
  status:    'listened' | 'wantToListen';
  reListenCount?:  number;
  reListenRating?: number;
  reListenReview?: string;
  reListenAt?:     string;
};

function ReviewListGap() {
  return <View style={{ height: 12 }} />;
}

function sortReviews(reviews: CommunityReview[], sort: ReviewSort): CommunityReview[] {
  return [...reviews].sort((a, b) => {
    if (sort === 'popular') {
      const hasTextDiff = (b.text ? 1 : 0) - (a.text ? 1 : 0);
      if (hasTextDiff !== 0) return hasTextDiff;
      return (b.likeCount + b.commentCount) - (a.likeCount + a.commentCount);
    }
    if (sort === 'newest')  return new Date(b.listenedAt ?? 0).getTime() - new Date(a.listenedAt ?? 0).getTime();
    return b.rating - a.rating;
  });
}

// ─── Rating picker ────────────────────────────────────────────────────────────

const BAR_HEIGHTS = [6, 9, 12, 15, 18, 22, 26, 30, 34, 38];
const MINI_BAR_HEIGHTS = BAR_HEIGHTS.map(h => Math.round(h * 0.55));

function RatingPicker({ rating, onChange, isDark }: { rating: number; onChange: (r: number) => void; isDark: boolean }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const activeColor   = '#D4A017';
  const inactiveColor = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(e => {
      const val = Math.max(1, Math.min(10, Math.ceil((e.x / trackWidth) * 10)));
      onChange(val === rating ? 0 : val);
    });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onUpdate(e => {
      const val = Math.ceil((e.x / trackWidth) * 10);
      onChange(Math.max(1, Math.min(10, val)));
    });

  const gesture = Gesture.Simultaneous(tap, pan);

  return (
    <View style={s.ratingContainer}>
      <View style={s.ratingRow}>
        <FontAwesome name="volume-up" size={22} color={rating > 0 ? activeColor : inactiveColor} />
        <View style={{ flex: 1 }} onLayout={e => setTrackWidth(e.nativeEvent.layout.width)}>
          {trackWidth > 0 && (
            <GestureDetector gesture={gesture}>
              <View style={s.barsTrack}>
                {BAR_HEIGHTS.map((h, i) => (
                  <View key={i} style={[s.bar, { height: h, backgroundColor: i + 1 <= rating ? activeColor : inactiveColor }]} />
                ))}
              </View>
            </GestureDetector>
          )}
        </View>
        <View style={s.ratingNumBox}>
          <Text style={[s.ratingNumLarge, { color: rating > 0 ? activeColor : inactiveColor }]}>
            {rating > 0 ? rating : '–'}
          </Text>
        </View>
      </View>
      <Text style={[s.ratingHint, { color: isDark ? '#a07850' : '#a07850' }]}>
        {rating > 0 ? RATING_LABELS[rating] : ' '}
      </Text>
    </View>
  );
}

// ─── Volume badge (speaker + bars + number) ──────────────────────────────────

function VolumeBadge({ rating, isDark }: { rating: number; isDark?: boolean }) {
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <FontAwesome name="volume-up" size={10} color="#D4A017" />
      <VolumeBars rating={rating} activeColor={'#D4A017'} inactiveColor={inactive} />
      <Text style={{ color: '#D4A017', fontSize: 10, fontWeight: '700' }}>{rating}</Text>
    </View>
  );
}

// ─── Mini rating bar (read-only display) ─────────────────────────────────────

function MiniRatingBar({ rating, isDark }: { rating: number; isDark: boolean }) {
  const activeColor = '#D4A017';
  const inactiveColor = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={s.miniBarRow}>
      <VolumeBars rating={rating} activeColor={activeColor} inactiveColor={inactiveColor} heights={MINI_BAR_HEIGHTS} barWidth={4} gap={2} />
      <Text style={[s.miniBarNum, { color: rating > 0 ? activeColor : inactiveColor }]}>{rating > 0 ? rating : '–'}</Text>
    </View>
  );
}

// ─── Community Rating ─────────────────────────────────────────────────────────

const MIN_RATINGS_TO_SHOW = 5;

function CommunityRatingSection({
  isDark,
  colors,
  sectionBg,
  borderColor,
  ratings,
}: {
  isDark: boolean;
  colors: { text: string; subtext: string; background: string };
  sectionBg: string;
  borderColor: string;
  ratings: number[];
}) {
  if (ratings.length === 0) return null;

  if (ratings.length < MIN_RATINGS_TO_SHOW) {
    return (
      <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
        <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0 }]}>Ratings</Text>
        <Text style={{ color: colors.subtext, fontSize: 13, lineHeight: 19, marginTop: 4 }}>
          Ratings are revealed once more listeners have rated this album.
        </Text>
      </View>
    );
  }

  const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length;
  const avgStr = avg.toFixed(1);
  const fillLevel = avg;
  const activeColor = '#D4A017';
  const inactiveColor = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;

  return (
    <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
      <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0 }]}>Ratings</Text>

      <View style={s.communityRow}>
        {/* Avg score */}
        <View style={s.communityAvgBlock}>
          <Text style={[s.communityAvg, { color: colors.text }]}>{avgStr}</Text>
          <Text style={[s.communityAvgSub, { color: colors.subtext }]}>
            {ratings.length} ratings
          </Text>
        </View>

        {/* Volume bar — filled to avg, same visual language as the rating picker */}
        <View style={s.communityVolumeWrap}>
          <FontAwesome name="volume-up" size={18} color={activeColor} />
          <View style={s.communityVolumeTrack}>
            {BAR_HEIGHTS.map((h, i) => {
              const scaledH = Math.round(h * 1.35);
              const isActive  = i + 1 <= Math.floor(fillLevel);
              const isPartial = i === Math.floor(fillLevel);
              const frac = fillLevel % 1;
              return (
                <View
                  key={i}
                  style={[
                    s.communityVolumeBar,
                    {
                      height: scaledH,
                      backgroundColor: (isActive || isPartial) ? activeColor : inactiveColor,
                      opacity: isPartial ? Math.max(0.25, frac) : 1,
                    },
                  ]}
                />
              );
            })}
          </View>
        </View>
      </View>
    </View>
  );
}

// ─── Review Card ──────────────────────────────────────────────────────────────

function ReviewCard({
  username,
  rating,
  text,
  dateStr,
  isOwn,
  isDark,
  colors,
  sectionBg,
  borderColor,
  likeCount = 0,
  isLiked = false,
  onLike,
}: {
  username: string;
  rating: number;
  text?: string;
  dateStr?: string;
  isOwn?: boolean;
  isDark: boolean;
  colors: { text: string; subtext: string; background: string };
  sectionBg: string;
  borderColor: string;
  likeCount?: number;
  isLiked?: boolean;
  /** Defined only when the viewer can like this review (i.e. belongs to another user). */
  onLike?: () => void;
}) {
  return (
    <View
      style={[
        s.reviewCard,
        { backgroundColor: sectionBg, borderColor },
        isOwn && s.reviewCardOwn,
      ]}>
      <View style={s.reviewCardHeader}>
        <Text style={[s.reviewCardUsername, { color: isOwn ? '#D4A017' : colors.text }]}>
          {username}
        </Text>
        {rating >= 1 && (
          <View style={s.ratingBadge}>
            <Text style={s.ratingBadgeText}>{rating}</Text>
          </View>
        )}
      </View>
      {text ? (
        <Text style={[s.reviewCardText, { color: colors.text }]} numberOfLines={4}>
          {text}
        </Text>
      ) : (
        <Text style={[s.reviewCardNoText, { color: colors.subtext }]}>No review written.</Text>
      )}
      {dateStr && (
        <Text style={[s.reviewCardDate, { color: colors.subtext }]}>{dateStr}</Text>
      )}
      {(onLike !== undefined || likeCount > 0) && (
        <View style={s.reviewCardLikeRow}>
          {onLike !== undefined ? (
            <Pressable onPress={onLike} hitSlop={8} style={s.reviewCardLikeBtn}>
              <FontAwesome
                name={isLiked ? 'heart' : 'heart-o'}
                size={12}
                color={isLiked ? '#D4A017' : '#7a5535'}
              />
              {likeCount > 0 && (
                <Text style={[s.reviewCardLikeCount, { color: isLiked ? '#D4A017' : '#7a5535' }]}>
                  {likeCount}
                </Text>
              )}
            </Pressable>
          ) : likeCount > 0 ? (
            <View style={s.reviewCardLikeBtn}>
              <FontAwesome name="heart" size={12} color="#D4A017" />
              <Text style={[s.reviewCardLikeCount, { color: '#D4A017' }]}>{likeCount}</Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

// ─── Album review card (home-screen style) ────────────────────────────────────

function AlbumReviewCard({
  review,
  liked,
  onLike,
  onPress,
  onUsernamePress,
  onAuthorPress,
  isDark,
  colors,
  borderColor,
  isOwn = false,
  fullWidth = false,
  highlighted = false,
  onLayout,
  commentCount = 0,
  currentLikeCount,
  onCommentCountPress,
  comments,
  commentsExpanded = false,
  onAddComment,
  shareAlbum,
}: {
  review: CommunityReview;
  liked: boolean;
  onLike: () => void;
  onPress?: () => void;
  onUsernamePress?: (username: string) => void;
  onAuthorPress?: (userId: string) => void;
  isDark: boolean;
  colors: { text: string; subtext: string; background: string };
  borderColor: string;
  isOwn?: boolean;
  fullWidth?: boolean;
  highlighted?: boolean;
  onLayout?: (y: number) => void;
  commentCount?: number;
  currentLikeCount?: number;
  onCommentCountPress?: () => void;
  comments?: ReviewComment[];
  commentsExpanded?: boolean;
  onAddComment?: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  /** Show a share-card button for this review (the See more list). */
  shareAlbum?: { title: string; artist: string; year?: number; artworkUrl?: string };
}) {
  const displayCount = currentLikeCount ?? review.likeCount;
  const cardStyle = [
    s.reviewCard,
    { backgroundColor: isDark ? '#2e2018' : '#fff', borderColor },
    isOwn && s.reviewCardOwn,
    fullWidth && { width: '100%' },
    highlighted && { borderColor: '#D4A017', borderWidth: 1.5 },
  ];
  const layoutHandler = onLayout ? (e: any) => onLayout(e.nativeEvent.layout.y) : undefined;

  const cardContent = (
    <>
      {/* Header: avatar + username + rating under username */}
      <View style={s.reviewCardHeader}>
        <Pressable
          style={[arc.userRow, { alignItems: 'flex-start' }]}
          onPress={isOwn ? undefined : () => onAuthorPress?.(review.userId)}
          hitSlop={6}>
          <View style={[arc.avatar, { backgroundColor: isOwn ? '#D4A017' : avatarColor(review.username), overflow: 'hidden' }]}>
            {review.avatarUrl
              ? <ExpoImage source={{ uri: review.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
              : <Text style={arc.avatarLetter}>{reviewHandle(review).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
            }
          </View>
          <View style={{ gap: 3 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[arc.username, { color: '#D4A017' }]} numberOfLines={1}>
                {reviewHandle(review)}
              </Text>
              {review.isPro && <ProBadge size="xs" />}
            </View>
            {review.rating >= 1 && <VolumeBadge rating={review.rating} isDark={isDark} />}
          </View>
        </Pressable>
      </View>

      {/* Review text */}
      {review.text ? (
        <Text style={[arc.reviewText, { color: isDark ? '#a07850' : '#4a3020' }]} numberOfLines={fullWidth ? 0 : 3}>
          "<MentionText text={review.text} onPress={(username) => onUsernamePress?.(username)} />"
        </Text>
      ) : (
        <Text style={[arc.reviewText, { color: isDark ? '#4a3020' : '#C8B89A', fontStyle: 'italic' }]}>
          No written review.
        </Text>
      )}

      {/* Footer: date | comments | like */}
      <View style={arc.footer}>
        <Text style={[s.reviewCardDate, { color: colors.subtext }]}>{review.dateStr}</Text>
        <View style={arc.footerRight}>
          {commentCount > 0 || fullWidth ? (
            <Pressable
              onPress={onCommentCountPress}
              hitSlop={8}
              style={arc.commentCountBtn}>
              <FontAwesome name="comment-o" size={11} color={commentsExpanded ? '#D4A017' : (isDark ? '#7a5535' : '#a07850')} />
              <Text style={[arc.commentCountText, { color: commentsExpanded ? '#D4A017' : (isDark ? '#7a5535' : '#a07850') }]}>
                {commentCount > 0 ? `${commentCount}` : '0'}
              </Text>
            </Pressable>
          ) : null}
          {shareAlbum && (
            <ReviewShareButton
              reviewerId={review.userId}
              album={shareAlbum}
              rating={review.rating}
              review={review.text}
              color={isDark ? '#7a5535' : '#a07850'}
              size={14} />
          )}
          {!isOwn && (
            <Pressable onPress={onLike} hitSlop={8} style={s.reviewCardLikeBtn}>
              <FontAwesome
                name={liked ? 'heart' : 'heart-o'}
                size={12}
                color={liked ? '#D4A017' : (isDark ? '#7a5535' : '#a07850')}
              />
              <Text style={[s.reviewCardLikeCount, { color: liked ? '#D4A017' : (isDark ? '#7a5535' : '#a07850') }]}>
                {displayCount}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Comments section — only in full-width (modal) expanded mode */}
      {commentsExpanded && fullWidth && (
        <CommentsSection
          comments={comments ?? []}
          isDark={isDark}
          colors={colors}
          onAddComment={onAddComment}
          onUsernamePress={onUsernamePress}
        />
      )}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        onLayout={layoutHandler}
        style={({ pressed }) => [...cardStyle, pressed && { opacity: 0.75 }]}>
        {cardContent}
      </Pressable>
    );
  }
  return (
    <View style={cardStyle} onLayout={layoutHandler}>
      {cardContent}
    </View>
  );
}


// ─── Single review modal (home-page style) ────────────────────────────────────

function AlbumSingleReviewModal({
  review,
  albumTitle,
  albumArtist,
  albumYear,
  albumArtwork,
  liked,
  currentLikeCount,
  onLike,
  comments,
  commentsExpanded,
  onToggleComments,
  onAddComment,
  onClose,
  onUsernamePress,
  onAuthorPress,
  onReport,
  isDark,
  colors,
  highlightCommentId,
}: {
  review: CommunityReview;
  albumTitle: string;
  albumArtist: string;
  albumYear: number;
  albumArtwork: string;
  liked: boolean;
  currentLikeCount?: number;
  onLike: () => void;
  comments: ReviewComment[];
  commentsExpanded: boolean;
  onToggleComments: () => void;
  highlightCommentId?: string;
  onAddComment: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  onClose: () => void;
  onUsernamePress?: (username: string) => void;
  onAuthorPress?: (userId: string) => void;
  onReport?: () => void;
  isDark: boolean;
  colors: { text: string; subtext: string; background: string; tint?: string };
}) {
  const hasInteractedRef = useRef(false);
  const [localLiked, setLocalLiked] = useState(liked);
  const [localLikeCount, setLocalLikeCount] = useState(currentLikeCount ?? review.likeCount ?? 0);
  const border = isDark ? '#2a1e14' : '#e5e5e5';

  // Sync when the parent's likes query resolves after the modal opens
  useEffect(() => {
    if (hasInteractedRef.current) return;
    if (currentLikeCount !== undefined) setLocalLikeCount(currentLikeCount);
    setLocalLiked(liked);
  }, [currentLikeCount, liked]);

  function handleLike() {
    hasInteractedRef.current = true;
    setLocalLiked(prev => {
      setLocalLikeCount(c => prev ? c - 1 : c + 1);
      return !prev;
    });
    onLike();
  }

  const keyboardHeight = useAndroidKeyboardHeight();

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaProvider>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={[arm.header, { borderBottomColor: border }]}>
            <Pressable onPress={onClose} hitSlop={12} style={arm.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={isDark ? '#A08060' : '#6B4C35'} />
            </Pressable>
            <Text style={[arm.headerTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>Review</Text>
            {/* Share (credited to the reviewer; hidden for private/blocked) + Report */}
            <View style={arm.headerActions}>
              <ReviewShareButton
                reviewerId={review.userId}
                album={{ title: albumTitle, artist: albumArtist, year: albumYear || undefined, artworkUrl: albumArtwork }}
                rating={review.rating}
                review={review.text}
                color={colors.tint ?? '#D4A017'} />
              {onReport ? (
                <Pressable onPress={onReport} hitSlop={12}>
                  <FontAwesome name="flag-o" size={15} color={isDark ? '#A08060' : '#6B4C35'} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[arm.body, { paddingBottom: 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            {/* Album row */}
            <View style={arm.albumRow}>
              {albumArtwork ? (
                <ExpoImage source={{ uri: albumArtwork }} style={arm.art} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[arm.art, { backgroundColor: isDark ? '#2e2018' : '#e0e0e0', justifyContent: 'center', alignItems: 'center' }]}>
                  <FontAwesome name="music" size={20} color="#7a5535" />
                </View>
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[arm.albumTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>{albumTitle}</Text>
                <Text style={[arm.albumArtist, { color: isDark ? '#A08060' : '#6B4C35' }]}>
                  {albumArtist}{albumYear > 0 ? ` · ${albumYear}` : ''}
                </Text>
              </View>
            </View>

            {/* Author + date + rating */}
            <Pressable
              style={arm.authorRow}
              onPress={() => { onClose(); onAuthorPress?.(review.userId); }}
              disabled={!onAuthorPress}>
              <View style={[arm.avatar, { backgroundColor: avatarColor(review.username), overflow: 'hidden' }]}>
                {review.avatarUrl
                  ? <ExpoImage source={{ uri: review.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                  : <Text style={arm.avatarLetter}>{reviewHandle(review).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>}
              </View>
              <View style={{ gap: 3 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={arm.username}>{reviewHandle(review)}</Text>
                  {review.isPro && <ProBadge size="xs" />}
                </View>
                {review.rating >= 1 && <VolumeBadge rating={review.rating} isDark={isDark} />}
                <Text style={[arm.dateText, { color: isDark ? '#A08060' : '#6B4C35' }]}>{review.dateStr}</Text>
              </View>
            </Pressable>

            {/* Review text */}
            {review.text ? (
              <Text style={[arm.reviewText, { color: isDark ? '#A08060' : '#6B4C35' }]}>
                "<MentionText text={review.text} onPress={(username) => { onClose(); onUsernamePress?.(username); }} />"
              </Text>
            ) : (
              <Text style={[arm.reviewText, { color: isDark ? '#4a3020' : '#C8B89A', fontStyle: 'italic' }]}>
                No written review.
              </Text>
            )}

            <ReviewTrackRatings
              userId={review.userId}
              album={{ id: parseReviewTargetId(review.id)?.spotifyId, title: albumTitle, artist: albumArtist }}
              isDark={isDark}
              colors={colors}
              onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
            />

            {/* Like + comments row */}
            <View style={[arm.likeCommentRow, { borderColor: border }]}>
              <Pressable onPress={handleLike} hitSlop={8} style={arm.likeBtn}>
                <FontAwesome
                  name={localLiked ? 'heart' : 'heart-o'}
                  size={15}
                  color={localLiked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35')}
                />
                <Text style={[arm.likeCount, { color: localLiked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35') }]}>
                  {localLikeCount}
                </Text>
              </Pressable>

              <Pressable
                onPress={onToggleComments}
                hitSlop={8}
                style={[arm.commentsToggle, { borderColor: border, flex: 1, marginBottom: 0 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={commentsExpanded ? '#D4A017' : (isDark ? '#6B4C35' : '#A08060')}
                />
                <Text style={[arm.commentsToggleText, { color: commentsExpanded ? '#D4A017' : (isDark ? '#6B4C35' : '#A08060') }]}>
                  {comments.length === 0
                    ? 'No comments yet'
                    : `${comments.length} comment${comments.length !== 1 ? 's' : ''}`}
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
                comments={comments}
                isDark={isDark}
                colors={colors}
                onAddComment={onAddComment}
                onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
                highlightCommentId={highlightCommentId}
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
      </SafeAreaProvider>
    </Modal>
  );
}

const arm = StyleSheet.create({
  // Equal-width sides keep the title centred with one or two icons on the right.
  headerSide:    { width: 64 },
  headerActions: { width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  headerTitle: { fontSize: 15, fontWeight: '700' },
  body: { paddingHorizontal: 20, paddingTop: 20, gap: 14 },
  albumRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  art: { width: 64, height: 64, borderRadius: 8 },
  albumTitle: { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  albumArtist: { fontSize: 13 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 },
  ratingBadge: { backgroundColor: '#D4A017', borderRadius: 5, paddingHorizontal: 7, paddingVertical: 2 },
  ratingNum: { color: '#fff', fontSize: 11, fontWeight: '700' },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 30, height: 30, borderRadius: 15, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { color: '#fff', fontSize: 12, fontWeight: '700' },
  username: { fontSize: 13, fontWeight: '700', color: '#D4A017' },
  dateText: { fontSize: 11 },
  reviewText: { fontSize: 15, lineHeight: 24, fontStyle: 'italic' },
  likeCommentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingRight: 4 },
  likeCount: { fontSize: 14, fontWeight: '600' },
  commentsToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, borderWidth: StyleSheet.hairlineWidth, marginBottom: 4 },
  commentsToggleText: { fontSize: 13, fontWeight: '500' },
});

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function AlbumDetailScreen() {
  const colorScheme  = useColorScheme();
  const colors       = Colors[colorScheme ?? 'light'];
  const isDark       = colorScheme === 'dark';
  const router       = useRouter();
  const headerHeight = useHeaderHeight();

  const params = useLocalSearchParams<{
    id: string; title?: string; artist?: string; year?: string; artworkUrl?: string; reviewId?: string; openComments?: string; highlightCommentId?: string;
    /** '1' = open the logged album's edit mode on arrival (Edit on a review card). */
    edit?: string;
  }>();

  const { user } = useAuth();
  const { isPro: myIsPro } = usePro();
  const [myUsername,  setMyUsername]  = useState('');
  const [myDisplayName, setMyDisplayName] = useState<string | null>(null);
  const [myAvatarUrl, setMyAvatarUrl] = useState<string | null>(null);
  const [myProfileLoaded, setMyProfileLoaded] = useState(false);
  useEffect(() => {
    if (!user?.id) return;
    supabase.from('profiles').select('username, display_name, avatar_url').eq('id', user.id).single()
      .then(({ data }) => {
        if (data?.username) setMyUsername(data.username);
        setMyDisplayName((data as any)?.display_name ?? null);
        setMyAvatarUrl((data as any)?.avatar_url ?? null);
        setMyProfileLoaded(true);
      });
  }, [user?.id]);

  const {
    loggedAlbums, updateReview, updateReListenReview, updateDuration, playlists, addAlbumToPlaylist, removeAlbumFromPlaylist,
    wantToListen, addToWantToListen, removeFromWantToListen,
    setPendingAlbum, reListenMode, setReListenMode, removeLoggedAlbum, undoLastReListenEntry, removeReListenEntry,
  } = useAlbums();
  // Your listens of this album (first + re-listens), opened from the Your listen card.
  const [listenHistory, setListenHistory] = useState<AlbumHistoryData | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const _paramTitle = (params.title ?? '').toLowerCase().trim();
  const _paramArtist = (params.artist ?? '').toLowerCase().trim();
  const _paramYear  = params.year ? parseInt(params.year, 10) : null;
  const loggedAlbum = loggedAlbums.find(a => a.id === params.id)
    ?? loggedAlbums.find(a =>
        a.title.toLowerCase().trim() === _paramTitle &&
        a.artist.toLowerCase().trim() === _paramArtist
      )
    ?? loggedAlbums.find(a =>
        a.title.toLowerCase().trim() === _paramTitle &&
        (_paramYear === null || a.year === _paramYear)
      );

  const albumId       = params.id ?? '';
  const myAlbumId     = loggedAlbum?.id ?? albumId;
  const albumTitle    = params.title    ?? loggedAlbum?.title    ?? '';
  const albumArtist   = params.artist   ?? loggedAlbum?.artist   ?? '';
  // Callers don't always know the album's year — the song page passes the
  // song's, so Revenge (2017) opened as 2016 and hid everyone's logs. The
  // reviews endpoint answers with the year this album id was logged under.
  const [yearFromLogs, setYearFromLogs] = useState<number | null>(null);
  const openedYear    = params.year ? parseInt(params.year, 10) : (loggedAlbum?.year ?? 0);
  const albumYear     = yearFromLogs ?? openedYear;
  const albumArtwork  = params.artworkUrl ?? loggedAlbum?.artworkUrl ?? '';
  const albumCoverColor = loggedAlbum?.coverColor ?? '#2e2018';

  // Edit state (logged albums only)
  const [rating, setRating]       = useState(loggedAlbum?.lastRating ?? loggedAlbum?.rating ?? 0);
  const [review, setReview]       = useState(loggedAlbum?.isRelistened ? (loggedAlbum?.lastReview ?? '') : (loggedAlbum?.review ?? ''));
  const [editMode, setEditMode]         = useState(false);
  const [showPlaylists, setShowPlaylists] = useState(false);
  // Share card for your own rating/review (the saved one, not an unsaved edit).
  const [shareOpen, setShareOpen] = useState(false);
  const shareCardColors = useOwnCardColors();
  const shareRating = loggedAlbum ? (loggedAlbum.lastRating ?? loggedAlbum.rating ?? 0) : 0;
  const shareReview = loggedAlbum ? ((loggedAlbum.isRelistened ? loggedAlbum.lastReview : loggedAlbum.review) ?? '') : '';
  const canShareReview = !!loggedAlbum && (shareRating > 0 || shareReview.trim().length > 0);
  const [showSendSheet, setShowSendSheet] = useState(false);
  const { getSongReview } = useSongReviews();
  // Tracklist shows one set of ratings at a time: Listend's averages (default)
  // or yours.
  const [trackView, setTrackView] = useState<'listend' | 'mine'>('listend');
  const [trackStats, setTrackStats] = useState<Map<string, SongRatingStats>>(new Map());
  const [trackReviewCounts, setTrackReviewCounts] = useState<Map<string, number>>(new Map());
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [highlightedReviewId, setHighlightedReviewId] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const editBlockYRef = useRef(0);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Android only — see the KeyboardAvoidingView below for why.
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const onShow = Keyboard.addListener('keyboardDidShow', e => setKeyboardHeight(e.endCoordinates.height));
    const onHide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => { onShow.remove(); onHide.remove(); };
  }, []);
  const [showEditDateModal, setShowEditDateModal] = useState(false);
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [expandedAlbumReview, setExpandedAlbumReview] = useState<CommunityReview | null>(null);
  const [singleReviewCommentsOpen, setSingleReviewCommentsOpen] = useState(false);
  const [commentsMap, setCommentsMap] = useState<Map<string, ReviewComment[]>>(new Map());
  const [reviewSort, setReviewSort] = useState<ReviewSort>('popular');
  const [reviewTab,  setReviewTab]  = useState<ReviewTab>('all');
  const [friendIds,       setFriendIds]       = useState<Set<string>>(new Set());
  const [friendActivity,  setFriendActivity]  = useState<FriendActivity[]>([]);

  function handleToggleComments(reviewId: string) {
    setExpandedCommentsId(prev => prev === reviewId ? null : reviewId);
  }

  function handleAddComment(reviewId: string, body: string, parentId?: string | null, commenterUsername?: string, replyToUsername?: string, avatarUrl?: string | null, commenterHandle?: string) {
    const tempId = `local_${Date.now()}`;
    const newComment: ReviewComment = {
      id:              tempId,
      reviewId,
      parentCommentId: parentId ?? null,
      replyToUsername: replyToUsername ?? null,
      userId:          user?.id ?? 'local',
      username:        commenterUsername ?? 'me',
      handle:          commenterHandle ?? '@me',
      avatarUrl:       avatarUrl ?? null,
      body,
      createdAt:       'just now',
    };
    setCommentsMap(prev => {
      const m = new Map(prev);
      m.set(reviewId, [...(m.get(reviewId) ?? []), newComment]);
      return m;
    });
    if (user?.id) {
      insertReviewComment(reviewId, user.id, body, parentId ?? null).then(realId => {
        if (realId) {
          setCommentsMap(prev => {
            const m = new Map(prev);
            const list = (m.get(reviewId) ?? []).map(c => c.id === tempId ? { ...c, id: realId } : c);
            m.set(reviewId, list);
            return m;
          });
        }
      });
    }
  }

  function handleReviewCardPress(review: CommunityReview) { openReview(review, false); }
  function handleReviewCommentCountPress(review: CommunityReview) { openReview(review, true); }


  // Remote data
  const [tracks, setTracks]               = useState<Track[] | null>(null);
  const [tracksLoading, setTracksLoading] = useState(true);
  // Coming back from a Song page: pick up ratings / reviews written there.
  const trackIdsKey = tracks?.map(t => t.id).join(',') ?? '';
  useFocusEffect(useCallback(() => {
    if (!tracks?.length) return;
    const refs = tracks.map(t => ({ id: t.id, title: t.title, artist: albumArtist }));
    let cancelled = false;
    fetchSongCommunityRatings(refs).then(m => { if (!cancelled && m) setTrackStats(m); });
    fetchSongReviewCounts(refs, user?.id).then(m => { if (!cancelled && m) setTrackReviewCounts(m); });
    return () => { cancelled = true; };
  }, [trackIdsKey, albumArtist]));

  // Edit mode's optional "Rate the tracks" section (same as Log Album).
  const trackDraft = useTrackRatingsDraft(
    albumId ? { id: albumId, title: albumTitle, artist: albumArtist, artworkUrl: albumArtwork || undefined } : null,
    tracks,
  );
  const [lastfm, setLastfm]               = useState<LastfmAlbum | null>(null);
  const [albumTags, setAlbumTags]         = useState<string[]>([]);
  const [genius, setGenius]               = useState<GeniusCredits | null>(null);
  const [similar, setSimilar]             = useState<SimilarAlbum[] | null>(null);
  const [bioExpanded, setBioExpanded]     = useState(false);
  const [creditsExpanded, setCreditsExpanded] = useState(false);

  // Streaming links
  const [showStreamSheet, setShowStreamSheet] = useState(false);
  const [amazonMusicUrl, setAmazonMusicUrl]   = useState<string | null>(null);
  const [amazonFetching, setAmazonFetching]   = useState(false);
  const [amazonFetched, setAmazonFetched]     = useState(false);
  const [amazonTapped, setAmazonTapped]       = useState(false);

  // Albums Listend carries itself (server-side manualAlbums.js) have an `lst-`
  // id rather than an Apple Music one — they aren't on Apple Music at all, so
  // an /album/<id> link would just 404. Hide the row for them instead.
  const isManualAlbum = albumId.startsWith('lst-');

  const streamLinks = {
    appleMusic:   isManualAlbum ? null : `https://music.apple.com/us/album/${albumId}`,
    spotify:      `https://open.spotify.com/search/${encodeURIComponent(`${albumTitle} ${albumArtist}`)}`,
    youtubeMusic: `https://music.youtube.com/search?q=${encodeURIComponent(`${albumTitle} ${albumArtist}`)}`,
    // The server's link, else a search like Spotify's — Odesli, which used to
    // resolve exact Amazon links, shut its public API, and a missing link
    // used to hide Amazon Music from this sheet entirely.
    amazonMusic:  amazonMusicUrl ?? `https://music.amazon.com/search/${encodeURIComponent(`${albumTitle} ${albumArtist}`)}`,
  };

  // Auto-open Amazon Music once it resolves if the user already tapped it
  useEffect(() => {
    if (amazonTapped && !amazonFetching) {
      Linking.openURL(streamLinks.amazonMusic);
      setShowStreamSheet(false);
      setAmazonTapped(false);
    }
  }, [amazonTapped, amazonFetching, streamLinks.amazonMusic]);


  // Community reviews + likes
  const [communityReviews, setCommunityReviews] = useState<CommunityReview[]>([]);
  // Everyone else's latest rating, including private accounts whose reviews
  // this viewer can't see — they still count toward the average anonymously.
  // null = RPC not loaded/failed → fall back to the visible reviews.
  const [otherRatings, setOtherRatings] = useState<number[] | null>(null);
  // False until the pooled ratings from /api/album-ratings or -reviews arrive
  // (or, if both fail, the exact-title RPC's). The RPC only counts this exact
  // title, so showing it meant a remastered album flashed a smaller count
  // before the pooled one replaced it.
  const [ratingsReady, setRatingsReady] = useState(false);
  // False while the review list loads, so the empty state doesn't claim
  // "No reviews yet" on an album that has hundreds.
  const [reviewsLoaded, setReviewsLoaded] = useState(false);
  const [reviewLikesMap, setReviewLikesMap]     = useState<Map<string, LikeState>>(new Map());
  const pendingLikeToggles = useRef<Set<string>>(new Set());
  // True once /api/album-reviews answered — it already carries every like
  // count and your liked flags, so the like-sync effect skips its own lookups.
  const reviewsFromServer = useRef(false);

  const isLogged = !!loggedAlbum;
  const isWanted = wantToListen.some(a => a.id === myAlbumId);
  const baseReview = loggedAlbum?.isRelistened ? (loggedAlbum.lastReview ?? '') : (loggedAlbum?.review ?? '');
  const dirty      = isLogged && (rating !== (loggedAlbum!.lastRating ?? loggedAlbum!.rating) || review !== baseReview);

  // Own review (for Your Review tab)
  const ownReview: CommunityReview | null = (isLogged && user?.id)
    ? {
        id:           `${user.id}_${myAlbumId}`,
        userId:       user.id,
        username:     myUsername || 'me',
        displayName:  myDisplayName,
        avatarUrl:    myAvatarUrl,
        isPro:        myIsPro,
        rating:       loggedAlbum!.lastRating ?? loggedAlbum!.rating,
        text:         (loggedAlbum!.isRelistened ? (loggedAlbum!.lastReview ?? loggedAlbum!.review) : loggedAlbum!.review) ?? undefined,
        dateStr:      formatLoggedDate(loggedAlbum!.dateLogged),
        listenedAt:   loggedAlbum!.dateLogged,
        likeCount:    reviewLikesMap.get(`${user.id}_${myAlbumId}`)?.count ?? 0,
        commentCount: 0,
      }
    : null;

  // Auto-open the review a notification points to. reviewId is the *review's*
  // target id ({reviewOwnerId}_{spotifyId}) — for comment/reply/like-on-comment
  // notifications the review owner is often someone other than the recipient
  // (e.g. you commented on a friend's review), so it can't just check
  // ownReview; it also has to search the community reviews for this album.
  // openComments is set for comment/reply notifications so tapping them
  // actually surfaces the comment thread, not just the bare review.
  const autoOpenedRef = useRef(false);
  useEffect(() => {
    if (!params.reviewId || autoOpenedRef.current || !myProfileLoaded) return;
    if (ownReview && ownReview.id === params.reviewId) {
      autoOpenedRef.current = true;
      openReview(ownReview, params.openComments === '1');
      return;
    }
    const communityMatch = communityReviews.find(r => r.id === params.reviewId);
    if (communityMatch) {
      autoOpenedRef.current = true;
      openReview(communityMatch, params.openComments === '1');
      return;
    }
    // The shared review list is cached server-side (stale for up to half an
    // hour), so a review written seconds before a friend-activity push isn't
    // in it yet. Once the list has loaded without it, fetch that one review
    // directly — RLS still hides it if the viewer isn't allowed to see it.
    if (!reviewsLoaded) return;
    const target = parseReviewTargetId(params.reviewId);
    if (!target) return;
    autoOpenedRef.current = true;
    (async () => {
      const [{ data: row }, { data: relisten }, { data: prof }] = await Promise.all([
        supabase.from('user_albums')
          .select('rating, review, listened_at')
          .eq('user_id', target.userId).eq('spotify_id', target.spotifyId)
          .maybeSingle(),
        supabase.from('re_listens')
          .select('rating, review, listened_at')
          .eq('user_id', target.userId).eq('spotify_id', target.spotifyId)
          .order('listened_at', { ascending: false }).limit(1)
          .maybeSingle(),
        supabase.from('profiles')
          .select('username, display_name, avatar_url, is_pro')
          .eq('id', target.userId)
          .maybeSingle(),
      ]);
      // A re-listen's rating/review supersede the original, as everywhere else.
      const latest = relisten ?? row;
      if (!latest || (!latest.review && !(latest.rating > 0))) return;
      openReview({
        id:           params.reviewId!,
        userId:       target.userId,
        username:     prof?.username ?? target.userId,
        displayName:  prof?.display_name ?? null,
        avatarUrl:    prof?.avatar_url ?? null,
        isPro:        !!prof?.is_pro,
        rating:       latest.rating ?? 0,
        text:         latest.review ?? undefined,
        dateStr:      latest.listened_at ? formatLoggedDate(latest.listened_at) : undefined,
        listenedAt:   latest.listened_at ?? undefined,
        likeCount:    reviewLikesMap.get(params.reviewId!)?.count ?? 0,
        commentCount: 0,
      }, params.openComments === '1');
    })();
  }, [params.reviewId, params.openComments, ownReview?.id, communityReviews, myProfileLoaded, reviewsLoaded]);

  // All reviews including own — used for ratings average and preview.
  // Memoised along with the sorted lists below: a popular album has 700+
  // entries, and re-sorting them on every render (each keystroke in a comment,
  // each like) made the page and the reviews modal stutter.
  const allReviews = useMemo(
    () => ownReview ? [ownReview, ...communityReviews] : communityReviews,
    [ownReview, communityReviews],
  );
  const communityRatings = otherRatings
    ? (ownReview && ownReview.rating > 0 ? [ownReview.rating, ...otherRatings] : otherRatings)
    : allReviews.filter(r => r.rating > 0).map(r => r.rating);

  // Preview: top 4 most popular — include own review so it can rank in
  const previewReviews = useMemo(() => sortReviews(allReviews, 'popular').slice(0, 4), [allReviews]);

  // Modal list: filtered by tab then sorted
  const modalReviews: CommunityReview[] = useMemo(() => {
    if (reviewTab === 'own')     return ownReview ? [ownReview] : [];
    if (reviewTab === 'friends') return sortReviews(communityReviews.filter(r => friendIds.has(r.userId)), reviewSort);
    // All tab — own review competes alongside everyone else's
    return sortReviews(allReviews, reviewSort);
  }, [reviewTab, reviewSort, ownReview, communityReviews, allReviews, friendIds]);

  // ── Fetch tracklist + Last.fm ──────────────────────────────────────────────
  // The album's own artist id, looked up ahead of a tap on the artist name.
  const [albumArtistId, setAlbumArtistId] = useState<string | null>(null);
  useEffect(() => {
    setAlbumArtistId(null);
    if (!albumId) return;
    let cancelled = false;
    fetch(`${API_URL}/catalog/album/${encodeURIComponent(albumId)}/artist?name=${encodeURIComponent(albumArtist)}`)
      .then(r => r.ok ? r.json() : null)
      .then((a: { id?: string } | null) => { if (!cancelled && a?.id) setAlbumArtistId(a.id); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [albumId, albumArtist]);

  useEffect(() => {
    if (!albumId) return;
    let cancelled = false;

    fetch(`${API_URL}/catalog/album/${albumId}/tracks`)
      .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
      .then((data: Track[]) => {
        if (cancelled) return;
        setTracks(data);
        const refs = data.map(t => ({ id: t.id, title: t.title, artist: albumArtist }));
        fetchSongCommunityRatings(refs).then(m => {
          if (!cancelled && m) setTrackStats(m);
        });
        fetchSongReviewCounts(refs, user?.id).then(m => {
          if (!cancelled && m) setTrackReviewCounts(m);
        });
        // Cache total duration so the Duration sort filter works.
        // Called unconditionally — updateDuration is a no-op if this album
        // isn't in loggedAlbums, and skips Supabase if the user isn't signed in.
        const totalMs = data.reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
        if (totalMs > 0) updateDuration(albumId, totalMs);
      })
      .catch(err => { console.warn('[album-detail] tracklist error:', err); if (!cancelled) setTracks([]); })
      .finally(() => { if (!cancelled) setTracksLoading(false); });

    if (albumArtist && albumTitle) {
      const lfmUrl = `${API_URL}/lastfm/album?artist=${encodeURIComponent(albumArtist)}&album=${encodeURIComponent(albumTitle)}`;
      const tagsUrl = `${API_URL}/album-tags?artist=${encodeURIComponent(albumArtist)}&album=${encodeURIComponent(albumTitle)}${albumId ? `&amId=${encodeURIComponent(albumId)}` : ''}`;

      fetch(lfmUrl)
        .then(r => r.ok ? r.json() : r.json().then(b => Promise.reject(`HTTP ${r.status}: ${JSON.stringify(b)}`)))
        .then(data => {
          if (cancelled) return;
          let description = stripHtml(data.description ?? '');
          if (!description) {
            description = `${albumTitle} is an album by ${albumArtist}${albumYear > 0 ? `, released in ${albumYear}` : ''}.`;
          }
          setLastfm({ listeners: data.listeners ?? 0, description, tags: [] });
        })
        .catch(err => {
          console.warn('[album-detail] Last.fm error:', err);
          if (!cancelled) {
            setLastfm({ listeners: 0, description: `${albumTitle} is an album by ${albumArtist}${albumYear > 0 ? `, released in ${albumYear}` : ''}.`, tags: [] });
          }
        });

      fetch(tagsUrl)
        .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
        .then(data => { if (!cancelled) setAlbumTags(data.tags ?? []); })
        .catch(err => console.warn('[album-detail] album-tags error:', err));
    }

    return () => { cancelled = true; };
  }, [albumId, albumArtist, albumTitle]);

  // ── Fetch Genius credits ───────────────────────────────────────────────────
  useEffect(() => {
    if (!tracks || tracks.length === 0 || !albumArtist) return;
    let cancelled = false;
    const trackParams = tracks.slice(0, 3).map(t => `tracks=${encodeURIComponent(t.title)}`).join('&');
    fetch(`${API_URL}/genius/credits?artist=${encodeURIComponent(albumArtist)}&${trackParams}`)
      .then(r => r.ok ? r.json() : r.json().then(b => Promise.reject(`HTTP ${r.status}: ${JSON.stringify(b)}`)))
      .then(data => {
        if (!cancelled && (data.producers?.length || data.writers?.length)) setGenius(data);
      })
      .catch(err => console.warn('[album-detail] Genius error:', err));
    return () => { cancelled = true; };
  }, [tracks, albumArtist]);

  // ── Fetch similar albums ───────────────────────────────────────────────────
  useEffect(() => {
    if (!tracks || tracks.length === 0 || !albumId) return;
    let cancelled = false;
    const seedIds = tracks.slice(0, 2).map(t => `trackIds=${encodeURIComponent(t.id)}`).join('&');
    fetch(`${API_URL}/catalog/recommendations?${seedIds}&excludeAlbumId=${encodeURIComponent(albumId)}`)
      .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
      .then(data => { if (!cancelled && Array.isArray(data) && data.length > 0) setSimilar(data); })
      .catch(err => console.warn('[album-detail] recommendations error:', err));
    return () => { cancelled = true; };
  }, [tracks, albumId]);

  // ── Fetch community reviews for this album ─────────────────────────────────
  useEffect(() => {
    if (!albumId) return;
    let cancelled = false;
    setRatingsReady(false);
    setReviewsLoaded(false);
    reviewsFromServer.current = false;

    const qs = new URLSearchParams({ title: albumTitle, year: String(openedYear) });
    if (albumId) qs.set('albumId', albumId);
    if (user?.id) {
      qs.set('userId', user.id);
      qs.set('ownTarget', `${user.id}_${myAlbumId}`);
    }

    async function getJson(path: string): Promise<any> {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(`${API_URL}${path}?${qs}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    }

    function applyServerYear(year: unknown) {
      if (typeof year === 'number' && year > 0 && year !== openedYear) setYearFromLogs(year);
    }

    // The pooled ratings on their own, alongside the review list. They're a
    // single query on the server, while the list waits on profile, comment
    // and like joins — so the Ratings section no longer sits hidden for the
    // seconds a cold list takes to build. Resolves false if it failed.
    const ratingsLoad = getJson('/api/album-ratings')
      .then(data => {
        if (!Array.isArray(data?.ratings)) throw new Error('bad payload');
        // Landing after the list, whose own ratings already went in.
        if (cancelled || reviewsFromServer.current) return true;
        applyServerYear(data.albumYear);
        setOtherRatings(data.ratings.map(Number).filter((n: number) => n > 0));
        setRatingsReady(true);
        return true;
      })
      .catch(err => {
        console.warn('[album-detail] album-ratings endpoint failed:', (err as Error).message);
        return false;
      });

    // One cached server request with profiles, likes and comment counts already
    // joined. Building it here took 3–4 round trips over every log of the album
    // (Graduation: 738) before a single review could show.
    async function loadFromServer(): Promise<boolean> {
      try {
        const data = await getJson('/api/album-reviews');
        if (!Array.isArray(data?.reviews)) throw new Error('bad payload');
        if (cancelled) return true;

        const likes = new Map<string, LikeState>();
        for (const r of data.reviews) likes.set(r.id, { liked: !!r.liked, count: r.likeCount ?? 0 });
        if (data.own?.id) likes.set(data.own.id, { liked: !!data.own.liked, count: data.own.likeCount ?? 0 });

        reviewsFromServer.current = true;
        applyServerYear(data.albumYear);
        setReviewLikesMap(likes);
        // Pooled across editions of the same recording (remasters, dated
        // mixes), and counting private accounts anonymously — so it replaces
        // the exact-title album_community_ratings result.
        if (Array.isArray(data.ratings)) setOtherRatings(data.ratings.map(Number).filter((n: number) => n > 0));
        setRatingsReady(true);
        setCommunityReviews(data.reviews.map((r: any): CommunityReview => ({
          id:           r.id,
          userId:       r.userId,
          username:     r.username,
          displayName:  r.displayName ?? null,
          avatarUrl:    r.avatarUrl ?? null,
          isPro:        !!r.isPro,
          rating:       r.rating ?? 0,
          text:         r.text ?? undefined,
          dateStr:      r.listenedAt ? formatLoggedDate(r.listenedAt) : undefined,
          listenedAt:   r.listenedAt ?? undefined,
          likeCount:    r.likeCount ?? 0,
          commentCount: r.commentCount ?? 0,
        })));
        return true;
      } catch (err) {
        console.warn('[album-detail] album-reviews endpoint failed, loading directly:', (err as Error).message);
        return false;
      }
    }

    async function loadCommunityReviews() {
      if (await loadFromServer()) return;
      if (cancelled) return;

      // Exact-title ratings, only if the pooled ones never came.
      ratingsLoad.then(async ok => {
        if (ok) return;
        const { data, error } = await supabase
          .rpc('album_community_ratings', { p_title: albumTitle, p_year: openedYear });
        if (cancelled) return;
        if (error) console.error('[album-detail] album_community_ratings error:', error.message);
        setOtherRatings(error ? null : ((data ?? []) as any[]).map(Number).filter(n => n > 0));
        setRatingsReady(true);
      });

      // Fallback: query by title + year so we find all reviews regardless of which AM
      // catalog ID each user happened to store (IDs diverge across accounts/time).
      // Paged — PostgREST stops at 1000 rows and Graduation is past 600.
      const titleRows = await fetchAllRows<any>((from, to) => {
        let q = supabase
          .from('user_albums')
          .select('user_id, rating, review, listened_at, spotify_id')
          .ilike('title', albumTitle)
          .not('listened_at', 'is', null);
        // Accept exact year match OR entries where year wasn't stored (0/null) to
        // handle old logged albums that predate reliable year population.
        if (openedYear > 0) q = q.or(`year.eq.${openedYear},year.is.null,year.eq.0`);
        if (user?.id)      q = q.neq('user_id', user.id);
        return q.order('listened_at', { ascending: false }).range(from, to);
      }, 10);
      if (cancelled || !titleRows) return; // failed — keep what's shown

      // Deduplicate by user_id keeping most recent, then cross-check artist
      // to avoid false positives from albums with the same title.
      const seen = new Set<string>();
      const rows: any[] = [];
      for (const r of titleRows ?? []) {
        if (!seen.has(r.user_id)) { seen.add(r.user_id); rows.push(r); }
      }

      if (rows.length === 0) { setCommunityReviews([]); return; }

      const userIds   = rows.map(r => r.user_id as string);
      const targetIds = rows.map(r => `${r.user_id}_${r.spotify_id}`);

      // Chunked — Graduation's 645 reviewer ids in one `.in()` overflowed the
      // URL, the lookup failed, and every review fell back to a raw user id.
      const [profiles, commentCounts] = await Promise.all([
        fetchAllRowsIn<any>(userIds, (chunk, from, to) => supabase
          .from('profiles')
          .select('id, username, display_name, avatar_url, is_pro')
          .in('id', chunk)
          .range(from, to), 1),
        countReviewComments(targetIds),
      ]);
      if (cancelled) return;

      const profileMap = new Map<string, { username: string; displayName: string | null; avatarUrl: string | null; isPro: boolean }>();
      for (const p of profiles ?? []) {
        profileMap.set(p.id, { username: p.username ?? p.id, displayName: p.display_name ?? null, avatarUrl: p.avatar_url ?? null, isPro: !!(p.is_pro) });
      }

      setCommunityReviews(rows.map((r: any) => {
        const targetId = `${r.user_id}_${r.spotify_id}`;
        const prof = profileMap.get(r.user_id);
        return {
          id:           targetId,
          userId:       r.user_id,
          username:     prof?.username ?? r.user_id,
          displayName:  prof?.displayName ?? null,
          avatarUrl:    prof?.avatarUrl ?? null,
          isPro:        prof?.isPro ?? false,
          rating:       r.rating ?? 0,
          text:         r.review ?? undefined,
          dateStr:      r.listened_at ? formatLoggedDate(r.listened_at) : undefined,
          listenedAt:   r.listened_at ?? undefined,
          likeCount:    0,
          commentCount: commentCounts.get(targetId) ?? 0,
        };
      }));
    }

    loadCommunityReviews().finally(() => { if (!cancelled) setReviewsLoaded(true); });
    return () => { cancelled = true; };
    // openedYear, not albumYear: the server's year correction comes with lists
    // already pooled under it, and re-running on it hid the ratings again
    // while a second cold build ran under the corrected year.
  }, [albumTitle, openedYear, user?.id]);

  // ── Fetch like state + sync counts into communityReviews ──────────────────
  useEffect(() => {
    if (!albumId) return;

    const ownTargetId = user?.id && myAlbumId ? `${user.id}_${myAlbumId}` : null;
    // The server list already holds everyone's counts — only your own review
    // can be missing, when your log's album id resolved after the request.
    const targetIds = reviewsFromServer.current ? [] : communityReviews.map(r => r.id);
    if (reviewsFromServer.current && (!ownTargetId || reviewLikesMap.has(ownTargetId))) return;
    const allTargetIds = ownTargetId ? [...targetIds, ownTargetId] : targetIds;
    if (allTargetIds.length === 0) return;

    // Chunked — one `.in()` over every review on a popular album is a ~30 KB
    // URL that the gateway rejects, which left every like count at 0.
    fetchAllRowsIn<any>(allTargetIds, (chunk, from, to) => supabase
      .from('likes')
      .select('user_id, target_id')
      .eq('target_type', 'review')
      .in('target_id', chunk)
      .range(from, to), 5)
      .then(data => {
        if (!data) return; // failed — keep what's shown rather than zeroing it
        const newMap = new Map<string, LikeState>();
        for (const like of data) {
          const existing = newMap.get(like.target_id) ?? { liked: false, count: 0 };
          newMap.set(like.target_id, {
            count: existing.count + 1,
            liked: existing.liked || like.user_id === user?.id,
          });
        }
        // Merge rather than replace, so a server-filled map keeps its entries.
        setReviewLikesMap(prev => {
          const merged = new Map(prev);
          for (const id of allTargetIds) {
            const st = newMap.get(id);
            if (st) merged.set(id, st); else merged.delete(id);
          }
          return merged;
        });
        setCommunityReviews(prev => prev.map(r => ({
          ...r,
          likeCount: newMap.get(r.id)?.count ?? r.likeCount,
        })));
      });
  }, [communityReviews.length, user?.id, myAlbumId]);

  // ── Fetch mutual friend IDs for Friends tab ────────────────────────────────
  useEffect(() => {
    if (!user?.id) return;
    async function loadFriendIds() {
      const [{ data: outRows }, { data: inRows }] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', user!.id),
        supabase.from('follows').select('follower_id').eq('following_id', user!.id),
      ]);
      if (!outRows?.length || !inRows?.length) return;
      const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
      setFriendIds(new Set(
        (outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string)
      ));
    }
    loadFriendIds();
  }, [user?.id]);

  // ── Fetch friend activity for this album ──────────────────────────────────
  useEffect(() => {
    if (friendIds.size === 0) return;
    const ids = Array.from(friendIds);

    async function loadFriendActivity() {
      const [{ data: listened }, { data: wanted }, { data: reListenRows }] = await Promise.allSettled([
        supabase
          .from('user_albums')
          .select('user_id, rating, review, listened_at, spotify_id')
          .in('user_id', ids)
          .ilike('title', albumTitle)
          .not('listened_at', 'is', null),
        supabase
          .from('want_to_listen')
          .select('user_id')
          .in('user_id', ids)
          .ilike('title', albumTitle),
        supabase
          .from('re_listens')
          .select('user_id, rating, review, listened_at, spotify_id')
          .in('user_id', ids)
          .ilike('title', albumTitle)
          .order('listened_at', { ascending: false }),
      ]).then(results => results.map(r => (r.status === 'fulfilled' ? r.value : { data: null })));

      const allUserIds = new Set<string>();
      ((listened ?? []) as any[]).forEach(r => allUserIds.add(r.user_id as string));
      ((wanted  ?? []) as any[]).forEach(r => allUserIds.add(r.user_id as string));
      if (allUserIds.size === 0) return;

      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, display_name, avatar_url, is_pro')
        .in('id', Array.from(allUserIds));

      const usernameMap = new Map<string, string>(
        (profiles ?? []).map((p: any) => [p.id, p.username])
      );
      const displayNameMap = new Map<string, string | null>(
        (profiles ?? []).map((p: any) => [p.id, p.display_name ?? null])
      );
      const avatarMap = new Map<string, string | null>(
        (profiles ?? []).map((p: any) => [p.id, p.avatar_url ?? null])
      );
      const isProMap = new Map<string, boolean>(
        (profiles ?? []).map((p: any) => [p.id, !!(p.is_pro)])
      );

      // Build re-listen map: most recent re-listen per user
      const reListenByUser = new Map<string, { count: number; rating: number; review?: string; listenedAt?: string; spotifyId?: string }>();
      for (const row of (reListenRows ?? []) as any[]) {
        const existing = reListenByUser.get(row.user_id);
        if (!existing) {
          reListenByUser.set(row.user_id, { count: 1, rating: row.rating ?? 0, review: row.review ?? undefined, listenedAt: row.listened_at ?? undefined, spotifyId: row.spotify_id ?? undefined });
        } else {
          existing.count++;
        }
      }

      // Deduplicate by user_id — keep the row with a review, or the most recent listen
      const listenedByUser = new Map<string, any>();
      for (const row of (listened ?? []) as any[]) {
        const existing = listenedByUser.get(row.user_id);
        if (!existing || (row.review && !existing.review) || (!existing.review && new Date(row.listened_at) > new Date(existing.listened_at))) {
          listenedByUser.set(row.user_id, row);
        }
      }
      const listenedRows = Array.from(listenedByUser.values());
      const wantedRows   = (wanted  ?? []) as any[];
      const listenedSet  = new Set<string>(listenedRows.map(r => r.user_id as string));
      const activities: FriendActivity[] = [];

      for (const row of listenedRows) {
        const username = usernameMap.get(row.user_id);
        if (!username || row.user_id === user?.id) continue;
        const rl = reListenByUser.get(row.user_id);
        activities.push({
          userId:     row.user_id,
          spotifyId:  row.spotify_id ?? undefined,
          username,
          displayName: displayNameMap.get(row.user_id) ?? null,
          avatarUrl:  avatarMap.get(row.user_id) ?? null,
          isPro:      isProMap.get(row.user_id) ?? false,
          rating:     row.rating ?? 0,
          hasReview:  !!row.review,
          review:     row.review ?? undefined,
          listenedAt: row.listened_at ?? undefined,
          status:     'listened',
          reListenCount:  rl?.count,
          reListenRating: rl?.rating,
          reListenReview: rl?.review,
          reListenAt:     rl?.listenedAt,
        });
      }

      // Friends who only have re-listens (no user_albums entry for this album — edge case)
      for (const [uid, rl] of reListenByUser) {
        if (listenedSet.has(uid)) continue;
        const username = usernameMap.get(uid);
        if (!username || uid === user?.id) continue;
        activities.push({
          userId:     uid,
          spotifyId:  rl.spotifyId,
          username,
          displayName: displayNameMap.get(uid) ?? null,
          avatarUrl:  avatarMap.get(uid) ?? null,
          isPro:      isProMap.get(uid) ?? false,
          rating:     rl.rating,
          hasReview:  !!rl.review,
          review:     rl.review,
          listenedAt: rl.listenedAt,
          status:     'listened',
          reListenCount:  rl.count,
          reListenRating: rl.rating,
          reListenReview: rl.review,
          reListenAt:     rl.listenedAt,
        });
      }
      for (const row of wantedRows) {
        if (listenedSet.has(row.user_id as string)) continue;
        const username = usernameMap.get(row.user_id);
        if (!username || row.user_id === user?.id) continue;
        activities.push({
          userId:    row.user_id,
          username,
          displayName: displayNameMap.get(row.user_id) ?? null,
          avatarUrl: avatarMap.get(row.user_id) ?? null,
          isPro:     isProMap.get(row.user_id) ?? false,
          rating:    0,
          hasReview: false,
          status:    'wantToListen',
        });
      }

      setFriendActivity(activities);
    }

    loadFriendActivity();
  }, [friendIds, albumTitle]);

  // ── Fetch mutual friend IDs for Friends tab ────────────────────────────────
  useEffect(() => {
    if (!user?.id) return;
    async function loadFriendIds() {
      const [{ data: outRows }, { data: inRows }] = await Promise.all([
        supabase.from('follows').select('following_id').eq('follower_id', user!.id),
        supabase.from('follows').select('follower_id').eq('following_id', user!.id),
      ]);
      if (!outRows?.length || !inRows?.length) return;
      const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
      setFriendIds(new Set(
        (outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string)
      ));
    }
    loadFriendIds();
  }, [user?.id]);

  // ── Load real comments when a review is opened ─────────────────────────────
  function openReview(review: CommunityReview, openComments = false) {
    setExpandedAlbumReview(review);
    setSingleReviewCommentsOpen(openComments);
    if (!commentsMap.has(review.id)) {
      fetchReviewComments(review.id).then(comments => {
        setCommentsMap(prev => {
          const m = new Map(prev);
          if (!m.has(review.id)) m.set(review.id, comments);
          return m;
        });
      });
    }
  }

  // ── Toggle like on a community review ─────────────────────────────────────
  async function handleToggleLike(review: CommunityReview) {
    if (!user) return;
    const targetId = review.id; // already `${userId}_${albumId}`
    if (pendingLikeToggles.current.has(targetId)) return; // ignore taps while the previous toggle is still in flight
    pendingLikeToggles.current.add(targetId);

    const current  = reviewLikesMap.get(targetId) ?? { liked: false, count: 0 };

    // Optimistic update
    const updated = new Map(reviewLikesMap);
    updated.set(targetId, {
      liked: !current.liked,
      count: Math.max(0, current.liked ? current.count - 1 : current.count + 1),
    });
    setReviewLikesMap(updated);

    try {
      if (current.liked) {
        const { error } = await supabase
          .from('likes')
          .delete()
          .eq('user_id',     user.id)
          .eq('target_type', 'review')
          .eq('target_id',   targetId);
        if (error) {
          console.error('[album-detail] unlike error:', error.message);
          setReviewLikesMap(new Map(reviewLikesMap)); // revert
        }
      } else {
        const { error } = await supabase
          .from('likes')
          .insert({
            user_id:         user.id,
            target_type:     'review',
            target_id:       targetId,
            target_owner_id: review.userId,
          });
        if (error) {
          console.error('[album-detail] like error:', error.message);
          setReviewLikesMap(new Map(reviewLikesMap)); // revert
        } else {
          supabase.from('notifications').insert({
            user_id:   review.userId,
            type:      'like_review',
            actor_id:  user.id,
            target_id: review.id,
          }).then(({ error: notifErr }) => {
            if (notifErr) console.error('[album-detail] notification error:', notifErr.message);
          });
        }
      }
    } finally {
      pendingLikeToggles.current.delete(targetId);
    }
  }

  // ── Actions ────────────────────────────────────────────────────────────────
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    const ok = loggedAlbum?.isRelistened
      ? await updateReListenReview(myAlbumId, rating, review)
      : await updateReview(myAlbumId, rating, review);
    if (ok) {
      const tracksOk = await trackDraft.save();
      setSaving(false);
      if (!tracksOk) Alert.alert('Some track ratings didn\'t save', 'Your album review was saved. Check your connection and try the tracks again.');
      setEditMode(false);
    } else {
      setSaving(false);
      Alert.alert('Couldn\'t save', 'Check your connection and try again — your changes are still here.');
    }
  }

  // rating/review are only seeded from loggedAlbum on mount, so an album
  // logged (or re-listened) while this screen is open would open the editor
  // blank. Re-seed from the current log every time editing starts or stops.
  function resetDraftFromLog() {
    setRating(loggedAlbum?.lastRating ?? loggedAlbum?.rating ?? 0);
    setReview(loggedAlbum?.isRelistened ? (loggedAlbum?.lastReview ?? '') : (loggedAlbum?.review ?? ''));
  }

  function handleStartEdit() {
    resetDraftFromLog();
    trackDraft.reset();
    setEditMode(true);
  }

  function handleCancelEdit() {
    resetDraftFromLog();
    trackDraft.reset();
    setEditMode(false);
  }

  // Arrived from a review card's Edit: open edit mode once the log is known,
  // and bring the editor into view.
  const autoEditDone = useRef(false);
  useEffect(() => {
    if (params.edit !== '1' || autoEditDone.current || !isLogged) return;
    autoEditDone.current = true;
    handleStartEdit();
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(editBlockYRef.current - 20, 0), animated: true }), 400);
  }, [params.edit, isLogged]);

  function handleLog() {
    setPendingAlbum({ spotifyId: myAlbumId, title: albumTitle, artist: albumArtist, year: albumYear, artworkUrl: albumArtwork });
    router.push('/log-album');
  }

  function handleReListenPressed() {
    setReListenMode(true);
    setPendingAlbum({ spotifyId: myAlbumId, title: albumTitle, artist: albumArtist, year: albumYear, artworkUrl: albumArtwork });
    router.push('/log-album');
  }

  function handleWantToListen() {
    if (isWanted) {
      removeFromWantToListen(myAlbumId);
    } else {
      addToWantToListen({ id: myAlbumId, title: albumTitle, artist: albumArtist, year: albumYear, artworkUrl: albumArtwork });
    }
  }

  function handleStream() {
    setShowStreamSheet(true);
    if (amazonFetched || amazonFetching) return;
    setAmazonFetching(true);
    fetch(`${API_URL}/api/albums/streaming-links?appleId=${encodeURIComponent(albumId)}`)
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.amazonMusic) setAmazonMusicUrl(data.amazonMusic); })
      .catch(err => console.warn('[album-detail] amazon music link error:', err))
      .finally(() => { setAmazonFetched(true); setAmazonFetching(false); });
  }

  function handleAmazonPress() {
    if (amazonFetching) { setAmazonTapped(true); return; }
    Linking.openURL(streamLinks.amazonMusic);
    setShowStreamSheet(false);
  }

  function handleArtistPress() {
    // Open by id when we have it — a name alone opens whichever same-named
    // artist search ranks first.
    router.push({
      pathname: '/artist-detail',
      params: albumArtistId ? { id: albumArtistId, name: albumArtist } : { name: albumArtist },
    });
  }

  const sectionBg  = isDark ? '#1c1410' : '#f5f5f5';
  const borderColor = isDark ? '#2a1e14' : '#e8e8e8';
  const mutedText  = isDark ? '#7a5535' : '#a07850';

  return (
    // Same fix as dm-conversation. This screen stays mounted under log-album,
    // so it hears the keyboard used to write a review there. `behavior="height"`
    // shrank it by keyboard + header and never gave the header part back, which
    // left a white block under the album once you were returned here. Android
    // now pads by the measured keyboard height instead (0 once it closes);
    // edge-to-edge means the window never resizes for the IME on its own.
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? headerHeight : 0}>
      <Stack.Screen
        options={{
          // Paint the navigator's container in the theme so a stray gap can't
          // show React Navigation's light-grey default behind the screen.
          contentStyle: { backgroundColor: colors.background },
          headerRight: () => (
              <View style={s.headerBtnRow}>
                <Pressable
                  onPress={() => setShowSendSheet(true)}
                  hitSlop={8}
                  style={({ pressed }) => [s.headerBtn, { opacity: pressed ? 0.5 : 1 }]}>
                  <FontAwesome name="paper-plane-o" size={18} color="#D4A017" />
                </Pressable>
                <Pressable
                  onPress={() => setShowPlaylists(true)}
                  hitSlop={8}
                  style={({ pressed }) => [s.headerBtn, { opacity: pressed ? 0.5 : 1 }]}>
                  <FontAwesome name="list" size={18} color="#D4A017" />
                </Pressable>
              </View>
            ),
        }}
      />
      {canShareReview && (
        <ShareCardSheet
          visible={shareOpen}
          onClose={() => setShareOpen(false)}
          kind="review"
          images={reviewCardImages({ title: albumTitle, artist: albumArtist, artworkUrl: albumArtwork || loggedAlbum?.artworkUrl })}
          renderCard={handle => (
            <ReviewShareCard
              album={{ title: albumTitle, artist: albumArtist, year: albumYear || undefined, artworkUrl: albumArtwork || loggedAlbum?.artworkUrl }}
              rating={shareRating}
              review={shareReview}
              colors={shareCardColors}
              handle={handle} />
          )}
        />
      )}
      {listenHistory && (
        <AlbumListenHistoryModal
          data={listenHistory}
          isDark={isDark}
          colors={colors}
          onClose={() => setListenHistory(null)}
          onAlbumPress={() => setListenHistory(null)}
          onDeleteEntry={(entry) => {
            Alert.alert('Delete Re-listen', "Remove this re-listen entry? This can't be undone.", [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  await removeReListenEntry(listenHistory.album.id, entry.listenedAt);
                  setListenHistory(prev => {
                    if (!prev) return null;
                    const entries = withoutEntry(prev.entries, entry);
                    return entries.filter(e => !e.isOriginal).length === 0 ? null : { ...prev, entries };
                  });
                },
              },
            ]);
          }}
        />
      )}
      <ScrollView
        ref={scrollRef}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={s.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>

        {/* ── 1. Header ─────────────────────────────────────────────────────── */}
        {albumArtwork ? (
          <ExpoImage source={{ uri: albumArtwork }} style={s.artwork} contentFit="cover" cachePolicy="disk" transition={200} />
        ) : (
          <View style={[s.artwork, s.artworkPlaceholder, { backgroundColor: albumCoverColor }]}>
            <Text style={s.artworkInitial}>{albumTitle.charAt(0)}</Text>
          </View>
        )}

        <Text style={[s.title, { color: colors.text }]} numberOfLines={2}>{albumTitle}</Text>

        <Pressable onPress={handleArtistPress}>
          <Text style={[s.artist, { color: '#D4A017' }]}>
            {albumArtist}{albumYear > 0 ? ` · ${albumYear}` : ''}
          </Text>
        </Pressable>

        {albumTags.length > 0 ? (
          <View style={s.metaRow}>
            {albumTags.slice(0, 4).map(tag => (
              <View key={tag} style={[s.pill, { backgroundColor: isDark ? '#2a1e14' : '#ebebeb' }]}>
                <Text style={[s.pillText, { color: colors.subtext }]}>{tag}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* ── 2. About This Album ───────────────────────────────────────────── */}
        {lastfm?.description ? (
          <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
            <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0 }]}>About This Album</Text>
            <Text
              style={[s.bioText, { color: colors.text }]}
              numberOfLines={bioExpanded ? undefined : 2}>
              {lastfm.description}
            </Text>
            {lastfm.description.length > 80 && (
              <Pressable onPress={() => setBioExpanded(v => !v)}>
                <Text style={s.bioToggle}>{bioExpanded ? 'Show less' : 'Read more'}</Text>
              </Pressable>
            )}
          </View>
        ) : null}

        {/* ── 3. Log / Save buttons ─────────────────────────────────────────── */}
        {isLogged ? (
          editMode ? (
            <View style={s.editBlock} onLayout={e => { editBlockYRef.current = e.nativeEvent.layout.y; }}>
              <Pressable
                style={({ pressed }) => [s.editDateRow, { borderColor: isDark ? '#3a2818' : '#e0e0e0', opacity: pressed ? 0.7 : 1 }]}
                onPress={() => setShowEditDateModal(true)}>
                <Text style={[s.editDateLabel, { color: colors.subtext }]}>
                  Listend {formatLoggedDate(loggedAlbum!.lastListenedAt ?? loggedAlbum!.dateLogged)}
                </Text>
                <View style={s.editDateBtn}>
                  <FontAwesome name="pencil" size={11} color="#D4A017" />
                  <Text style={s.editDateBtnText}>Edit Date</Text>
                </View>
              </Pressable>
              <Text style={[s.sectionLabel, { color: colors.subtext }]}>Rating</Text>
              <RatingPicker rating={rating} onChange={setRating} isDark={isDark} />
              <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 20 }]}>
                Review <Text style={{ fontWeight: '400' }}>(optional)</Text>
              </Text>
              <MentionInput
                colors={colors}
                style={[s.reviewInput, { color: colors.text, backgroundColor: isDark ? '#2e2018' : '#f2f2f2', borderColor: isDark ? '#3a2818' : '#e0e0e0' }]}
                placeholder="What did you think?"
                placeholderTextColor={colors.subtext}
                value={review}
                onChangeText={setReview}
                multiline
                textAlignVertical="top"
                maxLength={1000}
                onFocus={() => setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(editBlockYRef.current - 20, 0), animated: true }), 300)}
              />
              {review.length > 0 && (
                <Text style={[s.charCount, { color: colors.subtext }]}>{review.length}/1000</Text>
              )}
              <TrackRatingsEditor draft={trackDraft} isDark={isDark} colors={colors} />
              <View style={s.editBtnRow}>
                <Pressable
                  style={[s.primaryBtn, s.editBtnFlex, { backgroundColor: '#D4A017', opacity: saving ? 0.6 : 1 }]}
                  onPress={handleSave}
                  disabled={saving}>
                  {saving
                    ? <ActivityIndicator color="#fff" size="small" />
                    : <Text style={[s.primaryBtnText, { color: '#fff' }]}>Save</Text>}
                </Pressable>
                <Pressable
                  style={[s.secondaryBtn, s.editBtnFlex, { borderColor: isDark ? '#3a2818' : '#ddd' }]}
                  onPress={handleCancelEdit}>
                  <Text style={[s.secondaryBtnText, { color: colors.subtext }]}>Cancel</Text>
                </Pressable>
              </View>
              {loggedAlbum?.isRelistened ? (
                <Pressable
                  style={({ pressed }) => [s.removeListendBtn, { opacity: pressed ? 0.7 : 1 }]}
                  onPress={() => {
                    Alert.alert(
                      'Undo Last Re-listen',
                      'Remove your most recent re-listen? Your previous rating and review will be restored.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Undo',
                          style: 'destructive',
                          onPress: async () => {
                            await undoLastReListenEntry(myAlbumId);
                            setEditMode(false);
                          },
                        },
                      ]
                    );
                  }}>
                  <FontAwesome name="undo" size={13} color="#8B1A1A" />
                  <Text style={s.removeListendBtnText}>Undo Last Re-listen</Text>
                </Pressable>
              ) : (
                <Pressable
                  style={({ pressed }) => [s.removeListendBtn, { opacity: pressed ? 0.7 : 1 }]}
                  onPress={() => {
                    Alert.alert(
                      'Remove from Listend',
                      `Remove "${albumTitle}" from your Listend?`,
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Remove',
                          style: 'destructive',
                          onPress: () => { removeLoggedAlbum(myAlbumId); router.back(); },
                        },
                      ]
                    );
                  }}>
                  <FontAwesome name="trash" size={13} color="#8B1A1A" />
                  <Text style={s.removeListendBtnText}>Remove from Listend</Text>
                </Pressable>
              )}
            </View>
          ) : (
            // Everything about the listen you already logged lives in this
            // card — Edit changes what's in it. Logging a new listen is the
            // "Listen again" button below, with the other actions.
            <View style={[s.yourListenCard, { backgroundColor: sectionBg, borderColor }]}>
              <View style={s.yourListenHeader}>
                <Text style={[s.yourListenLabel, { color: colors.subtext }]} numberOfLines={1}>
                  {loggedAlbum?.isRelistened ? 'Latest listen' : 'Your listen'} · {formatLoggedDate(loggedAlbum!.lastListenedAt ?? loggedAlbum!.dateLogged)}
                </Text>
                {canShareReview && (
                  <Pressable
                    onPress={() => setShareOpen(true)}
                    hitSlop={10}
                    accessibilityLabel="Share your review"
                    style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                    <ShareIcon size={17} color="#D4A017" />
                  </Pressable>
                )}
              </View>
              <View style={s.yourListenRow}>
                {(loggedAlbum!.lastRating ?? loggedAlbum!.rating) >= 1 ? (
                  <View style={s.yourListenRating}>
                    <FontAwesome name="volume-up" size={14} color="#D4A017" />
                    <MiniRatingBar rating={loggedAlbum!.lastRating ?? loggedAlbum!.rating} isDark={isDark} />
                  </View>
                ) : (
                  <Text style={[s.yourListenEmpty, { color: colors.subtext }]}>No rating yet</Text>
                )}
                <Pressable
                  onPress={handleStartEdit}
                  hitSlop={10}
                  accessibilityLabel={loggedAlbum?.isRelistened ? 'Edit your latest listen' : 'Edit your listen'}
                  style={({ pressed }) => [s.yourListenEdit, { opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="pencil" size={12} color={colors.subtext} />
                  <Text style={[s.yourListenEditText, { color: colors.subtext }]}>Edit</Text>
                </Pressable>
              </View>
              {ownReview?.text ? (
                <Text style={[s.yourListenReview, { color: colors.text }]} numberOfLines={3}>"{ownReview.text}"</Text>
              ) : null}
              {loggedAlbum?.isRelistened && (
                <Pressable
                  onPress={async () => {
                    if (!user?.id || historyLoading) return;
                    setHistoryLoading(true);
                    const entries = await fetchAlbumListenHistory(user.id, myAlbumId);
                    setHistoryLoading(false);
                    if (entries) setListenHistory({
                      album: { id: myAlbumId, title: albumTitle, artist: albumArtist, year: albumYear, artworkUrl: albumArtwork || loggedAlbum?.artworkUrl },
                      entries,
                    });
                    else Alert.alert("Couldn't load your listens", 'Check your connection and try again.');
                  }}
                  hitSlop={8}
                  style={({ pressed }) => [s.yourListenHistory, { borderTopColor: borderColor, opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="repeat" size={12} color="#D4A017" />
                  <Text style={s.yourListenHistoryText}>
                    {(loggedAlbum.reListenCount ?? 0) + 1} listens · See history
                  </Text>
                  {historyLoading
                    ? <ActivityIndicator size="small" color="#D4A017" style={{ marginLeft: 'auto' }} />
                    : <FontAwesome name="chevron-right" size={11} color={colors.subtext} style={{ marginLeft: 'auto' }} />}
                </Pressable>
              )}
            </View>
          )
        ) : (
          <View style={s.ctaRow}>
            <Pressable
              style={({ pressed }) => [s.listenBtn, s.ctaFlex, s.ctaCompact, { backgroundColor: '#D4A017', borderColor: '#D4A017', opacity: pressed ? 0.8 : 1 }]}
              onPress={handleLog}>
              <FontAwesome name="headphones" size={16} color="#fff" />
              <Text style={[s.listenBtnText, s.ctaCompactText, { color: '#fff' }]}>Listen</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.secondaryBtn, s.ctaFlex, s.ctaCompact, { borderColor: '#D4A017', opacity: pressed ? 0.7 : 1 }]}
              onPress={handleWantToListen}>
              <FontAwesome name={isWanted ? 'bookmark' : 'bookmark-o'} size={14} color="#D4A017" />
              <Text style={[s.secondaryBtnText, { color: '#D4A017' }]}>
                {isWanted ? 'Saved' : 'Want to Listen'}
              </Text>
            </Pressable>
          </View>
        )}

        {/* ── 3b. Logged: Listen again + Listen on, in the same row the
             Listen / Want to Listen buttons use before you've logged it.
             Hidden while editing to cut clutter. ─────────────────────────── */}
        {isLogged && !editMode && (
          <View style={s.ctaRow}>
            <Pressable
              style={({ pressed }) => [s.listenBtn, s.ctaFlex, s.ctaCompact, { backgroundColor: '#D4A017', borderColor: '#D4A017', opacity: pressed ? 0.8 : 1 }]}
              onPress={handleReListenPressed}>
              <FontAwesome name="repeat" size={15} color="#fff" />
              <Text style={[s.listenBtnText, s.ctaCompactText, { color: '#fff' }]}>Listen again</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.secondaryBtn, s.ctaFlex, s.ctaCompact, { borderColor: '#D4A017', opacity: pressed ? 0.7 : 1 }]}
              onPress={handleStream}>
              <FontAwesome name="music" size={14} color="#D4A017" />
              <Text style={[s.secondaryBtnText, { color: '#D4A017' }]}>Listen on</Text>
            </Pressable>
          </View>
        )}

        {/* ── 3c. Not logged: Listen on under Listen / Want to Listen ─────── */}
        {!isLogged && (
          <Pressable
            style={({ pressed }) => [s.streamBtn, s.ctaCompact, { borderColor: '#D4A017', opacity: pressed ? 0.7 : 1 }]}
            onPress={handleStream}>
            <FontAwesome name="music" size={15} color="#D4A017" />
            <Text style={[s.streamBtnText, { color: '#D4A017' }]}>Listen on</Text>
          </Pressable>
        )}

        {/* ── 4. Community Rating — right above Reviews ──────────────────────── */}
        <CommunityRatingSection
          isDark={isDark}
          colors={colors}
          sectionBg={sectionBg}
          borderColor={borderColor}
          ratings={ratingsReady ? communityRatings : []}
        />

        {/* ── 5. Reviews ────────────────────────────────────────────────────── */}
        <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
          <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0, marginBottom: 12 }]}>Reviews</Text>
          <FlatList
            horizontal
            data={previewReviews}
            keyExtractor={item => item.id}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[s.reviewsScroll, { alignItems: 'stretch' }]}
            style={s.reviewsScrollView}
            ListEmptyComponent={reviewsLoaded ? (
              <Text style={[s.emptyText, { color: mutedText, textAlign: 'left', paddingVertical: 8 }]}>
                No reviews yet. Be the first!
              </Text>
            ) : (
              <ActivityIndicator size="small" color="#D4A017" style={{ paddingVertical: 8 }} />
            )}
            renderItem={({ item }) => (
              <AlbumReviewCard
                review={item}
                liked={reviewLikesMap.get(item.id)?.liked ?? false}
                onLike={() => handleToggleLike(item)}
                onPress={() => handleReviewCardPress(item)}
                onUsernamePress={(username) => navigateToProfile(username, router)}
                onAuthorPress={(userId) => router.push({ pathname: '/user-profile', params: { userId } } as any)}
                onCommentCountPress={() => handleReviewCommentCountPress(item)}
                commentCount={commentsMap.has(item.id) ? (commentsMap.get(item.id)?.length ?? 0) : item.commentCount}
                currentLikeCount={reviewLikesMap.get(item.id)?.count ?? item.likeCount}
                isDark={isDark}
                colors={colors}
                borderColor={borderColor}
              />
            )}
            ListFooterComponent={
              <Pressable
                style={({ pressed }) => [
                  s.reviewCard,
                  s.showMoreCard,
                  { backgroundColor: isDark ? '#2e2018' : '#fff', borderColor, opacity: pressed ? 0.7 : 1 },
                ]}
                onPress={() => setShowAllReviews(true)}>
                <FontAwesome name="comments" size={22} color={isDark ? '#7a5535' : '#a07850'} />
                <Text style={[s.showMoreText, { color: colors.subtext }]}>See{'\n'}More</Text>
              </Pressable>
            }
          />
        </View>

        {/* ── 6. Friends ────────────────────────────────────────────────────── */}
        {friendActivity.length > 0 && (
          <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
            <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0, marginBottom: 12 }]}>
              Friends
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -4 }}>
              <View style={{ flexDirection: 'row', gap: 16, paddingHorizontal: 4, paddingBottom: 2 }}>
                {friendActivity.map((friend, fi) => {
                  const initials = friend.username.slice(0, 2).toUpperCase();
                  const isWant   = friend.status === 'wantToListen';

                  const hasReListens   = (friend.reListenCount ?? 0) > 0;
                  const displayRating  = hasReListens ? (friend.reListenRating ?? friend.rating) : friend.rating;
                  const displayReview  = hasReListens ? (friend.reListenReview ?? friend.review) : friend.review;
                  const displayDate    = hasReListens ? (friend.reListenAt ?? friend.listenedAt) : friend.listenedAt;
                  const hasAnyReview   = !!(displayReview ?? friend.review);

                  function handleFriendPress() {
                    if (isWant) {
                      navigateToProfile(friend.username, router);
                      return;
                    }
                    // Must be the real `{userId}_{spotifyId}` — likes, comments and the
                    // notifications they send are all keyed on it, and a tapped
                    // notification resolves the album from that spotifyId. A title
                    // slug here sent people to a blank album page.
                    const communityMatch = communityReviews.find(r => r.userId === friend.userId);
                    const reviewId = communityMatch?.id
                      ?? (friend.spotifyId ? `${friend.userId}_${friend.spotifyId}` : `${friend.userId}_${myAlbumId}`);
                    const fakeReview: CommunityReview = {
                      id:           reviewId,
                      userId:       friend.userId,
                      username:     friend.username,
                      displayName:  friend.displayName ?? null,
                      avatarUrl:    friend.avatarUrl ?? undefined,
                      isPro:        friend.isPro ?? false,
                      rating:       displayRating,
                      text:         displayReview,
                      listenedAt:   displayDate,
                      dateStr:      displayDate
                        ? new Date(displayDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
                        : undefined,
                      likeCount:    communityMatch?.likeCount ?? 0,
                      commentCount: communityMatch?.commentCount ?? 0,
                    };
                    openReview(fakeReview, false);
                  }

                  return (
                    <Pressable
                      key={`${friend.userId}-${fi}`}
                      onPress={handleFriendPress}
                      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1, alignItems: 'center', gap: 6 })}>
                      {/* Avatar */}
                      <View style={{ position: 'relative' }}>
                        <View style={[
                          s.friendAvatar,
                          { backgroundColor: avatarColor(friend.username), overflow: 'hidden' },
                        ]}>
                          {friend.avatarUrl
                            ? <ExpoImage source={{ uri: friend.avatarUrl }} style={[StyleSheet.absoluteFill, { borderRadius: 24 }]} contentFit="cover" cachePolicy="disk" />
                            : <Text style={s.friendAvatarText}>{initials}</Text>
                          }
                        </View>
                        {isWant && (
                          <View style={s.friendWantBadge}>
                            <FontAwesome name="bookmark" size={8} color="#fff" />
                          </View>
                        )}
                        {!isWant && displayRating > 0 && (
                          <View style={s.friendRatingBadge}>
                            <Text style={s.friendRatingText}>{displayRating}</Text>
                          </View>
                        )}
                        {hasAnyReview && (
                          <View style={s.friendPenBadge}>
                            <FontAwesome name="quote-left" size={7} color="#fff" />
                          </View>
                        )}
                        {hasReListens && (
                          <View style={s.friendRelistenBadge}>
                            <FontAwesome name="repeat" size={7} color="#fff" />
                          </View>
                        )}
                      </View>
                      {/* Username */}
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                        <Text style={[s.friendUsername, { color: colors.subtext }]} numberOfLines={1}>
                          {handleOrName(friend.username, friend.displayName, friend.userId)}
                        </Text>
                        {friend.isPro && <ProBadge size="xs" />}
                      </View>
                      {/* Status label */}
                      {isWant && (
                        <Text style={[s.friendStatusLabel, { color: mutedText }]}>wants to listen</Text>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        )}

        {/* ── 7. Tracklist ──────────────────────────────────────────────────── */}
        <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
          <View style={s.tracklistHeader}>
            <View>
              <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0, marginBottom: 0 }]}>Tracklist</Text>
              {tracks && tracks.length > 0 && (
                <Text style={[s.runtimeText, { color: colors.subtext, marginTop: 3 }]}>
                  {tracks.length} tracks · {formatRuntime(tracks.reduce((sum, t) => sum + t.durationMs, 0))}
                </Text>
              )}
            </View>
            {tracks && tracks.length > 0 && (
              <View style={[s.trackToggle, { borderColor }]}>
                {(['listend', 'mine'] as const).map(k => {
                  const active = trackView === k;
                  return (
                    <Pressable
                      key={k}
                      onPress={() => setTrackView(k)}
                      style={[s.trackToggleBtn, active && { backgroundColor: '#D4A017' }]}>
                      <Text style={[s.trackToggleText, { color: active ? '#fff' : colors.subtext }]}>
                        {k === 'mine' ? 'Mine' : 'Listend'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
          {tracks && tracks.length > 0 && trackView === 'mine' && !tracks.some(t => getSongReview({ id: t.id, title: t.title, artist: albumArtist })) && (
            <Text style={[s.trackHint, { color: mutedText }]}>Tap a track to rate or review it</Text>
          )}
          {tracksLoading ? (
            <ActivityIndicator size="small" color="#D4A017" style={{ marginVertical: 16 }} />
          ) : tracks && tracks.length > 0 ? (
            tracks.map(track => {
              const mine      = getSongReview({ id: track.id, title: track.title, artist: albumArtist });
              const average   = withOwnRating(trackStats.get(track.id), mine?.rating);
              const community = average?.revealed ? average : null;
              // People (not you, not blocked) who wrote a review of this track.
              const reviewCount = trackReviewCounts.get(track.id) ?? 0;
              const showMine  = trackView === 'mine';
              return (
                <Pressable
                  key={track.id}
                  onPress={() => openSongPage(router, {
                    id:         track.id,
                    title:      track.title,
                    artist:     albumArtist,
                    albumId,
                    albumTitle,
                    artworkUrl: albumArtwork || undefined,
                    durationMs: track.durationMs,
                  })}
                  style={({ pressed }) => [s.trackRow, { borderBottomColor: borderColor, opacity: pressed ? 0.6 : 1 }]}>
                  <Text style={[s.trackNumber, { color: mutedText }]}>{track.number}</Text>
                  <View style={s.trackInfo}>
                    <View style={s.trackTitleRow}>
                      <Text style={[s.trackTitle, { color: colors.text }]} numberOfLines={1}>
                        {track.title}
                      </Text>
                      {showMine && mine?.isFavorite && <Ionicons name="trophy" size={12} color="#D4A017" />}
                      {/* ❝ N — how many people wrote a review (❝ = review across the app). Inline so
                          rows stay one line; the title truncates first. */}
                      {!showMine && reviewCount > 0 && (
                        <View style={s.trackReviewCount}>
                          <FontAwesome name="quote-left" size={9} color={colors.subtext} />
                          <Text style={[s.trackReviewCountText, { color: colors.subtext }]}>{reviewCount}</Text>
                        </View>
                      )}
                    </View>
                    {track.featuredArtists.length > 0 && (
                      <Text style={[s.trackFeat, { color: colors.subtext }]} numberOfLines={1}>
                        feat. {track.featuredArtists.join(', ')}
                      </Text>
                    )}
                  </View>
                  {showMine ? (
                    mine && mine.rating > 0 && (
                      <View style={s.trackMyRating}>
                        <CompactRating value={mine.rating} />
                      </View>
                    )
                  ) : (
                    community && (
                      <View style={s.trackMyRating}>
                        <CompactRating value={community.avg} average />
                      </View>
                    )
                  )}
                  <Text style={[s.trackDuration, { color: colors.subtext }]}>
                    {formatDuration(track.durationMs)}
                  </Text>
                </Pressable>
              );
            })
          ) : (
            <Text style={[s.emptyText, { color: mutedText }]}>No tracks available</Text>
          )}
        </View>

        {/* ── Credits ───────────────────────────────────────────────────────── */}
        {genius && (genius.credits?.length || genius.producers?.length || genius.writers?.length) ? (() => {
          const PRODUCED_RE = /produced/i;
          const WRITTEN_RE  = /written|lyric/i;

          const pinnedRows: { label: string; artists: string[] }[] = [
            ...(genius.producers?.length ? [{ label: 'Produced By', artists: genius.producers }] : []),
            ...(genius.writers?.length   ? [{ label: 'Written By',  artists: genius.writers   }] : []),
          ];
          const extraRows = (genius.credits ?? []).filter(
            row => !PRODUCED_RE.test(row.label) && !WRITTEN_RE.test(row.label)
          );
          const allRows = [...pinnedRows, ...extraRows];
          if (!allRows.length) return null;

          const PREVIEW = 2;
          const visibleRows = creditsExpanded ? allRows : allRows.slice(0, PREVIEW);
          const hasMore = allRows.length > PREVIEW;

          return (
            <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
              <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0 }]}>Credits</Text>
              {visibleRows.map((row, i) => (
                <View key={i} style={[s.creditRow, i < visibleRows.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: borderColor }]}>
                  <Text style={[s.creditLabel, { color: colors.subtext }]}>{row.label}</Text>
                  <Text style={[s.creditValue, { color: colors.text }]}>{row.artists.join(', ')}</Text>
                </View>
              ))}
              {hasMore && (
                <Pressable onPress={() => setCreditsExpanded(v => !v)} style={s.creditsToggle}>
                  <Text style={s.creditsToggleText}>
                    {creditsExpanded ? 'See Less' : `See More (${allRows.length - PREVIEW} more)`}
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })() : null}

        {/* ── Similar Albums ────────────────────────────────────────────────── */}
        {similar && similar.length > 0 && (
          <View style={[s.section, { backgroundColor: sectionBg, borderColor }]}>
            <Text style={[s.sectionLabel, { color: colors.subtext, marginTop: 0 }]}>Similar Albums</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -4 }}>
              {similar.map(album => (
                <Pressable
                  key={album.id}
                  style={({ pressed }) => [s.similarCard, { opacity: pressed ? 0.7 : 1 }]}
                  onPress={() => router.push({
                    pathname: '/album-detail',
                    params: { id: album.id, title: album.title, artist: album.artist, year: String(album.year), artworkUrl: album.artworkUrl },
                  })}>
                  {album.artworkUrl ? (
                    <ExpoImage source={{ uri: album.artworkUrl }} style={s.similarArt} contentFit="cover" cachePolicy="disk" transition={200} />
                  ) : (
                    <View style={[s.similarArt, { backgroundColor: isDark ? '#2a1e14' : '#e0e0e0', justifyContent: 'center', alignItems: 'center' }]}>
                      <FontAwesome name="music" size={20} color="#7a5535" />
                    </View>
                  )}
                  <Text style={[s.similarTitle, { color: colors.text }]} numberOfLines={1}>{album.title}</Text>
                  <Text style={[s.similarArtist, { color: colors.subtext }]} numberOfLines={1}>{album.artist}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

      </ScrollView>

      {/* ── Single review modal (focused, home-page style) ───────────────────── */}
      {expandedAlbumReview && (
        <AlbumSingleReviewModal
          review={expandedAlbumReview}
          albumTitle={albumTitle}
          albumArtist={albumArtist}
          albumYear={albumYear}
          albumArtwork={albumArtwork}
          liked={reviewLikesMap.get(expandedAlbumReview.id)?.liked ?? false}
          currentLikeCount={reviewLikesMap.get(expandedAlbumReview.id)?.count}
          onLike={() => handleToggleLike(expandedAlbumReview)}
          comments={commentsMap.get(expandedAlbumReview.id) ?? []}
          commentsExpanded={singleReviewCommentsOpen}
          onToggleComments={() => setSingleReviewCommentsOpen(prev => !prev)}
          onAddComment={(body, parentId, u, rtu, av) => handleAddComment(expandedAlbumReview.id, body, parentId, u, rtu, av)}
          onClose={() => { setExpandedAlbumReview(null); setSingleReviewCommentsOpen(false); }}
          onReport={expandedAlbumReview.userId !== user?.id ? () => reportContent({
            contentType: 'review',
            contentId: expandedAlbumReview.id,
            reportedUser: expandedAlbumReview.userId,
            label: 'review',
          }) : undefined}
          onUsernamePress={(username) => { setExpandedAlbumReview(null); setSingleReviewCommentsOpen(false); navigateToProfile(username, router); }}
          onAuthorPress={(userId) => { setExpandedAlbumReview(null); setSingleReviewCommentsOpen(false); router.push({ pathname: '/user-profile', params: { userId } } as any); }}
          highlightCommentId={params.highlightCommentId}
          isDark={isDark}
          colors={colors}
        />
      )}

      {/* ── All Reviews modal ────────────────────────────────────────────────── */}
      <Modal
        visible={showAllReviews}
        animationType="slide"
        onRequestClose={() => { setShowAllReviews(false); setHighlightedReviewId(null); setExpandedCommentsId(null); }}>
        <View style={[s.allReviewsModal, { backgroundColor: colors.background }]}>

          {/* Header */}
          <View style={[s.allReviewsHeader, { borderBottomColor: isDark ? '#2a1e14' : '#eee' }]}>
            <Text style={[s.allReviewsTitle, { color: colors.text }]}>Reviews</Text>
            <Pressable
              onPress={() => { setShowAllReviews(false); setHighlightedReviewId(null); setExpandedCommentsId(null); }}
              hitSlop={12}
              style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
              <FontAwesome name="times" size={20} color={colors.subtext} />
            </Pressable>
          </View>

          {/* Tabs */}
          <View style={[s.reviewTabRow, { borderBottomColor: isDark ? '#2a1e14' : '#eee' }]}>
            {(['all', 'friends', 'own'] as ReviewTab[]).map(tab => {
              const labels: Record<ReviewTab, string> = { all: 'All', friends: 'Friends', own: 'Your Review' };
              const active = reviewTab === tab;
              return (
                <Pressable key={tab} onPress={() => setReviewTab(tab)} style={s.reviewTabBtn}>
                  <Text style={[s.reviewTabText, { color: active ? '#D4A017' : colors.subtext }]}>{labels[tab]}</Text>
                  {active && <View style={s.reviewTabUnderline} />}
                </Pressable>
              );
            })}
          </View>

          {/* Sort bar — hidden on "Your Review" tab */}
          {reviewTab !== 'own' && (
            <View style={[s.reviewSortRow, { borderBottomColor: isDark ? '#2a1e14' : '#eee' }]}>
              {(['popular', 'newest', 'rating'] as ReviewSort[]).map(sort => {
                const labels: Record<ReviewSort, string> = { popular: 'Most Popular', newest: 'Newest', rating: 'Top Rated' };
                const active = reviewSort === sort;
                return (
                  <Pressable
                    key={sort}
                    onPress={() => setReviewSort(sort)}
                    style={[s.reviewSortChip, active && { backgroundColor: '#D4A017' }, !active && { borderColor: isDark ? '#3a2818' : '#ddd', borderWidth: 1 }]}>
                    <Text style={[s.reviewSortText, { color: active ? '#fff' : colors.subtext }]}>{labels[sort]}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Virtualised: a popular album has 700+ reviews, and mounting every
              card at once froze the modal for seconds on open. */}
          <FlatList
            data={modalReviews}
            keyExtractor={r => r.id}
            extraData={[reviewLikesMap, commentsMap, expandedCommentsId, highlightedReviewId]}
            initialNumToRender={6}
            maxToRenderPerBatch={8}
            windowSize={9}
            contentContainerStyle={[s.allReviewsList, { paddingHorizontal: 16 }]}
            ItemSeparatorComponent={ReviewListGap}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={[s.emptyText, { color: mutedText, textAlign: 'center', paddingVertical: 32 }]}>
                {reviewTab === 'own' ? 'You haven\'t logged this album yet.' : reviewTab === 'friends' ? 'None of your friends have reviewed this album.' : 'No reviews yet.'}
              </Text>
            }
            renderItem={({ item: r }) => (
              <AlbumReviewCard
                review={r}
                liked={reviewLikesMap.get(r.id)?.liked ?? false}
                onLike={() => handleToggleLike(r)}
                onUsernamePress={(username) => { setShowAllReviews(false); navigateToProfile(username, router); }}
                onAuthorPress={(userId) => { setShowAllReviews(false); router.push({ pathname: '/user-profile', params: { userId } } as any); }}
                onCommentCountPress={() => handleToggleComments(r.id)}
                commentCount={commentsMap.has(r.id) ? (commentsMap.get(r.id)?.length ?? 0) : r.commentCount}
                currentLikeCount={reviewLikesMap.get(r.id)?.count ?? r.likeCount}
                comments={commentsMap.get(r.id) ?? []}
                commentsExpanded={expandedCommentsId === r.id}
                onAddComment={(body, parentId, u, rtu, av) => handleAddComment(r.id, body, parentId, u, rtu, av)}
                isDark={isDark}
                colors={colors}
                borderColor={borderColor}
                isOwn={r.userId === user?.id}
                fullWidth
                highlighted={r.id === highlightedReviewId}
                shareAlbum={{ title: albumTitle, artist: albumArtist, year: albumYear || undefined, artworkUrl: albumArtwork || undefined }}
              />
            )}
          />
        </View>
      </Modal>

      {/* ── Streaming links sheet ────────────────────────────────────────────── */}
      <Modal visible={showStreamSheet} transparent animationType="slide" onRequestClose={() => setShowStreamSheet(false)}>
        <Pressable style={s.modalOverlay} onPress={() => setShowStreamSheet(false)}>
          <Pressable style={[s.modalSheet, { backgroundColor: isDark ? '#141414' : '#fff' }]} onPress={() => {}}>
            <View style={s.modalHandle} />
            <Text style={[s.modalTitle, { color: colors.text }]}>Listen on…</Text>
            {([
              { key: 'appleMusic'   as const, label: 'Apple Music',   icon: 'apple'        as const, color: '#FC3C44' },
              { key: 'spotify'      as const, label: 'Spotify',       icon: 'spotify'      as const, color: '#1DB954' },
              { key: 'youtubeMusic' as const, label: 'YouTube Music', icon: 'youtube-play' as const, color: '#FF0000' },
              { key: 'amazonMusic'  as const, label: 'Amazon Music',  icon: 'amazon'       as const, color: '#00A8E1' },
            ])
              .filter(p => p.key !== 'appleMusic'  || !isManualAlbum)
              .map(platform => {
              const isAmazon  = platform.key === 'amazonMusic';
              const loading   = isAmazon && (amazonFetching || amazonTapped);
              const onPress   = isAmazon
                ? handleAmazonPress
                : () => { Linking.openURL(streamLinks[platform.key]!); setShowStreamSheet(false); };
              return (
                <Pressable
                  key={platform.key}
                  style={({ pressed }) => [s.streamPlatformRow, { borderBottomColor: isDark ? '#2a1e14' : '#f0f0f0', opacity: pressed ? 0.6 : 1 }]}
                  onPress={onPress}>
                  <FontAwesome name={platform.icon} size={20} color={platform.color} />
                  <Text style={[s.streamPlatformLabel, { color: colors.text }]}>{platform.label}</Text>
                  {loading
                    ? <ActivityIndicator size="small" color={platform.color} />
                    : <FontAwesome name="chevron-right" size={13} color={colors.subtext} />}
                </Pressable>
              );
            })}
          </Pressable>
        </Pressable>
      </Modal>

      {/* ── Playlist picker modal ─────────────────────────────────────────────── */}
      <Modal visible={showPlaylists} transparent animationType="slide" onRequestClose={() => setShowPlaylists(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={s.modalOverlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowPlaylists(false)} />
          <View style={[s.modalSheet, { backgroundColor: isDark ? '#141414' : '#fff' }]}>
            <View style={s.modalHandle} />
            <Text style={[s.modalTitle, { color: colors.text }]}>Add to Playlist</Text>
            {playlists.length === 0 ? (
              <View style={s.modalEmpty}>
                <Text style={[s.modalEmptyText, { color: colors.subtext }]}>
                  No playlists yet. Create one from the Playlists tab.
                </Text>
              </View>
            ) : (
              playlists.map(playlist => {
                const inPlaylist = playlist.albumIds.includes(myAlbumId);
                return (
                  <Pressable
                    key={playlist.id}
                    onPress={() => { inPlaylist ? removeAlbumFromPlaylist(playlist.id, myAlbumId) : addAlbumToPlaylist(playlist.id, myAlbumId, { title: albumTitle, artist: albumArtist, year: albumYear, artworkUrl: albumArtwork }); }}
                    style={({ pressed }) => [s.playlistRow, { borderBottomColor: isDark ? '#2a1e14' : '#f5e6c8', opacity: pressed ? 0.6 : 1 }]}>
                    <View style={s.playlistRowText}>
                      <Text style={[s.playlistRowName, { color: colors.text }]} numberOfLines={1}>{playlist.name}</Text>
                      <Text style={[s.playlistRowCount, { color: colors.subtext }]}>{playlist.albumIds.length} albums</Text>
                    </View>
                    <View style={[s.checkBox, inPlaylist && s.checkBoxActive]}>
                      {inPlaylist && <FontAwesome name="check" size={11} color="#fff" />}
                    </View>
                  </Pressable>
                );
              })
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <SendAlbumSheet
        visible={showSendSheet}
        album={{ id: albumId, title: albumTitle, artist: albumArtist, artworkUrl: albumArtwork, ...(albumYear ? { year: albumYear } : {}) }}
        isDark={isDark}
        colors={colors}
        onClose={() => setShowSendSheet(false)}
      />


      {showEditDateModal && loggedAlbum && (
        <EditListenDateModal
          album={loggedAlbum}
          isDark={isDark}
          colors={colors}
          onClose={() => setShowEditDateModal(false)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { alignItems: 'center', paddingTop: 36, paddingHorizontal: 20, paddingBottom: 48 },

  // Header
  artwork: { width: 180, height: 180, borderRadius: 10, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.35, shadowRadius: 20 },
  artworkPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  artworkInitial: { color: 'rgba(255,255,255,0.7)', fontSize: 60, fontWeight: '700' },
  title: { marginTop: 20, fontSize: 20, fontWeight: '700', textAlign: 'center', letterSpacing: -0.5 },
  artist: { marginTop: 4, fontSize: 14, fontWeight: '500', textAlign: 'center' },

  metaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6, marginTop: 12 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 100 },
  pillText: { fontSize: 11, fontWeight: '500' },
  listeners: { fontSize: 12, alignSelf: 'center' },

  // Section label
  sectionLabel: { marginTop: 24, alignSelf: 'flex-start', fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 10 },

  // Content sections
  section: { width: '100%', marginTop: 20, borderRadius: 14, padding: 16, borderWidth: StyleSheet.hairlineWidth },

  // About
  bioText: { fontSize: 13, lineHeight: 19 },
  bioToggle: { color: '#D4A017', fontSize: 13, fontWeight: '500', marginTop: 6 },

  // Log / Edit buttons
  ctaRow: { flexDirection: 'row', gap: 10, width: '100%', marginTop: 20 },
  // Listen / Want to Listen / Listen again / Listen on — slimmer than the old 50pt blocks.
  ctaCompact: { height: 42, borderRadius: 10 },
  ctaCompactText: { fontSize: 15 },
  ctaFlex: { flex: 1, marginTop: 0 },
  primaryBtn: { marginTop: 20, width: '100%', height: 50, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  primaryBtnText: { fontSize: 16, fontWeight: '600' },
  secondaryBtn: { height: 50, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderWidth: 1 },
  secondaryBtnText: { fontSize: 15, fontWeight: '500' },

  // Listen CTA (unlogged)
  listenBtn: { height: 50, borderRadius: 12, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderWidth: 1 },
  listenBtnText: { fontSize: 16, fontWeight: '600' },

  // Listend badge (logged)

  // Logged / edit
  yourListenCard: { width: '100%', marginTop: 20, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, gap: 10 },
  yourListenHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  yourListenLabel: { flexShrink: 1, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.2 },
  yourListenRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  yourListenRating: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  yourListenEmpty: { fontSize: 14 },
  yourListenEdit: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 },
  yourListenEditText: { fontSize: 14, fontWeight: '500' },
  yourListenReview: { fontSize: 14, fontStyle: 'italic', lineHeight: 20 },
  yourListenHistory: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, marginTop: 2 },
  yourListenHistoryText: { color: '#D4A017', fontSize: 13, fontWeight: '600' },

  editBlock: { width: '100%', marginTop: 16 },
  editDateRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: 10, paddingHorizontal: 12,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: 10, marginBottom: 20,
  },
  editDateLabel: { fontSize: 13, fontWeight: '500' },
  editDateBtn: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  editDateBtnText: { fontSize: 13, fontWeight: '700', color: '#D4A017' },
  editBtnRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  editBtnFlex: { flex: 1, marginTop: 0 },
  removeListendBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#8B1A1A' },
  removeListendBtnText: { color: '#8B1A1A', fontWeight: '600', fontSize: 14 },
  removeListendBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12, paddingVertical: 12, borderRadius: 10, borderWidth: 1, borderColor: '#8B1A1A' },
  removeListendBtnText: { color: '#8B1A1A', fontWeight: '600', fontSize: 14 },

  // Rating picker
  ratingContainer: { width: '100%', marginTop: 10 },
  ratingRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  barsTrack: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, paddingBottom: 2, height: 44 },
  bar: { flex: 1, borderRadius: 2 },
  ratingHint: { marginTop: 10, fontSize: 13, textAlign: 'center', height: 18 },
  ratingNumBox: { width: 30, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 },
  ratingNumLarge: { fontSize: 20, fontWeight: '700' },
  ratingNumBox: { width: 30, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 2 },
  ratingNumLarge: { fontSize: 20, fontWeight: '700' },

  // Review input
  reviewInput: { width: '100%', minHeight: 90, marginTop: 10, borderRadius: 10, borderWidth: 1, padding: 12, fontSize: 15, lineHeight: 22 },
  charCount: { alignSelf: 'flex-end', fontSize: 12, marginTop: 4 },

  // Mini rating bar (logged date row)
  miniBarRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  miniBarNum: { fontSize: 13, fontWeight: '700', lineHeight: 15 },

  // Community Rating (volume bar style)
  communityRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 16 },
  communityAvgBlock: { alignItems: 'flex-start', minWidth: 52 },
  communityAvg: { fontSize: 38, fontWeight: '700', letterSpacing: -1, lineHeight: 44 },
  communityAvgSub: { fontSize: 11, marginTop: 2 },
  communityVolumeWrap: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  communityVolumeTrack: { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  communityVolumeBar: { flex: 1, borderRadius: 2 },

  // Reviews
  reviewsScrollView: { marginHorizontal: -4 },
  reviewsScroll: { paddingHorizontal: 4, gap: 10 },
  reviewCard: {
    width: 210,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 12,
    gap: 8,
  },
  reviewCardOwn: { borderLeftWidth: 2, borderLeftColor: '#D4A017' },
  reviewCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reviewCardUsername: { fontSize: 13, fontWeight: '700', flex: 1, marginRight: 8 },
  ratingBadge: { backgroundColor: '#D4A017', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, minWidth: 26, alignItems: 'center' },
  ratingBadgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  reviewCardText: { fontSize: 13, lineHeight: 19 },
  reviewCardNoText: { fontSize: 13, fontStyle: 'italic' },
  reviewCardDate: { fontSize: 11, marginTop: 2 },
  reviewCardLikeRow: { marginTop: 2 },
  reviewCardLikeBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  reviewCardLikeCount: { fontSize: 11, fontWeight: '600' },

  // Show More card
  showMoreCard: { justifyContent: 'center', alignItems: 'center', gap: 8, alignSelf: 'stretch', flex: 1 },
  showMoreText: { fontSize: 12, fontWeight: '600', textAlign: 'center', lineHeight: 17 },

  // Friends section
  friendAvatar:      { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  friendAvatarText:  { color: '#fff', fontSize: 15, fontWeight: '700' },
  friendUsername:    { fontSize: 11, maxWidth: 56, textAlign: 'center' },
  friendStatusLabel: { fontSize: 10, marginTop: -4 },
  friendWantBadge:     { position: 'absolute', bottom: 0, right: 0, width: 16, height: 16, borderRadius: 8, backgroundColor: '#D4A017', alignItems: 'center', justifyContent: 'center' },
  friendRatingBadge:   { position: 'absolute', bottom: -2, left: -4, backgroundColor: '#D4A017', borderRadius: 6, paddingHorizontal: 4, paddingVertical: 1 },
  friendPenBadge:      { position: 'absolute', bottom: -2, left: 16, width: 16, height: 16, borderRadius: 8, backgroundColor: '#D4A017', alignItems: 'center', justifyContent: 'center' },
  friendRelistenBadge: { position: 'absolute', bottom: -2, right: -4, width: 16, height: 16, borderRadius: 8, backgroundColor: '#D4A017', alignItems: 'center', justifyContent: 'center' },
  friendRatingText:  { color: '#fff', fontSize: 9, fontWeight: '700' },

  // All Reviews modal
  allReviewsModal: { flex: 1 },
  allReviewsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 60, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  allReviewsTitle: { fontSize: 18, fontWeight: '700' },
  allReviewsList: { paddingTop: 12, paddingBottom: 40 },

  // Review tabs
  reviewTabRow: { flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  reviewTabBtn: { flex: 1, alignItems: 'center', paddingVertical: 12, position: 'relative' },
  reviewTabText: { fontSize: 13, fontWeight: '600' },
  reviewTabUnderline: { position: 'absolute', bottom: 0, left: '15%', right: '15%', height: 2, backgroundColor: '#D4A017', borderRadius: 1 },

  // Sort chips
  reviewSortRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  reviewSortChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  reviewSortText: { fontSize: 12, fontWeight: '600' },
  allReviewRow: { paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, gap: 6 },
  allReviewTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  allReviewUsername: { fontSize: 14, fontWeight: '700' },
  allReviewText: { fontSize: 14, lineHeight: 21 },
  allReviewNoText: { fontSize: 14, fontStyle: 'italic' },
  allReviewDate: { fontSize: 12, marginTop: 2 },
  allReviewLikeBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', marginTop: 4 },
  allReviewLikeCount: { fontSize: 12, fontWeight: '600' },

  // Tracklist
  tracklistHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  runtimeText: { fontSize: 11, fontWeight: '500' },
  trackRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  trackNumber: { width: 24, fontSize: 13, textAlign: 'right', marginRight: 12 },
  trackInfo: { flex: 1, gap: 2 },
  trackTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trackTitle: { fontSize: 14, fontWeight: '500', flexShrink: 1 },
  // Fixed width so ratings line up in a column down the tracklist.
  trackMyRating: { marginLeft: 10, width: 54, alignItems: 'flex-end' },
  trackReviewCount: { flexDirection: 'row', alignItems: 'center', gap: 3, flexShrink: 0 },
  trackReviewCountText: { fontSize: 12, fontWeight: '600' },
  trackToggle: { flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, padding: 2 },
  trackToggleBtn: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  trackToggleText: { fontSize: 12, fontWeight: '700' },
  trackHint: { fontSize: 12, marginBottom: 6 },
  trackFeat: { fontSize: 12 },
  trackDuration: { fontSize: 13, marginLeft: 12, minWidth: 34, textAlign: 'right', fontVariant: ['tabular-nums'] },
  emptyText: { fontSize: 13, textAlign: 'center', paddingVertical: 16 },

  // Credits
  creditRow: { marginBottom: 8 },
  creditLabel: { fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 2 },
  creditValue: { fontSize: 14 },
  creditsToggle: { marginTop: 6 },
  creditsToggleText: { color: '#D4A017', fontSize: 13, fontWeight: '500' },

  // Similar Albums
  similarCard:   { width: 110, marginHorizontal: 4, gap: 4 },
  similarArt:    { width: 110, height: 110, borderRadius: 8 },
  similarTitle:  { fontSize: 12, fontWeight: '600' },
  similarArtist: { fontSize: 11 },

  // Stream button
  streamBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 44, borderRadius: 12, borderWidth: 1, marginTop: 10 },
  streamBtnText: { fontSize: 15, fontWeight: '600' },

  // Re-listen button

  // Streaming sheet
  streamPlatformRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  streamPlatformLabel: { flex: 1, fontSize: 16, fontWeight: '500' },

  // Stream button
  streamBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%', height: 44, borderRadius: 12, borderWidth: 1, marginTop: 10 },
  streamBtnText: { fontSize: 15, fontWeight: '600' },

  // Streaming sheet
  streamPlatformRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth },
  streamPlatformLabel: { flex: 1, fontSize: 16, fontWeight: '500' },

  // Header button
  headerBtnRow: { flexDirection: 'row', alignItems: 'center' },
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  // Playlist modal
  modalOverlay: { flex: 1, justifyContent: 'flex-end' },
  modalSheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 12, paddingBottom: 40 },
  modalHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#4a3020', alignSelf: 'center', marginBottom: 16 },
  modalTitle: { fontSize: 17, fontWeight: '700', paddingHorizontal: 20, marginBottom: 12 },
  modalEmpty: { paddingHorizontal: 20, paddingVertical: 24 },
  modalEmptyText: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
  playlistRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth },
  playlistRowText: { flex: 1, gap: 2 },
  playlistRowName: { fontSize: 15, fontWeight: '500' },
  playlistRowCount: { fontSize: 12 },
  checkBox: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#7a5535', alignItems: 'center', justifyContent: 'center' },
  checkBoxActive: { backgroundColor: '#D4A017', borderColor: '#D4A017' },
});

// ─── Album review card styles ─────────────────────────────────────────────────

const arc = StyleSheet.create({
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
    marginRight: 8,
  },
  avatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 10, fontWeight: '700' },
  username:     { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  reviewText:   { fontSize: 12, lineHeight: 18, fontStyle: 'italic' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  commentCountBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  commentCountText: {
    fontSize: 11,
    fontWeight: '600',
  },
});

// ─── Comment section styles ───────────────────────────────────────────────────

