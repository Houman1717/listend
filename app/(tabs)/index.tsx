import { useEffect, useState, useCallback, useRef } from 'react';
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
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useFocusEffect } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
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
import { fetchPlaylistCovers } from '@/lib/playlistArtwork';
import { SONG_PLAYLIST_LIKE_PREFIX, fetchSongPlaylistsByIds, isSongPlaylistLikeId, songPlaylistCovers } from '@/lib/songPlaylists';
import { CoverHand, PlaylistThumb, handCovers } from '@/components/PlaylistLook';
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
import { fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { SongChartList } from '@/components/SongChartList';
import { ChartHero, RankCorner, SheetHeader } from '@/components/ListChrome';
import { AlbumGridCard } from '@/components/AlbumGridCard';
import { MentionText } from '@/components/MentionText';
import { ProHomeCard } from '@/components/ProHomeCard';
import { UpdateHomeCard } from '@/components/UpdateHomeCard';
import { PeopleToFollowSection } from '@/components/PeopleToFollowSection';
import { FirstAlbumsHomeCard } from '@/components/FirstAlbumsHomeCard';
import { usePro } from '@/context/ProContext';
import { ListendMark } from '@/components/AlbumGridCard';
import { useCoverCard } from '@/hooks/useCoverColors';
import type { CoverColors } from '@/lib/coverColor';

// ─── Placeholder friends ──────────────────────────────────────────────────────

const PLACEHOLDER_FRIENDS = [
  {
    id: '1', user: 'alex_m', album: 'After Hours', artist: 'The Weeknd', year: '2020',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/6f/bc/e6/6fbce6c4-c38c-72d8-4fd0-66cfff32f679/20UMGIM12176.rgb.jpg/500x500bb.jpg',
    rating: 9, likeCount: 14, loggedDate: 'May 7, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Blinding Lights alone makes this a classic, but the whole album is a cinematic fever dream. The production is immaculate — every synth line feels intentional. Abel at his darkest and most theatrical.',
  },
  {
    id: '2', user: 'sara_k', album: 'folklore', artist: 'Taylor Swift', year: '2020',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/b5/80/dc/b580dca0-349d-036b-e09b-bd849f6affd8/20UMGIM64216.rgb.jpg/500x500bb.jpg',
    rating: 10, likeCount: 31, loggedDate: 'May 6, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'This album made me feel things I didn\'t know I needed to feel. The cottagecore aesthetic works perfectly with the stripped-back production. "august" is a masterpiece.',
  },
  {
    id: '3', user: 'jvines', album: 'DAMN.', artist: 'Kendrick Lamar', year: '2017',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/86/c9/bb/86c9bb30-fe3d-442e-33c1-c106c4d23705/17UMGIM88776.rgb.jpg/500x500bb.jpg',
    rating: 10, likeCount: 47, loggedDate: 'May 5, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: null,
  },
  {
    id: '4', user: 'priya_r', album: 'SOS', artist: 'SZA', year: '2022',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/bd/3b/a9/bd3ba9fb-9609-144f-bcfe-ead67b5f6ab3/196589564931.jpg/500x500bb.jpg',
    rating: 8, likeCount: 9, loggedDate: 'May 5, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Long but never boring. SZA somehow makes 23 tracks feel cohesive. Her voice is doing everything.',
  },
  {
    id: '5', user: 'tomfitz', album: 'Random Access Memories', artist: 'Daft Punk', year: '2013',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e8/43/5f/e8435ffa-b6b9-b171-40ab-4ff3959ab661/886443919266.jpg/500x500bb.jpg',
    rating: null, likeCount: 5, loggedDate: 'May 4, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: null,
  },
  {
    id: '6', user: 'nadia_w', album: 'Currents', artist: 'Tame Impala', year: '2015',
    artworkUrl: 'https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/a8/2e/b4/a82eb490-f30a-a321-461a-0383c88fec95/15UMGIM23316.rgb.jpg/500x500bb.jpg',
    rating: 9, likeCount: 22, loggedDate: 'May 3, 2026', avatarUrl: null as string | null, isReListened: false, albumId: '', isPro: false,
    review: 'Kevin Parker locked himself in a studio and came out with the most immersive headphone album of the decade. "Eventually" breaks my heart every single time.',
  },
];

const AGO = ['2m ago', '14m ago', '1h ago', '2h ago', '3h ago', '5h ago'];

type FriendEntry = typeof PLACEHOLDER_FRIENDS[number] & {
  /** "@handle" when the account picked a username, else their display name. */
  handle?: string;
};

const FRIEND_COMMENTS: ReviewComment[] = [
  { id: 'fc1',  reviewId: '1', userId: 'u1', username: 'vinyl_ghost',   body: 'Save Your Tears (Remix) was everywhere but the OG hits different.',       createdAt: '1h ago'    },
  { id: 'fc2',  reviewId: '1', userId: 'u2', username: 'deepcut_dave',  body: 'Faith as the closer is genuinely haunting. Great listen.',                 createdAt: '30m ago'   },
  { id: 'fc3',  reviewId: '2', userId: 'u3', username: 'tape_hiss',     body: 'seven is so underrated on this album. Perfect little track.',              createdAt: '2h ago'    },
  { id: 'fc4',  reviewId: '2', parentCommentId: 'fc3', userId: 'u4', username: 'sara_k', body: 'Agreed! It feels like a secret you weren\'t supposed to hear.', createdAt: '1h ago' },
  { id: 'fc5',  reviewId: '3', userId: 'u5', username: 'freq_check',    body: 'DUCKWORTH closing this out is one of the greatest album endings ever.',    createdAt: '3h ago'    },
  { id: 'fc6',  reviewId: '3', userId: 'u6', username: 'bass_drop_bb',  body: 'Humble is peak but XXX is the real highlight for me.',                     createdAt: '2h ago'    },
  { id: 'fc7',  reviewId: '4', userId: 'u7', username: 'moonrise_mix',  body: 'Kill Bill is a top 5 song of the decade no debate.',                       createdAt: '4h ago'    },
  { id: 'fc8',  reviewId: '5', userId: 'u8', username: 'analog_kid',    body: 'Giorgio by Moroder is 9 minutes of absolute perfection.',                  createdAt: '5h ago'    },
  { id: 'fc9',  reviewId: '5', parentCommentId: 'fc8', userId: 'u9', username: 'tomfitz', body: 'Giorgio knew what he was doing — legend.',              createdAt: '4h ago'    },
  { id: 'fc10', reviewId: '6', userId: 'u10', username: 'lo_freq',      body: 'The Less I Know The Better never gets old. True indie-pop masterpiece.',   createdAt: '6h ago'    },
];

// ─── Module-level cache — persists across navigations ─────────────────────────

const cache: {
  albums?:         CatalogAlbum[];
  songs?:          CatalogTrack[];
  artists?:        CatalogArtist[];
  popularReviews?: PopularReview[];
  userId?:         string;
  fetchedAt?:      number;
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
const FRIEND_PLAYLIST_CARD = 238;
const REVIEW_CARD_W    = 272;
const FALLBACK_BG      = '#2e2018';

// ─── Shared components ────────────────────────────────────────────────────────

function Section({ title, loading, onSeeAll, children }: { title: string; loading: boolean; onSeeAll?: () => void; children: React.ReactNode }) {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  return (
    <View style={s.section}>
      <View style={s.sectionHeader}>
        <Text style={[s.sectionLabel, { color: colors.text }]}>{title}</Text>
        {onSeeAll && (
          <Pressable onPress={onSeeAll} hitSlop={12} accessibilityRole="button" accessibilityLabel={`See all ${title}`} style={({ pressed }) => [s.seeAll, { opacity: pressed ? 0.6 : 1 }]}>
            <Text style={[s.seeAllText, { color: colorScheme === 'dark' ? '#D4A017' : '#805E00' }]}>See all</Text>
          </Pressable>
        )}
      </View>
      {loading ? (
        <View style={s.sectionLoader}>
          <ActivityIndicator color="#D4A017" />
        </View>
      ) : children}
    </View>
  );
}

function ArtFallback({ size, radius, label }: { size: number; radius: number; label: string }) {
  return (
    <View style={[s.fallback, { width: size, height: size, borderRadius: radius }]}>
      <Text style={[s.fallbackText, { fontSize: size * 0.32 }]}>{(label ?? '?')[0]?.toUpperCase()}</Text>
    </View>
  );
}

// ─── Volume + bars badge ──────────────────────────────────────────────────────

const COVER_BARS = [4, 5, 6, 7, 8, 10, 11, 13, 14, 16];

function VolumeBadge({ rating, showNumber, isDark, cover }: { rating: number; showNumber?: boolean; isDark?: boolean; /** On a cover-coloured card: bars in the card's own ink. */ cover?: CoverColors }) {
  const inactive = cover?.off ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  const active = cover?.text ?? '#D4A017';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <FontAwesome name="volume-up" size={10} color={rating > 0 ? active : inactive} />
      <VolumeBars rating={rating} activeColor={active} inactiveColor={inactive} {...(cover && { heights: COVER_BARS, barWidth: 3 })} />
      {showNumber && rating > 0 && (
        <Text style={{ color: active, fontSize: cover ? 13 : 11, fontWeight: '800' }}>{rating}</Text>
      )}
    </View>
  );
}

// Last tile of a row.
function SeeMoreTile({ size, circle, stretch, isDark, onPress }: { size: number; circle?: boolean; stretch?: boolean; isDark: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        width: size, borderRadius: circle ? size / 2 : 10,
        ...(stretch ? { flex: 1 } : { height: size }),
        justifyContent: 'center', alignItems: 'center',
        backgroundColor: isDark ? '#241811' : '#FFFFFF',
        opacity: pressed ? 0.7 : 1,
      })}>
      <Text style={{ fontSize: 14, fontWeight: '800', textAlign: 'center', letterSpacing: -0.2, color: isDark ? '#f5e6c8' : '#1A0F0A' }}>See{'\n'}More</Text>
    </Pressable>
  );
}

