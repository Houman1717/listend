import { useEffect, useState, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  FlatList,
  Pressable,
  ActivityIndicator,
  Modal,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { CatalogAlbum, CatalogTrack, CatalogArtist } from '@/context/CatalogService';
import { ReviewComment, CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { openSongPage } from '@/lib/openSong';
import { useAlbums } from '@/context/AlbumsContext';
import { YearInReviewHomeCard } from '@/components/YearInReviewHomeCard';
import { Top5HomeCard } from '@/components/Top5HomeCard';
import { ReviewHomeCard } from '@/components/ReviewHomeCard';
import { YearStorySheet } from '@/components/share/YearStorySheet';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchFriendsActivity, type FriendActivityItem } from '@/lib/friendsFeed';
import { FriendActivityCard, useOpenFriendActivity } from '@/components/FriendsFeed';
import { handleOrName } from '@/lib/userHandle';
import { reviewOwnerId, parseReviewTargetId } from '@/lib/reviewTargets';
import { ReviewShareButton } from '@/components/share/ReviewShareButton';
import { ReviewTrackRatings } from '@/components/ReviewTrackRatings';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { reportContent } from '@/lib/reports';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import {
  PopularReview,
  fetchHomeThisWeek,
} from '@/lib/homeData';
import { useReviewSocial } from '@/hooks/useReviewSocial';
import { loadReviews, type LikeState } from '@/lib/reviewSocial';
import { ProBadge } from '@/components/ProBadge';
import { LikedBy } from '@/components/LikedBy';
import { ProRing } from '@/components/ProRing';
import { SongChartList } from '@/components/SongChartList';
import { RankCorner } from '@/components/ListChrome';
import { MentionText } from '@/components/MentionText';
import { ProHomeCard } from '@/components/ProHomeCard';
import { UpdateHomeCard } from '@/components/UpdateHomeCard';
import { WhatsNewSheet } from '@/components/WhatsNewSheet';
import { PeopleToFollowSection } from '@/components/PeopleToFollowSection';
import { FirstAlbumsHomeCard } from '@/components/FirstAlbumsHomeCard';
import { usePro } from '@/context/ProContext';
import { ListendMark } from '@/components/AlbumGridCard';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useCoverPage } from '@/hooks/useCoverPage';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { SectionTitle } from '@/components/SectionTitle';
import type { CoverColors } from '@/lib/coverColor';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import { useAppColors, useAppStyles, type AppColors } from '@/hooks/useAppColors';

// ─── Placeholder friends ──────────────────────────────────────────────────────

const PLACEHOLDER_FRIENDS = [
  {
    id: '1', user: 'alex_m', album: 'After Hours', artist: 'The Weeknd', year: '2020',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/6f/bc/e6/6fbce6c4-c38c-72d8-4fd0-66cfff32f679/20UMGIM12176.rgb.jpg/500x500bb.jpg',
    rating: 9, loggedDate: 'May 7, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Blinding Lights alone makes this a classic, but the whole album is a cinematic fever dream. The production is immaculate — every synth line feels intentional. Abel at his darkest and most theatrical.',
  },
  {
    id: '2', user: 'sara_k', album: 'folklore', artist: 'Taylor Swift', year: '2020',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/b5/80/dc/b580dca0-349d-036b-e09b-bd849f6affd8/20UMGIM64216.rgb.jpg/500x500bb.jpg',
    rating: 10, loggedDate: 'May 6, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'This album made me feel things I didn\'t know I needed to feel. The cottagecore aesthetic works perfectly with the stripped-back production. "august" is a masterpiece.',
  },
  {
    id: '3', user: 'jvines', album: 'DAMN.', artist: 'Kendrick Lamar', year: '2017',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/86/c9/bb/86c9bb30-fe3d-442e-33c1-c106c4d23705/17UMGIM88776.rgb.jpg/500x500bb.jpg',
    rating: 10, loggedDate: 'May 5, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: null,
  },
  {
    id: '4', user: 'priya_r', album: 'SOS', artist: 'SZA', year: '2022',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/bd/3b/a9/bd3ba9fb-9609-144f-bcfe-ead67b5f6ab3/196589564931.jpg/500x500bb.jpg',
    rating: 8, loggedDate: 'May 5, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Long but never boring. SZA somehow makes 23 tracks feel cohesive. Her voice is doing everything.',
  },
  {
    id: '5', user: 'tomfitz', album: 'Random Access Memories', artist: 'Daft Punk', year: '2013',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e8/43/5f/e8435ffa-b6b9-b171-40ab-4ff3959ab661/886443919266.jpg/500x500bb.jpg',
    rating: null, loggedDate: 'May 4, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: null,
  },
  {
    id: '6', user: 'nadia_w', album: 'Currents', artist: 'Tame Impala', year: '2015',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/a8/2e/b4/a82eb490-f30a-a321-461a-0383c88fec95/15UMGIM23316.rgb.jpg/500x500bb.jpg',
    rating: 9, loggedDate: 'May 3, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Kevin Parker locked himself in a studio and came out with the most immersive headphone album of the decade. "Eventually" breaks my heart every single time.',
  },
];

const AGO = ['2m ago', '14m ago', '1h ago', '2h ago', '3h ago', '5h ago'];

export type FriendEntry = typeof PLACEHOLDER_FRIENDS[number] & {
  /** "@handle" when the account picked a username, else their display name. */
  handle?: string;
};

// ─── Module-level cache — persists across navigations ─────────────────────────

const cache: {
  albums?:         CatalogAlbum[];
  songs?:          CatalogTrack[];
  artists?:        CatalogArtist[];
  popularReviews?: PopularReview[];
  userId?:         string;
  fetchedAt?:      number;
  friendsListened?: FriendEntry[];
  friendsActivity?: FriendActivityItem[];
  friendsUserId?:   string;
} = {};

// How long the "This Week" home data stays fresh before a tab-focus refetch.
// The rankings are a rolling 7-day window, so a few minutes of staleness is
// invisible — and this stops every tab switch from re-running four heavy
// aggregation queries (+ an Apple Music artwork burst). Pull-to-refresh always
// bypasses it.
const HOME_CACHE_TTL = 3 * 60 * 1000;

// The Popular Reviews list Home's preview row is showing, so the See More
// screen opens on the same ranking instead of fetching one that may differ.
export function getHomePopularReviews(userId?: string): PopularReview[] | undefined {
  return cache.userId === userId ? cache.popularReviews : undefined;
}

export function keepPopularReviews(userId: string | undefined, reviews: PopularReview[]) {
  if (cache.userId === userId) cache.popularReviews = reviews;
}