// ─── Album card ───────────────────────────────────────────────────────────────

function AlbumCard({ item, rank, isDark, isLogged, onPress }: { item: CatalogAlbum; rank: number; isDark: boolean; isLogged?: boolean; onPress: () => void }) {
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
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]} numberOfLines={1}>
        {isLogged && <ListendMark />}{item.title}
      </Text>
      <Text style={[s.cardSub,   { color: isDark ? '#A08060' : '#6B4C35' }]} numberOfLines={1}>{item.artist}</Text>
    </Pressable>
  );
}

// ─── Artist card (circular) ───────────────────────────────────────────────────

function ArtistCard({ item, isDark, onPress }: { item: CatalogArtist; isDark: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.card, { width: ARTIST_CARD, alignItems: 'center', opacity: pressed ? 0.7 : 1 }]}>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: ARTIST_CARD, height: ARTIST_CARD, borderRadius: ARTIST_CARD / 2 }} contentFit="cover" cachePolicy="disk" transition={200} />
      ) : (
        <ArtFallback size={ARTIST_CARD} radius={ARTIST_CARD / 2} label={item.name} />
      )}
      <Text style={[s.cardTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A', textAlign: 'center' }]} numberOfLines={1}>{item.name}</Text>
      {!!item.genre && <Text style={[s.cardSub, { color: isDark ? '#A08060' : '#6B4C35', textAlign: 'center' }]} numberOfLines={1}>{item.genre}</Text>}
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
  liked,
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
  liked: boolean;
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
  const displayCount = item.likeCount + (liked ? 1 : 0);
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
  commentsExpanded,
  onToggleComments,
  onAddComment,
  onClose,
  onAlbumPress,
  onUsernamePress,
  onAuthorPress,
  onReport,
  liked,
  onLike,
  isDark,
  colors,
}: {
  review: PopularReview;
  comments: ReviewComment[];
  commentsExpanded: boolean;
  onToggleComments: () => void;
  onAddComment: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  onAuthorPress?: (userId: string) => void;
  onReport?: () => void;
  liked: boolean;
  onLike: () => void;
  isDark: boolean;
  colors: any;
}) {
  const commentCount = comments.length;
  const bg = isDark ? colors.background : colors.background;
  const border = isDark ? '#3a2820' : '#DDD3C2';
  const c = useCoverCard(review.artworkUrl, isDark);

  // RN's SafeAreaView is a no-op on Android, so add the nav bar on top.
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const keyboardPad = keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: bg, paddingBottom: keyboardPad }}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={rm.header}>
            <Pressable onPress={onClose} hitSlop={12} style={rm.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={isDark ? '#A08060' : '#6B4C35'} />
            </Pressable>
            <Text style={[rm.headerTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>Review</Text>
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
                  <FontAwesome name="flag-o" size={15} color={isDark ? '#A08060' : '#6B4C35'} />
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
            <View style={[frm.likeCommentRow, { borderColor: border }]}>
              <Pressable onPress={onLike} hitSlop={8} style={frm.likeBtn}>
                <FontAwesome
                  name={liked ? 'heart' : 'heart-o'}
                  size={15}
                  color={liked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35')}
                />
                <Text style={[frm.likeCount, { color: liked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35') }]}>
                  {review.likeCount + (liked ? 1 : 0)}
                </Text>
              </Pressable>
              <Pressable
                onPress={onToggleComments}
                hitSlop={8}
                style={[rm.commentsToggle, { backgroundColor: isDark ? '#241811' : '#FFFFFF', flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={isDark ? '#f5e6c8' : '#1A0F0A'}
                />
                <Text style={[rm.commentsToggleText, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>
                  {commentCount === 0
                    ? 'No comments yet'
                    : `${commentCount} comment${commentCount !== 1 ? 's' : ''}`}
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
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Friend full row (used in See More list — popular-review style) ───────────

// ─── Friend full row (used in See More list — popular-review style) ───────────

function FriendFullRow({
  friend,
  isDark,
  colors,
  onAlbumPress,
  onUsernamePress,
  onMentionPress,
  liked: likedProp,
  onLike,
}: {
  friend: FriendEntry;
  isDark: boolean;
  colors: any;
  onAlbumPress: () => void;
  onUsernamePress?: () => void;
  onMentionPress: (username: string) => void;
  liked?: boolean;
  onLike?: () => void;
}) {
  const router = useRouter();
  const [likedLocal,       setLikedLocal]       = useState(false);
  const liked = likedProp ?? likedLocal;
  const [likeCount,        setLikeCount]        = useState(friend.likeCount);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [localComments,    setLocalComments]    = useState(
    FRIEND_COMMENTS.filter(c => c.reviewId === friend.id)
  );

  const c = useCoverCard(friend.artworkUrl, isDark);

  function handleAddComment(body: string, parentId?: string | null, commenterUsername?: string, replyToUsername?: string, avatarUrl?: string | null, commenterHandle?: string) {
    setLocalComments(prev => [...prev, {
      id: `ffc_${Date.now()}`, reviewId: friend.id,
      userId: 'me', username: commenterUsername ?? 'me', handle: commenterHandle ?? '@me', body,
      parentCommentId: parentId ?? undefined,
      replyToUsername: replyToUsername ?? null,
      avatarUrl: avatarUrl ?? null,
      createdAt: 'just now',
    }]);
  }

  return (
    <View style={[flr.card, { backgroundColor: c.bg }]}>
      {/* Album row */}
      <Pressable onPress={onAlbumPress} style={({ pressed }) => [flr.topRow, { opacity: pressed ? 0.7 : 1 }]}>
        <ExpoImage source={{ uri: friend.artworkUrl }} style={flr.art} contentFit="cover" cachePolicy="disk" transition={200} />
        <View style={flr.albumInfo}>
          <Text style={[flr.albumTitle, { color: c.text }]} numberOfLines={2}>{friend.album}</Text>
          <Text style={[flr.albumArtist, { color: c.subtext }]} numberOfLines={1}>{friend.artist} · {friend.year}</Text>
          {friend.rating != null && (
            <View style={flr.ratingRow}>
              <VolumeBadge rating={friend.rating} showNumber cover={c} />
            </View>
          )}
        </View>
      </Pressable>

      {/* Review text */}
      {friend.review ? (
        <Text style={[flr.reviewText, { color: c.text }]}>
          <MentionText text={friend.review} onPress={onMentionPress} color={c.text} />
        </Text>
      ) : (
        <Text style={[flr.reviewText, { color: c.subtext }]}>
          No written review.
        </Text>
      )}

      {/* Footer */}
      <View style={flr.footer}>
        <Pressable
          style={flr.userRow}
          onPress={onUsernamePress}
          hitSlop={6}>
          <ProRing who={friend.user} size={26} on={c.bg}>
            <View style={[flr.avatar, { backgroundColor: avatarColor(friend.user), overflow: 'hidden' }]}>
              {friend.avatarUrl
                ? <ExpoImage source={{ uri: friend.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                : <Text style={flr.avatarLetter}>{(friend.handle ?? friend.user).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
              }
            </View>
          </ProRing>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[flr.username, { color: c.text }]}>{friend.handle ?? `@${friend.user}`}</Text>
              {friend.isPro && <ProBadge size="xs" color={c.text} />}
            </View>
            <Text style={[flr.listenedDate, { color: c.subtext }]}>Listend {friend.loggedDate}</Text>
          </View>
        </Pressable>
        <View style={flr.footerActions}>
          <Pressable onPress={() => setCommentsExpanded(p => !p)} hitSlop={8} style={flr.actionBtn}>
            <FontAwesome name="comment-o" size={16} color={c.text} />
            <Text style={[flr.actionCount, { color: c.text }]}>{localComments.length}</Text>
          </Pressable>
          <Pressable onPress={() => { if (onLike) { onLike(); } else { setLikedLocal(p => !p); } setLikeCount(n => liked ? n - 1 : n + 1); }} hitSlop={8} style={flr.actionBtn}>
            <FontAwesome name={liked ? 'heart' : 'heart-o'} size={16} color={c.text} />
            <Text style={[flr.actionCount, { color: c.text }]}>{likeCount}</Text>
          </Pressable>
        </View>
      </View>

      {commentsExpanded && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 4, backgroundColor: isDark ? '#241811' : '#FFFFFF' }}>
          <CommentsSection
            comments={localComments}
            isDark={isDark}
            colors={colors}
            onAddComment={handleAddComment}
            onUsernamePress={(username) => navigateToProfile(username, router)}
            large
          />
        </View>
      )}
    </View>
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
            <FontAwesome name="quote-left" size={12} color="#1A0F0A" />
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
          {friend.isReListened && <FontAwesome name="repeat" size={11} color="#D4A017" />}
        </View>
      )}
    </Pressable>
  );
}

// ─── Friend review modal ───────────────────────────────────────────────────────

function FriendReviewModal({
  friend,
  comments,
  liked,
  onLike,
  onAddComment,
  isDark,
  colors,
  onClose,
  onAlbumPress,
  onUsernamePress,
  onReport,
}: {
  friend: FriendEntry;
  comments: ReviewComment[];
  liked: boolean;
  onLike: () => void;
  onAddComment: (body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null) => void;
  isDark: boolean;
  colors: any;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  onReport?: () => void;
}) {
  const [commentsExpanded, setCommentsExpanded] = useState(false);

  const bg     = isDark ? colors.background : colors.background;
  const border = isDark ? '#3a2820' : '#DDD3C2';
  const c = useCoverCard(friend.artworkUrl, isDark);

  // RN's SafeAreaView is a no-op on Android, so add the nav bar on top.
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const keyboardPad = keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: bg, paddingBottom: keyboardPad }}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={rm.header}>
            <Pressable onPress={onClose} hitSlop={12} style={rm.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={isDark ? '#A08060' : '#6B4C35'} />
            </Pressable>
            <Text style={[rm.headerTitle, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>Listen</Text>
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
                  <FontAwesome name="flag-o" size={15} color={isDark ? '#A08060' : '#6B4C35'} />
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
            <View style={[frm.likeCommentRow, { borderColor: border }]}>
              <Pressable onPress={onLike} hitSlop={8} style={frm.likeBtn}>
                <FontAwesome
                  name={liked ? 'heart' : 'heart-o'}
                  size={15}
                  color={liked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35')}
                />
                <Text style={[frm.likeCount, { color: liked ? '#D4A017' : (isDark ? '#A08060' : '#6B4C35') }]}>
                  {friend.likeCount + (liked ? 1 : 0)}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setCommentsExpanded(prev => !prev)}
                hitSlop={8}
                style={[rm.commentsToggle, { backgroundColor: isDark ? '#241811' : '#FFFFFF', flex: 1 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={isDark ? '#f5e6c8' : '#1A0F0A'}
                />
                <Text style={[rm.commentsToggleText, { color: isDark ? '#f5e6c8' : '#1A0F0A' }]}>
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
              />
            )}
          </ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Friends Recent Activity types + fetch ────────────────────────────────────

type FriendProfile = { id: string; username: string | null; handle: string; avatarUrl: string | null; isPro: boolean };

type FriendActivityItem =
  | { kind: 'top5';            key: string; friend: FriendProfile; category: string; itemId: string; itemName: string; itemImageUrl: string | null; position: number; dateMs: number; dateLabel: string }
  | { kind: 'likedArtist';     key: string; friend: FriendProfile; artistId: string; name: string; artworkUrl: string | null; dateMs: number; dateLabel: string }
  | { kind: 'likedPlaylist';   key: string; friend: FriendProfile; targetId: string; ownerId: string | null; ownerHandle: string | null; name: string; count: string | null; artworkUrls: string[]; dateMs: number; dateLabel: string }
  | { kind: 'createdPlaylist'; key: string; friend: FriendProfile; playlistId: string; isSongPlaylist: boolean; name: string; count: string | null; artworkUrls: string[]; dateMs: number; dateLabel: string }
  | { kind: 'wantToListen';    key: string; friend: FriendProfile; albumId: string; title: string; artist: string; artworkUrl: string | null; dateMs: number; dateLabel: string }
  | { kind: 'flippedRecord';   key: string; friend: FriendProfile; albumTitle: string; albumArtist: string; artworkUrl: string | null; dateMs: number; dateLabel: string };

/** "24 albums"; null when empty, so the card just leaves the line out. */
function playlistCount(n: number | null | undefined, noun: 'album' | 'song'): string | null {
  return n ? `${n} ${noun}${n === 1 ? '' : 's'}` : null;
}

function faDateLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

async function fetchFriendsActivity(uid: string): Promise<FriendActivityItem[]> {
  const [{ data: outRows }, { data: inRows }] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', uid),
    supabase.from('follows').select('follower_id').eq('following_id', uid),
  ]);
  if (!outRows?.length || !inRows?.length) return [];
  const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
  const friendIds = [...new Set((outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string))];
  if (friendIds.length === 0) return [];

  const { data: profiles } = await supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro').in('id', friendIds);
  const profileMap = new Map<string, FriendProfile>();
  for (const p of (profiles ?? []) as any[]) profileMap.set(p.id, { id: p.id, username: p.username, handle: handleOrName(p.username, p.display_name, p.id), avatarUrl: p.avatar_url, isPro: !!(p.is_pro) });

  const items: FriendActivityItem[] = [];

  const [{ data: top5Rows }, { data: likedArtistRows }, { data: allLikedPlRows }, { data: createdPlRows }, { data: wantRows }, { data: flipRows }, { data: createdSongPlRows }] =
    await Promise.all([
      supabase.from('top5_changes').select('id, user_id, category, item_id, item_name, item_image_url, position, changed_at').in('user_id', friendIds).order('changed_at', { ascending: false }).limit(60),
      supabase.from('liked_artists').select('user_id, artist_id, name, artwork_url, created_at').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('likes').select('user_id, target_id, created_at').in('user_id', friendIds).eq('target_type', 'playlist').not('target_id', 'ilike', 'featured:%').order('created_at', { ascending: false }).limit(60),
      supabase.from('playlists').select('id, user_id, name, created_at, playlist_albums(count)').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('want_to_listen').select('user_id, spotify_id, title, artist, artwork_url, created_at').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('flip_records').select('id, user_id, album_title, album_artist, artwork_url, flipped_at').in('user_id', friendIds).order('flipped_at', { ascending: false }).limit(60),
      // The feed keeps 30 items, so older ones than that can never show.
      supabase.from('song_playlists').select('id').in('user_id', friendIds).order('created_at', { ascending: false }).limit(30),
    ]);

  // Song playlist likes carry a 'song:' prefix and live in song_playlists.
  const likedPlRows     = ((allLikedPlRows ?? []) as any[]).filter(r => !isSongPlaylistLikeId(r.target_id));
  const likedSongPlRows = ((allLikedPlRows ?? []) as any[]).filter(r => isSongPlaylistLikeId(r.target_id)).slice(0, 30);
  const songPlId = (targetId: string) => targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length);
  const createdSongPlIds = ((createdSongPlRows ?? []) as any[]).map(r => r.id as string);
  const songPls = new Map(
    ((await fetchSongPlaylistsByIds([...createdSongPlIds, ...likedSongPlRows.map(r => songPlId(r.target_id))])) ?? []).map(p => [p.id, p]),
  );

  for (const r of (top5Rows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'top5', key: `top5-${r.id}`, friend, category: r.category, itemId: r.item_id, itemName: r.item_name, itemImageUrl: r.item_image_url ?? null, position: r.position, dateMs: new Date(r.changed_at).getTime(), dateLabel: faDateLabel(r.changed_at) });
  }

  for (const r of (likedArtistRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'likedArtist', key: `la-${r.user_id}-${r.artist_id}`, friend, artistId: r.artist_id, name: r.name ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  if (likedPlRows.length > 0 || likedSongPlRows.length > 0) {
    const plIds = likedPlRows.map(r => r.target_id as string);
    const [{ data: plData }, artworkMap] = await Promise.all([supabase.from('playlists').select('id, name, user_id, playlist_albums(count)').in('id', plIds), fetchPlaylistCovers(plIds)]);
    const plNameMap  = new Map((plData ?? []).map((p: any) => [p.id as string, p.name as string]));
    const plCountMap = new Map((plData ?? []).map((p: any) => [p.id as string, p.playlist_albums?.[0]?.count as number | undefined]));
    const plOwnerMap = new Map((plData ?? []).map((p: any) => [p.id as string, p.user_id as string]));
    // The playlist's creator is usually not one of the friends, so look them up.
    const ownerIds = [...new Set([...plOwnerMap.values(), ...likedSongPlRows.map(r => songPls.get(songPlId(r.target_id))?.userId).filter((id): id is string => !!id)])].filter(id => !profileMap.has(id));
    const { data: ownerRows } = ownerIds.length > 0
      ? await supabase.from('profiles').select('id, username, display_name').in('id', ownerIds)
      : { data: [] };
    const ownerHandleMap = new Map<string, string>();
    for (const [id, p] of profileMap) ownerHandleMap.set(id, p.handle);
    for (const p of (ownerRows ?? []) as any[]) ownerHandleMap.set(p.id, handleOrName(p.username, p.display_name, p.id));
    for (const r of likedPlRows) {
      const friend = profileMap.get(r.user_id); if (!friend) continue;
      const ownerId = plOwnerMap.get(r.target_id) ?? null;
      items.push({ kind: 'likedPlaylist', key: `lp-${r.user_id}-${r.target_id}`, friend, targetId: r.target_id, ownerId, ownerHandle: ownerId ? (ownerHandleMap.get(ownerId) ?? null) : null, name: plNameMap.get(r.target_id) ?? 'Playlist', count: playlistCount(plCountMap.get(r.target_id), 'album'), artworkUrls: artworkMap.get(r.target_id) ?? [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
    for (const r of likedSongPlRows) {
      const friend = profileMap.get(r.user_id);
      const pl = songPls.get(songPlId(r.target_id));
      if (!friend || !pl) continue;
      items.push({ kind: 'likedPlaylist', key: `lp-${r.user_id}-${r.target_id}`, friend, targetId: r.target_id, ownerId: pl.userId, ownerHandle: ownerHandleMap.get(pl.userId) ?? null, name: pl.name, count: playlistCount(pl.songs.length, 'song'), artworkUrls: songPlaylistCovers(pl), dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
  }

  for (const id of createdSongPlIds) {
    const pl = songPls.get(id);
    const friend = pl && profileMap.get(pl.userId);
    if (!pl || !friend) continue;
    items.push({ kind: 'createdPlaylist', key: `csp-${pl.id}`, friend, playlistId: pl.id, isSongPlaylist: true, name: pl.name, count: playlistCount(pl.songs.length, 'song'), artworkUrls: songPlaylistCovers(pl), dateMs: new Date(pl.createdAt).getTime(), dateLabel: faDateLabel(pl.createdAt) });
  }

  if (createdPlRows && createdPlRows.length > 0) {
    const plIds = (createdPlRows as any[]).map(r => r.id as string);
    const artworkMap = await fetchPlaylistCovers(plIds);
    for (const r of createdPlRows as any[]) {
      const friend = profileMap.get(r.user_id); if (!friend) continue;
      items.push({ kind: 'createdPlaylist', key: `cp-${r.user_id}-${r.id}`, friend, playlistId: r.id, isSongPlaylist: false, name: r.name ?? 'Playlist', count: playlistCount(r.playlist_albums?.[0]?.count, 'album'), artworkUrls: artworkMap.get(r.id) ?? [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
  }

  for (const r of (wantRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'wantToListen', key: `wtl-${r.user_id}-${r.spotify_id}`, friend, albumId: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (flipRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'flippedRecord', key: `flip-${r.id}`, friend, albumTitle: r.album_title ?? '', albumArtist: r.album_artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.flipped_at).getTime(), dateLabel: faDateLabel(r.flipped_at) });
  }

  items.sort((a, b) => b.dateMs - a.dateMs);
  return items.slice(0, 30);
}

async function fetchFriendsRecentListened(uid: string): Promise<FriendEntry[]> {
  const [{ data: outRows }, { data: inRows }] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', uid),
    supabase.from('follows').select('follower_id').eq('following_id', uid),
  ]);
  if (!outRows?.length || !inRows?.length) return [];
  const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
  const friendIds = [...new Set((outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string))];
  if (friendIds.length === 0) return [];

  const { data: profiles } = await supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro').in('id', friendIds);
  const profileMap = new Map<string, { username: string | null; handle: string; avatarUrl: string | null; isPro: boolean }>();
  for (const p of (profiles ?? []) as any[]) profileMap.set(p.id, { username: p.username, handle: handleOrName(p.username, p.display_name, p.id), avatarUrl: p.avatar_url, isPro: !!(p.is_pro) });

  const [{ data: rows }, { data: reListenRows }] = await Promise.all([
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
        likeCount: 0,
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
        likeCount: 0,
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

const FA_PILL: Record<string, { label: string; icon: string }> = {
  top5:            { label: 'Top 5',            icon: 'list-ol'  },
  likedArtist:     { label: 'Liked Artist',     icon: 'heart'    },
  likedPlaylist:   { label: 'Liked Playlist',   icon: 'heart'    },
  createdPlaylist: { label: 'New Playlist',     icon: 'list'     },
  wantToListen:    { label: 'Want to Listen',   icon: 'bookmark' },
  flippedRecord:   { label: 'Flipped a Record', icon: 'random'   },
};

// What the friend did: a small solid tag, never an outline.
function ActivityTag({ icon, label, isDark }: { icon: string; label: string; isDark: boolean }) {
  const ink = isDark ? '#F5ECD8' : '#1A0F0A';
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 4, borderRadius: 11, height: 22, paddingHorizontal: 7, marginTop: 2, backgroundColor: isDark ? '#3A2820' : '#EBDDB9' }}>
      <FontAwesome name={icon as any} size={10} color={ink} />
      <Text style={{ color: ink, fontSize: 10.5, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

function FriendActivityCard({
  item, isDark, colors, onPress, onUsernamePress,
}: {
  item: FriendActivityItem;
  isDark: boolean;
  colors: typeof Colors.light;
  onPress: () => void;
  onUsernamePress: () => void;
}) {
  const pill = FA_PILL[item.kind];
  const artSize = FRIEND_CARD - 24;
  const fallback = isDark ? '#3a2820' : '#E6DDCF';

  let imageUrl: string | null = null;
  let isCircle = false;
  let mosaicUrls: string[] | null = null;
  let itemName = '';
  let itemSub: string | null = null;

  if (item.kind === 'top5') {
    imageUrl = item.itemImageUrl;
    isCircle = item.category === 'artists';
    itemName = item.itemName;
    const cat = item.category.charAt(0).toUpperCase() + item.category.slice(1);
    itemSub = `Top 5 ${cat} · #${item.position}`;
  } else if (item.kind === 'likedArtist') {
    imageUrl = item.artworkUrl; isCircle = true; itemName = item.name;
  } else if (item.kind === 'likedPlaylist') {
    mosaicUrls = item.artworkUrls; itemName = item.name;
    if (item.targetId.startsWith('featured:')) itemSub = 'by Listend';
    else itemSub = [item.ownerHandle && `by ${item.ownerHandle}`, item.count].filter(Boolean).join(' · ') || null;
  } else if (item.kind === 'createdPlaylist') {
    mosaicUrls = item.artworkUrls; itemName = item.name; itemSub = item.count;
  } else if (item.kind === 'wantToListen') {
    imageUrl = item.artworkUrl; itemName = item.title; itemSub = item.artist;
  } else if (item.kind === 'flippedRecord') {
    imageUrl = item.artworkUrl; itemName = item.albumTitle; itemSub = item.albumArtist;
  }

  // Two or more covers are fanned out, which takes a wider card.
  const hand = mosaicUrls ? handCovers(mosaicUrls) : [];
  const fanned = hand.length > 1;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [{
        width: fanned ? FRIEND_PLAYLIST_CARD : FRIEND_CARD, borderRadius: 14, padding: 12,
        gap: 5,
        backgroundColor: isDark ? '#241811' : '#FFFFFF',
        opacity: pressed ? 0.7 : 1,
      }]}>
      {fanned ? (
        <CoverHand urls={hand} size={artSize} />
      ) : mosaicUrls !== null ? (
        <PlaylistThumb urls={hand} size={artSize} colors={{ fill: fallback, ink: colors.subtext }} />
      ) : imageUrl ? (
        <ExpoImage source={{ uri: imageUrl }} style={{ width: artSize, height: artSize, borderRadius: isCircle ? artSize / 2 : 10 }} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={{ width: artSize, height: artSize, borderRadius: isCircle ? artSize / 2 : 10, backgroundColor: fallback, justifyContent: 'center', alignItems: 'center' }}>
          <Text style={{ color: isDark ? '#7a5535' : '#a07850', fontSize: 28, fontWeight: '700' }}>{itemName.charAt(0)}</Text>
        </View>
      )}
      <Pressable onPress={(e) => { e.stopPropagation?.(); onUsernamePress(); }} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 }} numberOfLines={1}>{item.friend.handle}</Text>
        {item.friend.isPro && <ProBadge size="xs" />}
      </Pressable>
      <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700', lineHeight: 18 }} numberOfLines={2}>{itemName}</Text>
      {itemSub ? <Text style={{ color: colors.subtext, fontSize: 12 }} numberOfLines={1}>{itemSub}</Text> : null}
      <ActivityTag icon={pill.icon} label={pill.label} isDark={isDark} />
      <Text style={{ color: colors.subtext, fontSize: 11 }} numberOfLines={1}>{item.dateLabel}</Text>
    </Pressable>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function HomeScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme ?? 'light'];
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();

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
  const [refreshing,     setRefreshing]     = useState(false);
  const [friendsListened,        setFriendsListened]        = useState<FriendEntry[]>([]);
  const [friendsListenedLoading, setFriendsListenedLoading] = useState(false);
  const [likedReviews, setLikedReviews] = useState<Set<string>>(new Set());
  const pendingLikeToggles = useRef<Set<string>>(new Set());


  const [friendsActivity,        setFriendsActivity]        = useState<FriendActivityItem[]>([]);
  const [friendsActivityLoading, setFriendsActivityLoading] = useState(false);
  const [showAllFriendActivity,  setShowAllFriendActivity]  = useState(false);
  const [showAllAlbums,          setShowAllAlbums]          = useState(false);
  const [showAllSongs,           setShowAllSongs]           = useState(false);
  const [showAllArtists,         setShowAllArtists]         = useState(false);

  // Friend review modal state
  const [expandedFriend, setExpandedFriend] = useState<FriendEntry | null>(null);
  const [showAllFriends, setShowAllFriends] = useState(false);

  // Comments state for popular reviews
  const [expandedReview,     setExpandedReview]     = useState<PopularReview | null>(null);
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [commentsMap, setCommentsMap] = useState<Map<string, ReviewComment[]>>(new Map());

  const popularReviewIdsKey = popularReviews.map(r => r.id).join(',');
  useEffect(() => {
    if (!user?.id || popularReviews.length === 0) return;
    const ids = popularReviews.map(r => r.id);
    supabase.from('likes').select('target_id')
      .eq('target_type', 'review').eq('user_id', user.id).in('target_id', ids)
      .then(({ data }) => {
        setLikedReviews(prev => {
          const next = new Set(prev);
          for (const r of (data ?? []) as any[]) next.add(r.target_id as string);
          return next;
        });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popularReviewIdsKey, user?.id]);

  useEffect(() => {
    if (!user?.id || friendsListened.length === 0) return;
    const ids = friendsListened.map(r => r.id);
    supabase.from('likes').select('target_id')
      .eq('target_type', 'review').eq('user_id', user.id).in('target_id', ids)
      .then(({ data }) => {
        setLikedReviews(prev => {
          const next = new Set(prev);
          for (const r of (data ?? []) as any[]) next.add(r.target_id as string);
          return next;
        });
      });
  }, [friendsListened.length, user?.id]);

  function handleLikeReview(id: string) {
    if (!user) return;
    if (pendingLikeToggles.current.has(id)) return; // ignore taps while the previous toggle is still in flight
    pendingLikeToggles.current.add(id);

    const wasLiked = likedReviews.has(id);
    setLikedReviews(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    const done = () => pendingLikeToggles.current.delete(id);
    if (wasLiked) {
      supabase.from('likes').delete()
        .eq('user_id', user.id).eq('target_type', 'review').eq('target_id', id)
        .then(({ error }) => {
          if (error) setLikedReviews(prev => { const n = new Set(prev); n.add(id); return n; });
        })
        .then(done);
    } else {
      // Owner must be parsed, not split on the first "_" — a re-listen review's
      // id starts `relisten_`, and writing that into the uuid column made the
      // insert fail, which reverted the heart the instant it was tapped.
      const ownerId = reviewOwnerId(id);
      if (!ownerId) {
        setLikedReviews(prev => { const n = new Set(prev); n.delete(id); return n; });
        done();
        return;
      }
      supabase.from('likes').insert({
        user_id: user.id, target_type: 'review', target_id: id, target_owner_id: ownerId,
      }).then(({ error }) => {
        // A unique-violation means the like already exists server-side (e.g. the
        // local "am I liking this?" state was stale) — the heart should stay filled,
        // not revert, since the user's intent (liked) already matches the DB.
        if (error && error.code !== '23505') {
          setLikedReviews(prev => { const n = new Set(prev); n.delete(id); return n; });
        } else if (!error && ownerId !== user.id) {
          supabase.from('notifications').insert({
            user_id: ownerId, type: 'like_review', actor_id: user.id, target_id: id,
          }).then(({ error: notifErr }) => {
            if (notifErr) console.error('[handleLikeReview] notification error:', notifErr.message);
          });
        }
      })
      .then(done);
    }
  }

  async function searchAndNavigateToAlbum(title: string, artist: string, artworkUrl: string, year: string) {
    navigateToAlbum(router, { id: '', title, artist, artworkUrl, year });
  }

  function openReview(item: PopularReview, openComments = false) {
    setExpandedReview(item);
    setExpandedCommentsId(openComments ? item.id : null);
    if (!commentsMap.has(item.id)) {
      fetchReviewComments(item.id).then(comments => {
        setCommentsMap(prev => {
          const m = new Map(prev);
          if (!m.has(item.id)) m.set(item.id, comments);
          return m;
        });
      });
    }
  }

  function openFriendReview(item: FriendEntry) {
    setExpandedFriend(item);
    if (!commentsMap.has(item.id)) {
      fetchReviewComments(item.id).then(loaded => {
        setCommentsMap(prev => {
          const m = new Map(prev);
          if (!m.has(item.id)) m.set(item.id, loaded);
          return m;
        });
      });
    }
  }

  function handleReviewCardPress(item: PopularReview) {
    openReview(item, false);
  }

  function handleReviewCommentCountPress(item: PopularReview) {
    openReview(item, true);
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

  useEffect(() => {
    if (!user?.id) return;
    setFriendsActivityLoading(true);
    fetchFriendsActivity(user.id)
      .then(setFriendsActivity)
      .finally(() => setFriendsActivityLoading(false));
  }, [user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    setFriendsListenedLoading(true);
    fetchFriendsRecentListened(user.id)
      .then(setFriendsListened)
      .finally(() => setFriendsListenedLoading(false));
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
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

  const onRefresh = useCallback(() => {
    if (!user?.id) return;
    setRefreshing(true);
    Promise.allSettled([
      fetchHomeThisWeek(user.id),
      fetchFriendsActivity(user.id),
      fetchFriendsRecentListened(user.id),
    ])
      .then(([home, activity, listened]) => {
        if (home.status === 'fulfilled') {
          const { albums: a, songs: s, artists: ar, popularReviews: pr } = home.value;
          if (a)  { cache.albums         = a;  setAlbums(a); }
          if (s)  { cache.songs          = s;  setSongs(s); }
          if (ar) { cache.artists        = ar; setArtists(ar); }
          if (pr) { cache.popularReviews = pr; setPopularReviews(pr); }
          if (a || s || ar || pr) { cache.userId = user.id; cache.fetchedAt = Date.now(); }
        }
        if (activity.status === 'fulfilled') setFriendsActivity(activity.value);
        if (listened.status === 'fulfilled') setFriendsListened(listened.value);
      })
      .finally(() => setRefreshing(false));
  }, [user?.id]);

  function handleFriendActivityPress(item: FriendActivityItem) {
    if (item.kind === 'top5') {
      if (item.category === 'albums') {
        router.push({ pathname: '/album-detail', params: { id: item.itemId, title: item.itemName, artworkUrl: item.itemImageUrl ?? '' } } as any);
      } else if (item.category === 'artists') {
        router.push({ pathname: '/artist-detail', params: { id: item.itemId, name: item.itemName } });
      } else {
        // Songs have no dedicated detail screen — go to the friend's profile
        // so their actual Top 5 songs are visible, instead of misusing the
        // artist-detail screen with a song's id/title.
        router.push({ pathname: '/user-profile', params: { userId: item.friend.id } });
      }
    } else if (item.kind === 'likedArtist') {
      router.push({ pathname: '/artist-detail', params: { id: item.artistId, name: item.name } });
    } else if (item.kind === 'likedPlaylist') {
      if (item.targetId.startsWith('featured:')) {
        router.push({ pathname: '/discover-featured-playlist', params: { id: item.targetId.replace('featured:', ''), name: item.name } } as any);
      } else if (isSongPlaylistLikeId(item.targetId)) {
        router.push({ pathname: '/song-playlist-detail', params: { id: item.targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length) } });
      } else {
        router.push({ pathname: '/playlist-detail', params: { id: item.targetId, ...(item.ownerId ? { userId: item.ownerId } : {}) } });
      }
    } else if (item.kind === 'createdPlaylist') {
      router.push(item.isSongPlaylist
        ? { pathname: '/song-playlist-detail', params: { id: item.playlistId } }
        : { pathname: '/playlist-detail', params: { id: item.playlistId, userId: item.friend.id } });
    } else if (item.kind === 'wantToListen') {
      navigateToAlbum(router, { id: item.albumId, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl ?? '' });
    } else if (item.kind === 'flippedRecord') {
      router.push('/flip-a-record' as any);
    }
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
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.tint} colors={[colors.tint]} />
      }>

      {/* Top cards share one slot of the content's 32pt gap: stacked straight
          in the ScrollView, two cards in a row sat ~80pt apart. The -32 cancels
          that slot when no card is showing, so Home starts exactly as before. */}
      <View style={{ marginBottom: (updateCardShown || showFirstAlbums || yearCardShown || reviewCardShown || top5CardShown || proCardShown) ? -14 : -32 }}>
      {/* App-store update prompt — only when this binary is older than the latest release */}
      <UpdateHomeCard colors={colors} onVisibleChange={setUpdateCardShown} />

      {/* Year in Review (15 Dec – 15 Jan), then the first-review nudge, then the Top 5
          starter for people without one, then the Pro promo, which hides itself for
          Pro users and for 14 days after dismissal. One card at a time, so Home
          never opens on two promos. */}
      {showFirstAlbums && <FirstAlbumsHomeCard colors={colors} />}

      {!updateCardShown && !showFirstAlbums && (
        <YearInReviewHomeCard
          colors={colors}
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
      {!updateCardShown && !yearCardShown && !showFirstAlbums && <ReviewHomeCard colors={colors} onVisibleChange={setReviewCardShown} />}
      {!updateCardShown && !yearCardShown && !reviewCardShown && !showFirstAlbums && <Top5HomeCard colors={colors} onVisibleChange={setTop5CardShown} />}
      {!updateCardShown && !yearCardShown && !reviewCardShown && !top5CardShown && !showFirstAlbums && <ProHomeCard colors={colors} onPress={() => showPaywall('home_card')} onVisibleChange={setProCardShown} />}
      </View>

      {/* 1 — Most Listend Albums This Week */}
      <Section title="Most Listend Albums This Week" loading={loading}>
        <FlatList
          horizontal
          data={albums.slice(0, 10)}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          renderItem={({ item, index }) => (
            <AlbumCard item={item} rank={index + 1} isDark={isDark} isLogged={loggedIds.has(item.id)} onPress={() => handleAlbumPress(item)} />
          )}
          ListFooterComponent={
            albums.length > 10 ? (
              <SeeMoreTile size={ALBUM_CARD} isDark={isDark} onPress={() => setShowAllAlbums(true)} />
            ) : null
          }
        />
      </Section>

      {/* 2 — Popular Reviews This Week */}
      <Section title="Popular Reviews This Week" loading={loading}>
        <FlatList
          horizontal
          data={popularReviews.slice(0, 10)}
          keyExtractor={item => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={[s.row, { alignItems: 'stretch' }]}
          renderItem={({ item }) => (
            <PopularReviewCard
              item={item}
              liked={likedReviews.has(item.id)}
              onLike={() => handleLikeReview(item.id)}
              onPress={() => handleReviewCardPress(item)}
              onAlbumPress={() => searchAndNavigateToAlbum(item.albumTitle, item.albumArtist, item.artworkUrl, item.albumYear)}
              onCommentCountPress={() => handleReviewCommentCountPress(item)}
              commentCount={commentsMap.has(item.id) ? (commentsMap.get(item.id)?.length ?? 0) : item.commentCount}
              isDark={isDark}
              colors={colors}
              onUsernamePress={() => router.push({ pathname: '/user-profile', params: { userId: item.userId } } as any)}
              onMentionPress={(username) => navigateToProfile(username, router)}
            />
          )}
          ListFooterComponent={
            <SeeMoreTile size={120} stretch isDark={isDark} onPress={() => router.push('/popular-reviews')} />
          }
        />
      </Section>

      {/* 3 — Friends Recent Listend. Hidden while empty (new accounts have no
          mutual friends yet), so People to Follow sits right under Popular Reviews. */}
      {(friendsListenedLoading || friendsListened.length > 0) && (
      <Section title="Friends Recent Listend" loading={friendsListenedLoading}>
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
          <SeeMoreTile size={FRIEND_CARD} isDark={isDark} onPress={() => setShowAllFriends(true)} />
        </ScrollView>
      </Section>
      )}

      {/* People to Follow — only for accounts following fewer than 3; hides itself otherwise */}
      {user?.id && <PeopleToFollowSection userId={user.id} colors={colors} />}

      {/* 4 — Friends Recent Activity */}
      {(friendsActivityLoading || friendsActivity.length > 0) && (
        <Section title="Friends Recent Activity" loading={friendsActivityLoading}>
          <FlatList
            horizontal
            data={friendsActivity.slice(0, 10)}
            keyExtractor={item => item.key}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[s.row, { alignItems: 'stretch' }]}
            renderItem={({ item }) => (
              <FriendActivityCard
                item={item}
                isDark={isDark}
                colors={colors}
                onUsernamePress={() => navigateToProfile(item.friend.username ?? '', router)}
                onPress={() => handleFriendActivityPress(item)}
              />
            )}
            ListFooterComponent={
              friendsActivity.length > 10 ? (
                <SeeMoreTile size={120} stretch isDark={isDark} onPress={() => setShowAllFriendActivity(true)} />
              ) : null
            }
          />
        </Section>
      )}

      {/* Friends Recent Activity — full list modal */}
      <Modal visible={showAllFriendActivity} animationType="slide" onRequestClose={() => setShowAllFriendActivity(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SafeAreaView style={{ flex: 1 }}>
            <SheetHeader title="Friends Recent Activity" onClose={() => setShowAllFriendActivity(false)} colors={colors} />
            <FlatList
              data={friendsActivity}
              keyExtractor={item => item.key}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 8, paddingBottom: 48 }}
              renderItem={({ item }) => {
                let imageUrl: string | null = null;
                let isCircle = false;
                let mosaicUrls: string[] | null = null;
                let itemName = '';
                let itemSub: string | null = null;
                const pill = FA_PILL[item.kind];

                if (item.kind === 'top5') {
                  imageUrl = item.itemImageUrl; isCircle = item.category === 'artists'; itemName = item.itemName;
                  const cat = item.category.charAt(0).toUpperCase() + item.category.slice(1);
                  itemSub = `Top 5 ${cat} · #${item.position}`;
                } else if (item.kind === 'likedArtist') {
                  imageUrl = item.artworkUrl; isCircle = true; itemName = item.name;
                } else if (item.kind === 'likedPlaylist') {
                  mosaicUrls = item.artworkUrls; itemName = item.name;
                  if (item.targetId.startsWith('featured:')) itemSub = 'by Listend';
                  else itemSub = [item.ownerHandle && `by ${item.ownerHandle}`, item.count].filter(Boolean).join(' · ') || null;
                } else if (item.kind === 'createdPlaylist') {
                  mosaicUrls = item.artworkUrls; itemName = item.name; itemSub = item.count;
                } else if (item.kind === 'wantToListen') {
                  imageUrl = item.artworkUrl; itemName = item.title; itemSub = item.artist;
                } else if (item.kind === 'flippedRecord') {
                  imageUrl = item.artworkUrl; itemName = item.albumTitle; itemSub = item.albumArtist;
                }

                const fallback = isDark ? '#3a2820' : '#E6DDCF';
                return (
                  <Pressable
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 14, opacity: pressed ? 0.72 : 1 })}
                    onPress={() => { setShowAllFriendActivity(false); handleFriendActivityPress(item); }}>
                    {mosaicUrls !== null ? (
                      <PlaylistThumb urls={mosaicUrls} size={68} colors={{ fill: fallback, ink: colors.subtext }} />
                    ) : imageUrl ? (
                      <ExpoImage source={{ uri: imageUrl }} style={{ width: 68, height: 68, borderRadius: isCircle ? 34 : 10, flexShrink: 0 }} contentFit="cover" cachePolicy="disk" />
                    ) : (
                      <View style={{ width: 68, height: 68, borderRadius: isCircle ? 34 : 10, backgroundColor: fallback, justifyContent: 'center', alignItems: 'center', flexShrink: 0 }}>
                        <Text style={{ color: isDark ? '#7a5535' : '#a07850', fontSize: 18, fontWeight: '700' }}>{itemName.charAt(0)}</Text>
                      </View>
                    )}
                    <View style={{ flex: 1, gap: 2 }}>
                      <Pressable onPress={() => { setShowAllFriendActivity(false); navigateToProfile(item.friend.username ?? '', router); }} hitSlop={6}>
                        <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={1}>
                          <Text style={{ color: colors.text, fontWeight: '700' }}>{item.friend.handle}</Text> · {item.dateLabel}
                        </Text>
                      </Pressable>
                      <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 }} numberOfLines={1}>{itemName}</Text>
                      {itemSub ? <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={1}>{itemSub}</Text> : null}
                      <ActivityTag icon={pill.icon} label={pill.label} isDark={isDark} />
                    </View>
                  </Pressable>
                );
              }}
            />
          </SafeAreaView>
        </View>
      </Modal>

      {/* All friends list modal */}
      <Modal visible={showAllFriends} animationType="slide" onRequestClose={() => setShowAllFriends(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0 }}>
          <SafeAreaView style={{ flex: 1 }}>
            <SheetHeader title="Friends Recent Listend" onClose={() => setShowAllFriends(false)} colors={colors} />
            <FlatList
              data={friendsListened}
              keyExtractor={item => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
              renderItem={({ item }) => (
                <FriendFullRow
                  friend={item}
                  liked={likedReviews.has(item.id)}
                  onLike={() => handleLikeReview(item.id)}
                  isDark={isDark}
                  colors={colors}
                  onAlbumPress={() => {
                    setShowAllFriends(false);
                    navigateToAlbum(router, { id: item.albumId, title: item.album, artist: item.artist, year: item.year, artworkUrl: item.artworkUrl });
                  }}
                  onUsernamePress={() => { setShowAllFriends(false); navigateToProfile(item.user, router); }}
                  onMentionPress={(username) => { setShowAllFriends(false); navigateToProfile(username, router); }}
                />
              )}
            />
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Friend review modal */}
      {expandedFriend && (
        <FriendReviewModal
          friend={expandedFriend}
          comments={commentsMap.get(expandedFriend.id) ?? []}
          liked={likedReviews.has(expandedFriend.id)}
          onLike={() => handleLikeReview(expandedFriend.id)}
          onAddComment={(body, parentId, u, rtu, av) => handleAddComment(expandedFriend.id, body, parentId, u, rtu, av)}
          isDark={isDark}
          colors={colors}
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
          comments={commentsMap.get(expandedReview.id) ?? []}
          commentsExpanded={expandedCommentsId === expandedReview.id}
          onToggleComments={() =>
            setExpandedCommentsId(prev => prev === expandedReview.id ? null : expandedReview.id)
          }
          onAddComment={(body, parentId, u, rtu, av) => handleAddComment(expandedReview.id, body, parentId, u, rtu, av)}
          onClose={() => { setExpandedReview(null); setExpandedCommentsId(null); }}
          onAlbumPress={() => {
            setExpandedReview(null);
            searchAndNavigateToAlbum(expandedReview.albumTitle, expandedReview.albumArtist, expandedReview.artworkUrl, expandedReview.albumYear);
          }}
          liked={likedReviews.has(expandedReview.id)}
          onLike={() => handleLikeReview(expandedReview.id)}
          onUsernamePress={(username) => { setExpandedReview(null); setExpandedCommentsId(null); navigateToProfile(username, router); }}
          onAuthorPress={(userId) => { setExpandedReview(null); setExpandedCommentsId(null); router.push({ pathname: '/user-profile', params: { userId } } as any); }}
          onReport={expandedReview.userId !== user?.id ? () => reportContent({
            contentType: 'review',
            contentId: expandedReview.id,
            reportedUser: expandedReview.userId,
            label: 'review',
          }) : undefined}
          isDark={isDark}
          colors={colors}
        />
      )}

      {/* 4 — Most Listend Artists This Week */}
      <Section title="Most Listend Artists This Week" loading={loading}>
        <FlatList
          horizontal
          data={artists.slice(0, 10)}
          keyExtractor={(item) => item.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.row}
          renderItem={({ item }) => (
            <ArtistCard item={item} isDark={isDark} onPress={() => handleArtistPress(item)} />
          )}
          ListFooterComponent={
            artists.length > 10 ? (
              <SeeMoreTile size={ARTIST_CARD} circle isDark={isDark} onPress={() => setShowAllArtists(true)} />
            ) : null
          }
        />
      </Section>

      {/* Most Listend Songs This Week */}
      <Section title="Most Listend Songs This Week" loading={loading} onSeeAll={songs.length > 5 ? () => setShowAllSongs(true) : undefined}>
        <SongChartList songs={songs} isDark={isDark} onPress={handleSongPress} />
      </Section>

    </ScrollView>

      {/* Albums — 3-col grid modal */}
      <Modal visible={showAllAlbums} animationType="slide" onRequestClose={() => setShowAllAlbums(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SafeAreaView style={{ flex: 1 }}>
            <SheetHeader title="Most Listend Albums This Week" onClose={() => setShowAllAlbums(false)} colors={colors} />
            <FlatList
              data={albums.slice(1)}
              keyExtractor={item => item.id}
              numColumns={3}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
              columnWrapperStyle={{ gap: 12 }}
              ListHeaderComponent={albums[0] ? (
                <ChartHero
                  title={albums[0].title}
                  subtitle={albums[0].artist}
                  artworkUrl={albums[0].artworkUrl}
                  isDark={isDark}
                  onPress={() => { setShowAllAlbums(false); handleAlbumPress(albums[0]); }}
                />
              ) : null}
              renderItem={({ item, index }) => (
                <AlbumGridCard
                  album={item}
                  width={(width - 32 - 24) / 3}
                  rank={index + 2}
                  isDark={isDark}
                  textColor={colors.text}
                  subColor={colors.subtext}
                  onPress={() => { setShowAllAlbums(false); handleAlbumPress(item); }}
                />
              )}
            />
          </SafeAreaView>
        </View>
      </Modal>

      {/* Songs — 3-col grid modal */}
      <Modal visible={showAllSongs} animationType="slide" onRequestClose={() => setShowAllSongs(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SafeAreaView style={{ flex: 1 }}>
            <SheetHeader title="Most Listend Songs This Week" onClose={() => setShowAllSongs(false)} colors={colors} />
            <FlatList
              data={songs.slice(1)}
              keyExtractor={item => item.id}
              numColumns={3}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
              columnWrapperStyle={{ gap: 12 }}
              ListHeaderComponent={songs[0] ? (
                <ChartHero
                  title={songs[0].title}
                  subtitle={songs[0].artist}
                  artworkUrl={songs[0].artworkUrl}
                  isDark={isDark}
                  onPress={() => { setShowAllSongs(false); handleSongPress(songs[0]); }}
                />
              ) : null}
              renderItem={({ item, index }) => (
                <AlbumGridCard
                  album={item}
                  width={(width - 32 - 24) / 3}
                  rank={index + 2}
                  isDark={isDark}
                  textColor={colors.text}
                  subColor={colors.subtext}
                  onPress={() => { setShowAllSongs(false); handleSongPress(item); }}
                />
              )}
            />
          </SafeAreaView>
        </View>
      </Modal>

      {/* Artists — 3-col grid modal */}
      <Modal visible={showAllArtists} animationType="slide" onRequestClose={() => setShowAllArtists(false)}>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <SafeAreaView style={{ flex: 1 }}>
            <SheetHeader title="Most Listend Artists This Week" onClose={() => setShowAllArtists(false)} colors={colors} />
            <FlatList
              data={artists.slice(1)}
              keyExtractor={item => item.id}
              numColumns={3}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 48 }}
              columnWrapperStyle={{ gap: 12 }}
              ListHeaderComponent={artists[0] ? (
                <ChartHero
                  circle
                  title={artists[0].name}
                  subtitle={artists[0].genre}
                  artworkUrl={artists[0].artworkUrl}
                  isDark={isDark}
                  onPress={() => { setShowAllArtists(false); handleArtistPress(artists[0]); }}
                />
              ) : null}
              renderItem={({ item, index }) => {
                const cardW = (width - 32 - 24) / 3;
                return (
                  <Pressable
                    style={({ pressed }) => ({ width: cardW, opacity: pressed ? 0.7 : 1, gap: 5, alignItems: 'center' })}
                    onPress={() => { setShowAllArtists(false); handleArtistPress(item); }}>
                    <View>
                      {item.artworkUrl
                        ? <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: cardW, height: cardW, borderRadius: cardW / 2 }} contentFit="cover" cachePolicy="disk" />
                        : <ArtFallback size={cardW} radius={cardW / 2} label={item.name} />}
                      <RankCorner rank={index + 2} round />
                    </View>
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center' }} numberOfLines={1}>{item.name}</Text>
                    {item.genre ? <Text style={{ color: colors.subtext, fontSize: 12, textAlign: 'center' }} numberOfLines={1}>{item.genre}</Text> : null}
                  </Pressable>
                );
              }}
            />
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  content: { paddingTop: 20, paddingBottom: 48, gap: 32 },

  section:      { gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  seeAll:        { marginRight: 16 },
  seeAllText:    { fontSize: 14, fontWeight: '700' },
  sectionLabel: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, paddingHorizontal: 16 },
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
  card:        { flex: 1, borderRadius: 18, padding: 14, gap: 12 },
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

const rm = StyleSheet.create({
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

const flr = StyleSheet.create({
  card:         { borderRadius: 18, overflow: 'hidden' },
  topRow:       { flexDirection: 'row', gap: 12, padding: 14, paddingBottom: 10 },
  art:          { width: 84, height: 84, borderRadius: 8, flexShrink: 0 },
  albumInfo:    { flex: 1, gap: 4, paddingTop: 2 },
  albumTitle:   { fontSize: 15, fontWeight: '700', lineHeight: 20 },
  albumArtist:  { fontSize: 13 },
  ratingRow:    { marginTop: 2 },
  reviewText:   { fontSize: 15, lineHeight: 21, fontWeight: '500', paddingHorizontal: 14, paddingBottom: 10 },
  footer:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 14, paddingTop: 2 },
  userRow:      { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar:       { width: 26, height: 26, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { color: '#fff', fontSize: 11, fontWeight: '700' },
  username:     { color: '#D4A017', fontSize: 13, fontWeight: '600' },
  listenedDate: { fontSize: 11, marginTop: 1 },
  footerActions:{ flexDirection: 'row', gap: 18 },
  actionBtn:    { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionCount:  { fontSize: 14 },
});