// The lists behind Home's "See all" links. Each page opens on what Home is
// showing, so the two always line up.
export type HomeListKey = 'albums' | 'songs' | 'artists' | 'friends' | 'activity';

export function getHomeLists(userId?: string) {
  const week = cache.userId === userId, friends = cache.friendsUserId === userId;
  return {
    albums:   week ? cache.albums : undefined,
    songs:    week ? cache.songs : undefined,
    artists:  week ? cache.artists : undefined,
    friends:  friends ? cache.friendsListened : undefined,
    activity: friends ? cache.friendsActivity : undefined,
  };
}

export function keepFriends(userId: string, lists: { friendsListened?: FriendEntry[]; friendsActivity?: FriendActivityItem[] }) {
  if (cache.friendsUserId !== userId) { cache.friendsListened = undefined; cache.friendsActivity = undefined; }
  cache.friendsUserId = userId;
  Object.assign(cache, lists);
}

// Search's "Trending on Listend" grid: the same chart as Home's first row,
// without asking the server again while Home's copy is there.
export async function getHomeTopAlbums(userId?: string): Promise<CatalogAlbum[]> {
  if (cache.userId === userId && cache.albums?.length) return cache.albums;
  return (await fetchHomeThisWeek(userId)).albums ?? [];
}

// avatarColor is re-exported so popular-reviews.tsx can import it from here
export { avatarColor };

// ─── Card sizes ───────────────────────────────────────────────────────────────

const ALBUM_CARD       = 120;
const ARTIST_CARD      = 90;
const FRIEND_CARD      = 140;
const REVIEW_CARD_W    = 272;
const FALLBACK_BG      = '#2e2018';

// ─── Shared components ────────────────────────────────────────────────────────

function Section({ title, loading, onSeeAll, children }: { title: string; loading: boolean; onSeeAll?: () => void; children: React.ReactNode }) {
  const s = useAppStyles(sBase);
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <SectionTitle title={title} colors={colors} onSeeAll={onSeeAll} />
      </View>
      {loading ? (
        <View style={s.sectionLoader}>
          <ActivityIndicator color={colors.tint} />
        </View>
      ) : children}
    </View>
  );
}

function ArtFallback({ size, radius, label }: { size: number; radius: number; label: string }) {
  const s = useAppStyles(sBase);
  return (
    <View style={[s.fallback, { width: size, height: size, borderRadius: radius }]}>
      <Text style={[s.fallbackText, { fontSize: size * 0.32 }]}>{(label ?? '?')[0]?.toUpperCase()}</Text>
    </View>
  );
}

// ─── Volume + bars badge ──────────────────────────────────────────────────────

const COVER_BARS = [4, 5, 6, 7, 8, 10, 11, 13, 14, 16];

export function VolumeBadge({ rating, showNumber, isDark, cover }: { rating: number; showNumber?: boolean; isDark?: boolean; /** On a cover-coloured card: bars in the card's own ink. */ cover?: CoverColors }) {
  const colors = useAppColors();
  const inactive = cover?.off ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  const active = cover?.text ?? colors.tint;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SpeakerIcon rating={rating} offColor={inactive} size={10} color={rating > 0 ? active : inactive} />
      <VolumeBars rating={rating} activeColor={active} inactiveColor={inactive} {...(cover && { heights: COVER_BARS, barWidth: 3 })} />
      {showNumber && rating > 0 && (
        <Text style={{ color: active, fontSize: cover ? 13 : 11, fontWeight: '800' }}>{rating}</Text>
      )}
    </View>
  );
}


// ─── Album card ───────────────────────────────────────────────────────────────

function AlbumCard({ item, rank, isDark, isLogged, onPress }: { item: CatalogAlbum; rank: number; isDark: boolean; isLogged?: boolean; onPress: () => void }) {
  const colors = useAppColors();
  const s = useAppStyles(sBase);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: ALBUM_CARD, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {item.artworkUrl ? (
          <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: ALBUM_CARD, height: ALBUM_CARD, borderRadius: 10 }} contentFit="cover" cachePolicy="disk" transition={200} />
        ) : (
          <ArtFallback size={ALBUM_CARD} radius={10} label={item.title} />
        )}
        <RankCorner rank={rank} />
      </View>
      <Text style={[s.cardTitle, { color: colors.text }]} numberOfLines={1}>
        {isLogged && <ListendMark />}{item.title}
      </Text>
      <Text style={[s.cardSub,   { color: colors.subtext }]} numberOfLines={1}>{item.artist}</Text>
    </Pressable>
  );
}

// ─── Artist card (circular) ───────────────────────────────────────────────────

function ArtistCard({ item, isDark, onPress }: { item: CatalogArtist; isDark: boolean; onPress: () => void }) {
  const colors = useAppColors();
  const s = useAppStyles(sBase);
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: ARTIST_CARD, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: ARTIST_CARD, height: ARTIST_CARD, borderRadius: ARTIST_CARD / 2 }} contentFit="cover" cachePolicy="disk" transition={200} />
      ) : (
        <ArtFallback size={ARTIST_CARD} radius={ARTIST_CARD / 2} label={item.name} />
      )}
      <Text style={[s.cardTitle, { color: colors.text, textAlign: 'center' }]} numberOfLines={1}>{item.name}</Text>
      {!!item.genre && <Text style={[s.cardSub, { color: colors.subtext, textAlign: 'center' }]} numberOfLines={1}>{item.genre}</Text>}
    </Pressable>
  );
}

// ─── Popular review card ──────────────────────────────────────────────────────

// Belt-and-braces: `handle` is filled in by homeData, but these cards are also
// built from the /api/home/this-week payload, which has no such field. Never
// render an empty byline because a field went missing upstream.
function prHandle(r: PopularReview): string {
  return r.handle || `@${r.username}`;
}

function PopularReviewCard({
  item,
  likes,
  onLike,
  onPress,
  onAlbumPress,
  onCommentCountPress,
  onUsernamePress,
  onMentionPress,
  commentCount = 0,
  isDark,
  colors,
}: {
  item: PopularReview;
  likes: LikeState;
  onLike: () => void;
  onPress: () => void;
  onAlbumPress: () => void;
  onCommentCountPress: () => void;
  onUsernamePress?: () => void;
  onMentionPress: (username: string) => void;
  commentCount?: number;
  isDark: boolean;
  colors: any;
}) {
  const { liked, count: displayCount } = likes;
  const c = useCoverCard(item.artworkUrl, isDark);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [pr.card, { width: REVIEW_CARD_W, backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {/* Top row: art + album info — tappable to go to album profile */}
      <Pressable
        onPress={(e) => { e.stopPropagation?.(); onAlbumPress(); }}
        style={({ pressed }) => [pr.topRow, { opacity: pressed ? 0.7 : 1 }]}>
        <ExpoImage source={{ uri: item.artworkUrl }} style={pr.art} contentFit="cover" cachePolicy="disk" transition={200} />
        <View style={pr.albumInfo}>
          <Text style={[pr.albumTitle, { color: c.text }]} numberOfLines={2}>
            {item.albumTitle}
          </Text>
          <Text style={[pr.albumArtist, { color: c.subtext }]} numberOfLines={1}>
            {item.albumArtist}{item.albumYear ? ` · ${item.albumYear}` : ''}
          </Text>
          <View style={pr.ratingRow}>
            <VolumeBadge rating={item.rating} showNumber cover={c} />
          </View>
        </View>
      </Pressable>

      {/* Review snippet */}
      <Text style={[pr.reviewText, { color: c.text }]} numberOfLines={3}>
        <MentionText text={item.review} onPress={onMentionPress} color={c.text} />
      </Text>

      {/* Footer: avatar + username | comments + like */}
      <View style={pr.footer}>
        <Pressable
          onPress={(e) => { e.stopPropagation?.(); onUsernamePress?.(); }}
          hitSlop={6}
          style={[pr.userRow, { opacity: 1 }]}>
          <ProRing who={item.userId ?? item.username} size={22} on={c.bg}>
            <View style={[pr.avatar, { backgroundColor: avatarColor(item.username), overflow: 'hidden' }]}>
              {item.avatarUrl
                ? <ExpoImage source={{ uri: item.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                : <Text style={pr.avatarLetter}>{prHandle(item).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
              }
            </View>
          </ProRing>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, minWidth: 0 }}>
            {/* flexShrink on the Text itself so a long handle truncates with "…"
                instead of pushing the Pro tick over the comment/like counts */}
            <Text style={[pr.username, { color: c.text, flexShrink: 1 }]} numberOfLines={1} ellipsizeMode="tail">
              {prHandle(item)}
            </Text>
            {item.isPro && <View style={{ flexShrink: 0 }}><ProBadge size="xs" color={c.text} /></View>}
          </View>
        </Pressable>
        <View style={[pr.footerActions, { flexShrink: 0 }]}>
          <Pressable
            onPress={(e) => { e.stopPropagation?.(); onCommentCountPress(); }}
            hitSlop={8}
            style={pr.actionBtn}>
            <FontAwesome name="comment-o" size={15} color={c.text} />
            <Text style={[pr.actionCount, { color: c.text }]}>{commentCount}</Text>
          </Pressable>
          <Pressable
            onPress={(e) => { e.stopPropagation?.(); onLike(); }}
            hitSlop={8}
            style={pr.actionBtn}>
            <FontAwesome
              name={liked ? 'heart' : 'heart-o'}
              size={15}
              color={c.text}
            />
            <Text style={[pr.actionCount, { color: c.text }]}>
              {displayCount}
            </Text>
          </Pressable>
        </View>
      </View>
    </Pressable>
  );
}

// ─── Expanded popular review modal ────────────────────────────────────────────

function PopularReviewModal({
  review,
  comments,
  commentCount,
  commentsExpanded,
  onToggleComments,
  onAddComment,
  onClose,
  onAlbumPress,
  onUsernamePress,
  onAuthorPress,
  onReport,
  likes,
  onLike,
  isDark,
}: {
  review: PopularReview;
  comments: ReviewComment[];
  commentCount: number;
  commentsExpanded: boolean;
  onToggleComments: () => void;
  onAddComment: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  onAuthorPress?: (userId: string) => void;
  onReport?: () => void;
  likes: LikeState;
  onLike: () => void;
  isDark: boolean;
}) {
  const rm = useAppStyles(rmBase);
  const { liked } = likes;
  // The whole pop-up takes the album's colour, like the album page's own.
  const { page, colors, card: c, accent } = useCoverPage(review.artworkUrl);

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
            <Pressable onPress={onClose} hitSlop={12} style={rm.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={colors.subtext} />
            </Pressable>
            <Text style={[rm.headerTitle, { color: colors.text }]}>Review</Text>
            {/* Share (credited to the reviewer; hidden for private/blocked) + Report */}
            <View style={rm.headerActions}>
              <ReviewShareButton
                reviewerId={review.userId}
                album={{ title: review.albumTitle, artist: review.albumArtist, year: Number(review.albumYear) || undefined, artworkUrl: review.artworkUrl }}
                rating={review.rating}
                review={review.review}
                color={colors.tint} />
              {onReport ? (
                <Pressable onPress={onReport} hitSlop={12}>
                  <FontAwesome name="flag-o" size={15} color={colors.subtext} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[rm.body, { paddingBottom: 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            <View style={[rm.block, { backgroundColor: c.bg }]}>
            {/* Album row — tappable to open album profile */}
            <Pressable
              onPress={onAlbumPress}
              style={({ pressed }) => [rm.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
              <ExpoImage source={{ uri: review.artworkUrl }} style={rm.art} contentFit="cover" cachePolicy="disk" />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[rm.albumTitle, { color: c.text }]}>{review.albumTitle}</Text>
                <Text style={[rm.albumArtist, { color: c.subtext }]}>
                  {review.albumArtist} · {review.albumYear}
                </Text>
                <View style={rm.ratingRow}>
                  <VolumeBadge rating={review.rating} showNumber cover={c} />
                </View>
              </View>
            </Pressable>

            {/* Author */}
            <Pressable
              style={rm.authorRow}
              onPress={() => { onClose(); onAuthorPress?.(review.userId); }}
              disabled={!onAuthorPress}>
              <ProRing who={review.userId ?? review.username} size={26} on={c.bg}>
                <View style={[rm.avatar, { backgroundColor: avatarColor(review.username), overflow: 'hidden' }]}>
                  {review.avatarUrl
                    ? <ExpoImage source={{ uri: review.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                    : <Text style={rm.avatarLetter}>{prHandle(review).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
                  }
                </View>
              </ProRing>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text style={[rm.username, { color: c.text }]}>{prHandle(review)}</Text>
                {review.isPro && <ProBadge size="xs" color={c.text} />}
              </View>
            </Pressable>

            {/* Full review */}
            <Text style={[rm.reviewText, { color: c.text }]}>
              <MentionText text={review.review} onPress={(username) => { onClose(); onUsernamePress?.(username); }} color={c.text} />
            </Text>
            </View>

            <ReviewTrackRatings
              userId={review.userId}
              album={{ id: parseReviewTargetId(review.id)?.spotifyId, title: review.albumTitle, artist: review.albumArtist }}
              card={c}
              isDark={isDark}
              colors={colors}
              onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
            />

            {/* Like + comment toggle row */}
            <View style={frm.likeCommentRow}>
              <Pressable onPress={onLike} hitSlop={8} style={frm.likeBtn}>
                <FontAwesome
                  name={liked ? 'heart' : 'heart-o'}
                  size={15}
                  color={liked ? accent : colors.subtext}
                />
                <Text style={[frm.likeCount, { color: liked ? accent : colors.subtext }]}>
                  {likes.count}
                </Text>
              </Pressable>
              <Pressable
                onPress={onToggleComments}
                hitSlop={8}
                style={[rm.commentsToggle, { backgroundColor: c.bg, flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={colors.text}
                />
                <Text style={[rm.commentsToggleText, { color: colors.text }]}>
                  {commentCount === 0
                    ? 'No comments yet'
                    : `${commentCount} comment${commentCount !== 1 ? 's' : ''}`}
                </Text>
                <FontAwesome
                  name={commentsExpanded ? 'chevron-up' : 'chevron-down'}
                  size={10}
                  color={colors.subtext}
                  style={{ marginLeft: 'auto' }}
                />
              </Pressable>
            </View>

            <LikedBy targetId={review.id} likes={likes} colors={colors} onLeave={onClose} style={{ marginTop: 8 }} />

            {commentsExpanded && (
              <CommentsSection
                comments={comments}
                isDark={isDark}
                colors={colors}
                accent={page ? accent : undefined}
                onAddComment={onAddComment}
                onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Friend card ──────────────────────────────────────────────────────────────

function FriendCard({
  friend,
  isDark,
  colors,
  onPress,
  onUsernamePress,
}: {
  friend: FriendEntry;
  isDark: boolean;
  colors: any;
  onPress: () => void;
  onUsernamePress?: () => void;
}) {
  const s = useAppStyles(sBase);
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={`${friend.handle ?? friend.user} ${friend.isReListened ? 're-listend' : 'listend'} ${friend.album} by ${friend.artist}${friend.rating ? `, ${friend.rating} out of 10` : ''}${friend.review ? ', with a review' : ''}`}
      style={({ pressed }) => [s.card, { width: FRIEND_CARD, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {friend.artworkUrl ? (
          <ExpoImage source={{ uri: friend.artworkUrl }} style={{ width: FRIEND_CARD, height: FRIEND_CARD, borderRadius: 10 }} contentFit="cover" cachePolicy="disk" transition={200} />
        ) : (
          <ArtFallback size={FRIEND_CARD} radius={10} label={friend.album} />
        )}
        {/* They wrote something — tap to read it. */}
        {!!friend.review && (
          <View style={s.quoteBadge}>
            <FontAwesome name="quote-left" size={12} color={colors.onTint} />
          </View>
        )}
      </View>
      <Pressable onPress={(e) => { e.stopPropagation?.(); onUsernamePress?.(); }} hitSlop={6} style={s.friendUserRow}>
        <ProRing who={friend.user} size={22}>
          <View style={[pr.avatar, { backgroundColor: avatarColor(friend.user), overflow: 'hidden' }]}>
            {friend.avatarUrl
              ? <ExpoImage source={{ uri: friend.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
              : <Text style={pr.avatarLetter}>{(friend.handle ?? friend.user).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
            }
          </View>
        </ProRing>
        <Text style={[s.friendUser, { color: colors.text }]} numberOfLines={1}>{friend.handle ?? `@${friend.user}`}</Text>
        {friend.isPro && <ProBadge size="xs" />}
      </Pressable>
      {(!!friend.rating || friend.isReListened) && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {!!friend.rating && <VolumeBadge rating={friend.rating} showNumber isDark={isDark} />}
          {friend.isReListened && <FontAwesome name="repeat" size={11} color={colors.tint} />}
        </View>
      )}
    </Pressable>
  );
}

// ─── Friend review modal ───────────────────────────────────────────────────────

function FriendReviewModal({
  friend,
  comments,
  commentCount,
  likes,
  onLike,
  onAddComment,
  isDark,
  onClose,
  onAlbumPress,
  onUsernamePress,
  onReport,
}: {
  friend: FriendEntry;
  comments: ReviewComment[];
  commentCount: number;
  likes: LikeState;
  onLike: () => void;
  onAddComment: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  isDark: boolean;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  onReport?: () => void;
}) {
  const rm = useAppStyles(rmBase);
  const { liked } = likes;
  const [commentsExpanded, setCommentsExpanded] = useState(false);

  // The whole pop-up takes the album's colour, like the album page's own.
  const { page, colors, card: c, accent } = useCoverPage(friend.artworkUrl);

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
            <Pressable onPress={onClose} hitSlop={12} style={rm.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={colors.subtext} />
            </Pressable>
            <Text style={[rm.headerTitle, { color: colors.text }]}>Listen</Text>
            {/* Share (credited to the reviewer; hidden for private/blocked) + Report */}
            <View style={rm.headerActions}>
              <ReviewShareButton
                reviewerId={reviewOwnerId(friend.id) ?? ''}
                album={{ title: friend.album, artist: friend.artist, year: Number(friend.year) || undefined, artworkUrl: friend.artworkUrl }}
                rating={friend.rating ?? 0}
                review={friend.review}
                color={colors.tint} />
              {onReport ? (
                <Pressable onPress={onReport} hitSlop={12}>
                  <FontAwesome name="flag-o" size={15} color={colors.subtext} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[rm.body, { paddingBottom: 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            <View style={[rm.block, { backgroundColor: c.bg }]}>
            {/* Album row — tappable */}
            <Pressable
              onPress={onAlbumPress}
              style={({ pressed }) => [rm.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
              <ExpoImage source={{ uri: friend.artworkUrl }} style={rm.art} contentFit="cover" cachePolicy="disk" />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[rm.albumTitle, { color: c.text }]}>{friend.album}</Text>
                <Text style={[rm.albumArtist, { color: c.subtext }]}>
                  {friend.artist} · {friend.year}
                </Text>
                {!!friend.rating && (
                  <View style={rm.ratingRow}>
                    <VolumeBadge rating={friend.rating} showNumber cover={c} />
                  </View>
                )}
                {friend.isReListened && (
                  <FontAwesome name="repeat" size={11} color={c.text} style={{ marginTop: 2 }} />
                )}
              </View>
            </Pressable>

            {/* Author + date */}
            <Pressable
              style={rm.authorRow}
              onPress={() => { onClose(); onUsernamePress?.(friend.user); }}
              disabled={!onUsernamePress}>
              <ProRing who={friend.user} size={26} on={c.bg}>
                <View style={[rm.avatar, { backgroundColor: avatarColor(friend.user), overflow: 'hidden' }]}>
                  {friend.avatarUrl
                    ? <ExpoImage source={{ uri: friend.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                    : <Text style={rm.avatarLetter}>{(friend.handle ?? friend.user).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
                  }
                </View>
              </ProRing>
              <View style={{ gap: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Text style={[rm.username, { color: c.text }]}>{friend.handle ?? `@${friend.user}`}</Text>
                  {friend.isPro && <ProBadge size="xs" color={c.text} />}
                </View>
                <Text style={[rm.listenedDate, { color: c.subtext }]}>
                  Listend {friend.loggedDate}
                </Text>
              </View>
            </Pressable>

            {/* Review text */}
            {friend.review ? (
              <Text style={[rm.reviewText, { color: c.text }]}>
                <MentionText text={friend.review} onPress={(username) => { onClose(); onUsernamePress?.(username); }} color={c.text} />
              </Text>
            ) : (
              <Text style={[rm.reviewText, { color: c.subtext }]}>
                No written review.
              </Text>
            )}
            </View>

            <ReviewTrackRatings
              userId={parseReviewTargetId(friend.id)?.userId}
              album={{ id: friend.albumId || undefined, title: friend.album, artist: friend.artist }}
              card={c}
              isDark={isDark}
              colors={colors}
              onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
            />

            {/* Like + comment toggle row */}
            <View style={frm.likeCommentRow}>
              <Pressable onPress={onLike} hitSlop={8} style={frm.likeBtn}>
                <FontAwesome
                  name={liked ? 'heart' : 'heart-o'}
                  size={15}
                  color={liked ? accent : colors.subtext}
                />
                <Text style={[frm.likeCount, { color: liked ? accent : colors.subtext }]}>
                  {likes.count}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setCommentsExpanded(prev => !prev)}
                hitSlop={8}
                style={[rm.commentsToggle, { backgroundColor: c.bg, flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={colors.text}
                />
                <Text style={[rm.commentsToggleText, { color: colors.text }]}>
                  {commentCount === 0
                    ? 'No comments yet'
                    : `${commentCount} comment${commentCount !== 1 ? 's' : ''}`}
                </Text>
                <FontAwesome
                  name={commentsExpanded ? 'chevron-up' : 'chevron-down'}
                  size={10}
                  color={colors.subtext}
                  style={{ marginLeft: 'auto' }}
                />
              </Pressable>
            </View>

            <LikedBy targetId={friend.id} likes={likes} colors={colors} onLeave={onClose} style={{ marginTop: 8 }} />

            {commentsExpanded && (
              <CommentsSection
                comments={comments}
                isDark={isDark}
                colors={colors}
                accent={page ? accent : undefined}
                onAddComment={onAddComment}
                onUsernamePress={(username) => { onClose(); onUsernamePress?.(username); }}
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export async function fetchFriendsRecentListened(uid: string): Promise<FriendEntry[]> {
  const [{ data: outRows, error: outErr }, { data: inRows, error: inErr }] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', uid),
    supabase.from('follows').select('follower_id').eq('following_id', uid),
  ]);
  // Thrown, not empty: a dropped connection isn't "no friends", and the caller
  // keeps what it's showing.
  if (outErr || inErr) throw outErr ?? inErr;
  if (!outRows?.length || !inRows?.length) return [];
  const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
  const friendIds = [...new Set((outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string))];
  if (friendIds.length === 0) return [];

  const { data: profiles, error: profErr } = await supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro').in('id', friendIds);
  if (profErr) throw profErr;
  const profileMap = new Map<string, { username: string | null; handle: string; avatarUrl: string | null; isPro: boolean }>();
  for (const p of (profiles ?? []) as any[]) profileMap.set(p.id, { username: p.username, handle: handleOrName(p.username, p.display_name, p.id), avatarUrl: p.avatar_url, isPro: !!(p.is_pro) });

  const [{ data: rows, error: rowsErr }, { data: reListenRows }] = await Promise.all([
    supabase
      .from('user_albums')
      .select('user_id, spotify_id, title, artist, year, artwork_url, rating, review, listened_at')
      .in('user_id', friendIds)
      .not('rating', 'is', null)
      .not('listened_at', 'is', null)
      .order('listened_at', { ascending: false })
      .limit(30),
    supabase
      .from('re_listens')
      .select('user_id, spotify_id, title, artist, artwork_url, rating, review, listened_at')
      .in('user_id', friendIds)
      .order('listened_at', { ascending: false })
      .limit(30),
  ]);

  if (rowsErr) throw rowsErr;

  // Build tagged entries so we can sort by raw ISO timestamp before formatting
  const tagged: { entry: FriendEntry; ts: number }[] = [];

  for (const r of (rows ?? []) as any[]) {
    const profile = profileMap.get(r.user_id);
    tagged.push({
      ts: r.listened_at ? new Date(r.listened_at).getTime() : 0,
      entry: {
        id: `${r.user_id}_${r.spotify_id}`,
        user: profile?.username ?? 'unknown',
        handle: profile?.handle ?? '@unknown',
        album: r.title ?? '',
        artist: r.artist ?? '',
        year: r.year ?? '',
        artworkUrl: r.artwork_url ?? null,
        rating: r.rating ?? null,
        loggedDate: r.listened_at ? new Date(r.listened_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '',
        avatarUrl: profile?.avatarUrl ?? null,
        isReListened: false,
        albumId: r.spotify_id ?? '',
        review: r.review ?? null,
        isPro: profile?.isPro ?? false,
      } as FriendEntry,
    });
  }

  for (const r of (reListenRows ?? []) as any[]) {
    const profile = profileMap.get(r.user_id);
    tagged.push({
      ts: r.listened_at ? new Date(r.listened_at).getTime() : 0,
      entry: {
        id: `relisten_${r.user_id}_${r.spotify_id}_${r.listened_at}`,
        user: profile?.username ?? 'unknown',
        handle: profile?.handle ?? '@unknown',
        album: r.title ?? '',
        artist: r.artist ?? '',
        year: '',
        artworkUrl: r.artwork_url ?? null,
        rating: r.rating ?? null,
        loggedDate: r.listened_at ? new Date(r.listened_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '',
        avatarUrl: profile?.avatarUrl ?? null,
        isReListened: true,
        albumId: r.spotify_id ?? '',
        review: r.review ?? null,
        isPro: profile?.isPro ?? false,
      } as FriendEntry,
    });
  }

  tagged.sort((a, b) => b.ts - a.ts);
  return tagged.slice(0, 30).map(t => t.entry);
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function HomeScreen() {
  const s = useAppStyles(sBase);
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const isDark = colorScheme === 'dark';
  const router = useRouter();

  const { user } = useAuth();
  const { showPaywall } = usePro();
  const [updateCardShown, setUpdateCardShown] = useState(false);
  const [yearCardShown, setYearCardShown] = useState(false);
  const [reviewCardShown, setReviewCardShown] = useState(false);
  const [top5CardShown, setTop5CardShown] = useState(false);
  const [proCardShown, setProCardShown] = useState(false);
  const [storyYear, setStoryYear] = useState<number | null>(null);
  const { loggedAlbums, isRemoteLoaded } = useAlbums();
  // Nothing logged yet: the first-album card replaces the promo cards.
  const showFirstAlbums = !!user && isRemoteLoaded && loggedAlbums.length === 0;
  const loggedIds = new Set(loggedAlbums.map((a) => a.id));

  const [albums,         setAlbums]         = useState<CatalogAlbum[]>(cache.albums         ?? []);
  const [songs,          setSongs]          = useState<CatalogTrack[]>(cache.songs          ?? []);
  const [artists,        setArtists]        = useState<CatalogArtist[]>(cache.artists       ?? []);
  const [popularReviews, setPopularReviews] = useState<PopularReview[]>(cache.popularReviews ?? []);
  const [loading,        setLoading]        = useState(!cache.albums);
  const [friendsListened,        setFriendsListened]        = useState<FriendEntry[]>([]);
  const [friendsListenedLoading, setFriendsListenedLoading] = useState(false);
  // Shared with every other screen, so a like anywhere shows here too.
  const social = useReviewSocial([...popularReviews, ...friendsListened].map(r => r.id));

  const [friendsActivity,        setFriendsActivity]        = useState<FriendActivityItem[]>([]);
  const [friendsActivityLoading, setFriendsActivityLoading] = useState(false);
  const activity = useOpenFriendActivity();

  // Friend review modal state
  const [expandedFriend, setExpandedFriend] = useState<FriendEntry | null>(null);

  // Comments state for popular reviews
  const [expandedReview,     setExpandedReview]     = useState<PopularReview | null>(null);
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);

  async function searchAndNavigateToAlbum(title: string, artist: string, artworkUrl: string, year: string) {
    navigateToAlbum(router, { id: '', title, artist, artworkUrl, year });
  }

  function openReview(item: PopularReview, openComments = false) {
    setExpandedReview(item);
    setExpandedCommentsId(openComments ? item.id : null);
    social.loadComments(item.id);
  }

  function openFriendReview(item: FriendEntry) {
    setExpandedFriend(item);
    social.loadComments(item.id);
  }

  function handleReviewCardPress(item: PopularReview) {
    openReview(item, false);
  }

  function handleReviewCommentCountPress(item: PopularReview) {
    openReview(item, true);
  }

  useEffect(() => {
    if (!user?.id) return;
    setFriendsActivityLoading(true);
    fetchFriendsActivity(user.id)
      .then(list => { keepFriends(user.id, { friendsActivity: list }); setFriendsActivity(list); })
      .catch(err => console.warn('[Home] friends activity failed:', err?.message))
      .finally(() => setFriendsActivityLoading(false));
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    setFriendsListenedLoading(true);
    fetchFriendsRecentListened(user.id)
      .then(list => { keepFriends(user.id, { friendsListened: list }); setFriendsListened(list); })
      .catch(err => console.warn('[Home] friends listend failed:', err?.message))
      .finally(() => setFriendsListenedLoading(false));
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      // A "See all" page may have refreshed these since.
      if (user?.id && cache.friendsUserId === user.id) {
        if (cache.friendsActivity) setFriendsActivity(cache.friendsActivity);
        if (cache.friendsListened) setFriendsListened(cache.friendsListened);
      }
      if (cache.userId === user?.id && cache.popularReviews) setPopularReviews(cache.popularReviews);

      const fresh =
        cache.fetchedAt != null &&
        cache.userId === user?.id &&
        Date.now() - cache.fetchedAt < HOME_CACHE_TTL;
      if (fresh) { setLoading(false); return; }

      fetchHomeThisWeek(user?.id)
        .then(({ albums: a, songs: s, artists: ar, popularReviews: pr }) => {
          // undefined = that section failed to load; keep the cached value.
          if (a)  { cache.albums         = a;  setAlbums(a);  const urls = a.map(x => x.artworkUrl).filter(Boolean) as string[]; if (urls.length) ExpoImage.prefetch(urls); }
          if (s)  { cache.songs          = s;  setSongs(s); }
          if (ar) { cache.artists        = ar; setArtists(ar); }
          if (pr) { cache.popularReviews = pr; setPopularReviews(pr); }
          if (a || s || ar || pr) { cache.userId = user?.id; cache.fetchedAt = Date.now(); }
        })
        .catch((err) => console.error('[Home] this-week load failed:', err?.message))
        .finally(() => setLoading(false));
    }, [user?.id])
  );

  const pull = usePullRefresh(() => {
    if (!user?.id) return;
    return Promise.allSettled([
      fetchHomeThisWeek(user.id),
      fetchFriendsActivity(user.id),
      fetchFriendsRecentListened(user.id),
    ])
      .then(([home, acts, listened]) => {
        if (home.status === 'fulfilled') {
          const { albums: a, songs: s, artists: ar, popularReviews: pr } = home.value;
          if (a)  { cache.albums         = a;  setAlbums(a); }
          if (s)  { cache.songs          = s;  setSongs(s); }
          if (ar) { cache.artists        = ar; setArtists(ar); }
          if (pr) { cache.popularReviews = pr; setPopularReviews(pr); }
          if (a || s || ar || pr) { cache.userId = user.id; cache.fetchedAt = Date.now(); }
        }
        if (acts.status === 'fulfilled') { keepFriends(user.id, { friendsActivity: acts.value }); setFriendsActivity(acts.value); }
        if (listened.status === 'fulfilled') { keepFriends(user.id, { friendsListened: listened.value }); setFriendsListened(listened.value); }
        loadReviews([...(cache.popularReviews ?? []), ...(cache.friendsListened ?? [])].map(r => r.id), true);
      });
  });

  function openList(list: HomeListKey) {
    router.push({ pathname: '/home-list', params: { list } } as any);
  }

  function handleAlbumPress(item: CatalogAlbum) {
    router.push({
      pathname: '/album-detail',
      params: { id: item.id, title: item.title, artist: item.artist, year: String(item.year), artworkUrl: item.artworkUrl },
    });
  }

  function handleArtistPress(item: CatalogArtist) {
    router.push({
      pathname: '/artist-detail',
      params: { id: item.id, name: item.name, artworkUrl: item.artworkUrl },
    });
  }

  function handleSongPress(item: CatalogTrack) {
    openSongPage(router, { id: item.id, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl, releaseDate: item.releaseDate, albumId: item.albumId, albumTitle: item.albumTitle, durationMs: item.durationMs });
  }

  return (
    <>
    <WhatsNewSheet blocked={!!storyYear || !!expandedFriend || !!expandedReview} />
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      refreshControl={pullControl(pull, colors.tint)}>
      <PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} />

      {/* Top cards share one slot of the content's 32pt gap: stacked straight
          in the ScrollView, two cards in a row sat ~80pt apart. The -32 cancels
          that slot when no card is showing, so Home starts exactly as before. */}
      <View style={{ marginBottom: (updateCardShown || showFirstAlbums || yearCardShown || reviewCardShown || top5CardShown || proCardShown) ? -14 : -32 }}>
      {/* App-store update prompt — only when this binary is older than the latest release */}
      <UpdateHomeCard onVisibleChange={setUpdateCardShown} />

      {/* Year in Review (15 Dec – 15 Jan), then the first-review nudge, then the Top 5
          starter for people without one, then the Pro promo, which hides itself for
          Pro users and for 14 days after dismissal. One card at a time, so Home
          never opens on two promos. */}
      {showFirstAlbums && <FirstAlbumsHomeCard />}

      {!updateCardShown && !showFirstAlbums && (
        <YearInReviewHomeCard
          onVisibleChange={setYearCardShown}
          onPress={setStoryYear}
        />
      )}
      {/* The banner opens the story slides right here, no screen behind them. */}
      <YearStorySheet
        year={storyYear}
        onClose={() => setStoryYear(null)}
        onSeePro={() => showPaywall('home_year_story')}
        onOpenFull={year => router.push({ pathname: '/year-in-review', params: { year: String(year) } } as any)}
      />
      {!updateCardShown && !yearCardShown && !showFirstAlbums && <Top5HomeCard onVisibleChange={setTop5CardShown} />}
      {!updateCardShown && !yearCardShown && !top5CardShown && !showFirstAlbums && <ReviewHomeCard onVisibleChange={setReviewCardShown} />}
      {!updateCardShown && !yearCardShown && !top5CardShown && !reviewCardShown && !showFirstAlbums && <ProHomeCard onPress={() => showPaywall('home_card')} onVisibleChange={setProCardShown} />}
      </View>

      {/* 1 — Most Listend Albums This Week */}
      <Section title="Most Listend Albums This Week" loading={loading} onSeeAll={albums.length > 10 ? () => openList('albums') : undefined}>
        <FlatList
          horizontal
          data={albums.slice(0, 10)}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          renderItem={({ item, index }) => (
            <AlbumCard item={item} rank={index + 1} isDark={isDark} isLogged={loggedIds.has(item.id)} onPress={() => handleAlbumPress(item)} />
          )}
        />
      </Section>

      {/* 2 — Popular Reviews This Week */}
      <Section title="Popular Reviews This Week" loading={loading} onSeeAll={popularReviews.length > 0 ? () => router.push('/popular-reviews') : undefined}>
        <FlatList
          horizontal
          data={popularReviews.slice(0, 10)}
          keyExtractor={item => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[s.row, { alignItems: 'stretch' }]}
          renderItem={({ item }) => (
            <PopularReviewCard
              item={item}
              likes={social.likeState(item.id, item.likeCount)}
              onLike={() => social.toggleLike(item.id, item.likeCount)}
              onPress={() => handleReviewCardPress(item)}
              onAlbumPress={() => searchAndNavigateToAlbum(item.albumTitle, item.albumArtist, item.artworkUrl, item.albumYear)}
              onCommentCountPress={() => handleReviewCommentCountPress(item)}
              commentCount={social.commentCount(item.id, item.commentCount)}
              isDark={isDark}
              colors={colors}
              onUsernamePress={() => router.push({ pathname: '/user-profile', params: { userId: item.userId } } as any)}
              onMentionPress={(username) => navigateToProfile(username, router)}
            />
          )}
        />
      </Section>

      {/* 3 — Friends Recent Listend. Hidden while empty (new accounts have no
          mutual friends yet), so People to Follow sits right under Popular Reviews. */}
      {(friendsListenedLoading || friendsListened.length > 0) && (
      <Section title="Friends Recent Listend" loading={friendsListenedLoading} onSeeAll={() => openList('friends')}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[s.row, { alignItems: 'stretch' }]}>
          {friendsListened.slice(0, 10).map((item) => (
            <FriendCard
              key={item.id}
              friend={item}
              isDark={isDark}
              colors={colors}
              onPress={() => openFriendReview(item)}
              onUsernamePress={() => navigateToProfile(item.user, router)}
            />
          ))}
        </ScrollView>
      </Section>
      )}

      {/* People to Follow — only for accounts following fewer than 3; hides itself otherwise */}
      {user?.id && <PeopleToFollowSection userId={user.id} colors={colors} />}

      {/* 4 — Friends Recent Activity */}
      {(friendsActivityLoading || friendsActivity.length > 0) && (
        <Section title="Friends Recent Activity" loading={friendsActivityLoading} onSeeAll={friendsActivity.length > 10 ? () => openList('activity') : undefined}>
          <FlatList
            horizontal
            data={friendsActivity.slice(0, 10)}
            keyExtractor={item => item.key}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[s.row, { alignItems: 'stretch' }]}
            renderItem={({ item }) => (
              <FriendActivityCard
                item={item}
                size={FRIEND_CARD}
                onUsernamePress={() => navigateToProfile(item.friend.username ?? '', router)}
                onPress={() => activity.open(item)}
              />
            )}
          />
        </Section>
      )}

      {/* A friend's logged album or song review, opened from their activity */}
      {activity.page}

      {/* Friend review modal */}
      {expandedFriend && (
        <FriendReviewModal
          friend={expandedFriend}
          comments={social.comments(expandedFriend.id)}
          commentCount={social.commentCount(expandedFriend.id)}
          likes={social.likeState(expandedFriend.id)}
          onLike={() => social.toggleLike(expandedFriend.id)}
          onAddComment={(...args) => social.addComment(expandedFriend.id, ...args)}
          isDark={isDark}
          onClose={() => setExpandedFriend(null)}
          onAlbumPress={() => {
            setExpandedFriend(null);
            navigateToAlbum(router, { id: expandedFriend.albumId, title: expandedFriend.album, artist: expandedFriend.artist, year: expandedFriend.year, artworkUrl: expandedFriend.artworkUrl });
          }}
          onUsernamePress={(username) => { setExpandedFriend(null); navigateToProfile(username, router); }}
          onReport={(() => {
            const fid = expandedFriend.id;
            const reportedUser = reviewOwnerId(fid) ?? '';
            if (reportedUser === user?.id) return undefined;
            return () => reportContent({ contentType: 'review', contentId: fid, reportedUser, label: 'review' });
          })()}
        />
      )}

      {/* Song info modal */}

      {/* Expanded review modal */}
      {expandedReview && (
        <PopularReviewModal
          review={expandedReview}
          comments={social.comments(expandedReview.id)}
          commentCount={social.commentCount(expandedReview.id, expandedReview.commentCount)}
          commentsExpanded={expandedCommentsId === expandedReview.id}
          onToggleComments={() =>
            setExpandedCommentsId(prev => prev === expandedReview.id ? null : expandedReview.id)
          }
          onAddComment={(...args) => social.addComment(expandedReview.id, ...args)}
          onClose={() => { setExpandedReview(null); setExpandedCommentsId(null); }}
          onAlbumPress={() => {
            setExpandedReview(null);
            searchAndNavigateToAlbum(expandedReview.albumTitle, expandedReview.albumArtist, expandedReview.artworkUrl, expandedReview.albumYear);
          }}
          likes={social.likeState(expandedReview.id, expandedReview.likeCount)}
          onLike={() => social.toggleLike(expandedReview.id, expandedReview.likeCount)}
          onUsernamePress={(username) => { setExpandedReview(null); setExpandedCommentsId(null); navigateToProfile(username, router); }}
          onAuthorPress={(userId) => { setExpandedReview(null); setExpandedCommentsId(null); router.push({ pathname: '/user-profile', params: { userId } } as any); }}
          onReport={expandedReview.userId !== user?.id ? () => reportContent({
            contentType: 'review',
            contentId: expandedReview.id,
            reportedUser: expandedReview.userId,
            label: 'review',
          }) : undefined}
          isDark={isDark}
        />
      )}

      {/* 4 — Most Listend Artists This Week */}
      <Section title="Most Listend Artists This Week" loading={loading} onSeeAll={artists.length > 10 ? () => openList('artists') : undefined}>
        <FlatList
          horizontal
          data={artists.slice(0, 10)}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          renderItem={({ item }) => (
            <ArtistCard item={item} isDark={isDark} onPress={() => handleArtistPress(item)} />
          )}
        />
      </Section>

      {/* Most Listend Songs This Week */}
      <Section title="Most Listend Songs This Week" loading={loading} onSeeAll={songs.length > 5 ? () => openList('songs') : undefined}>
        <SongChartList songs={songs} onPress={handleSongPress} />
      </Section>

    </ScrollView>
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const sBase = StyleSheet.create({
  content: { paddingTop: 20, paddingBottom: 48, gap: 32 },

  section:      { gap: 12 },
  sectionHeader: { paddingHorizontal: 16 },
  sectionLoader:{ height: ALBUM_CARD, justifyContent: 'center', alignItems: 'center' },
  row:          { paddingHorizontal: 16, gap: 12 },

  card: { gap: 5 },

  fallback: {
    backgroundColor: FALLBACK_BG,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fallbackText: {
    color: 'rgba(255,255,255,0.4)',
    fontWeight: '700',
  },

  cardTitle: { fontSize: 13, fontWeight: '700' },
  cardSub:   { fontSize: 12 },

  quoteBadge: {
    position: 'absolute', right: 8, bottom: 8,
    width: 28, height: 28, borderRadius: 14,
    backgroundColor: '#D4A017',
    alignItems: 'center', justifyContent: 'center',
  },
  friendUserRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  friendUser:    { fontSize: 13, fontWeight: '700', flexShrink: 1 },
});

// ─── Popular review card styles ───────────────────────────────────────────────

const pr = StyleSheet.create({
  // flex: 1 makes the row measure its height at the wrong width. On Android that
  // cuts the footer off cards with a two-line title; on iPhone it still fits, and
  // the shorter row is kept there on purpose.
  card:        { ...(Platform.OS === 'ios' ? { flex: 1 } : null), borderRadius: 18, padding: 14, gap: 12 },
  albumTitle:  { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, lineHeight: 20 },
  albumArtist: { fontSize: 13, fontWeight: '500' },
  reviewText:  { fontSize: 14, lineHeight: 20, fontWeight: '500' },
  username:    { fontSize: 13, fontWeight: '700' },
  actionCount: { fontSize: 13, fontWeight: '700' },
  topRow: {
    flexDirection: 'row',
    gap: 10,
  },
  art: {
    width: 72,
    height: 72,
    borderRadius: 6,
  },
  albumInfo: {
    flex: 1,
    gap: 3,
    justifyContent: 'center',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 4,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 'auto',
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
    minWidth: 0,
  },
  avatar: {
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 10, fontWeight: '700' },
  footerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
});

// ─── Review modal styles ──────────────────────────────────────────────────────

const rmBase = StyleSheet.create({
  // Equal-width sides keep the title centred with one or two icons on the right.
  headerSide:    { width: 64 },
  headerActions: { width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 18 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  body: { padding: 16, gap: 14 },
  block: { borderRadius: 20, padding: 16, gap: 14 },

  albumRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  art: { width: 88, height: 88, borderRadius: 8 },
  albumTitle:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, lineHeight: 22 },
  albumArtist: { fontSize: 13 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4 },
  ratingBadge: {
    backgroundColor: '#D4A017',
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  ratingNum: { color: '#fff', fontSize: 11, fontWeight: '700' },

  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 11, fontWeight: '700' },
  username:     { color: '#D4A017', fontSize: 13, fontWeight: '600' },
  listenedDate: { fontSize: 11 },

  reviewText: { fontSize: 16, lineHeight: 23, fontWeight: '500' },

  commentsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 42,
    paddingHorizontal: 14,
    borderRadius: 21,
  },
  commentsToggleText: { fontSize: 14, fontWeight: '700', flex: 1 },
});

// ─── Friend review modal styles ───────────────────────────────────────────────

const frm = StyleSheet.create({
  likeCommentRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  likeBtn:        { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 10, paddingHorizontal: 4 },
  likeCount:      { fontSize: 13, fontWeight: '600' },
});


