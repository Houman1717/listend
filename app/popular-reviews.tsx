import { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { Stack, useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import { useCoverCard } from '@/hooks/useCoverColors';
import type { CoverColors } from '@/lib/coverColor';
import VolumeBars from '@/components/VolumeBars';
import { PopularReview, fetchPopularReviews } from '@/lib/homeData';
import { getHomePopularReviews, keepPopularReviews } from './(tabs)/index';
import { CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { useReviewSocial, type ReviewSocial } from '@/hooks/useReviewSocial';
import { loadReviews } from '@/lib/reviewSocial';
import { useAuth } from '@/context/AuthContext';
import { CatalogAlbum } from '@/context/CatalogService';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { ProBadge } from '@/components/ProBadge';
import { LikedBy } from '@/components/LikedBy';
import { ProRing } from '@/components/ProRing';
import { MentionText } from '@/components/MentionText';
import { useAppColors } from '@/hooks/useAppColors';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

// ─── Volume badge ─────────────────────────────────────────────────────────────

const BAR_HEIGHTS = [4, 5, 6, 7, 8, 10, 11, 13, 14, 16];

function VolumeBadge({ rating, cover: c }: { rating: number; cover: CoverColors }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SpeakerIcon rating={rating} offColor={c.off} size={10} color={rating > 0 ? c.text : c.off} />
      <VolumeBars rating={rating} activeColor={c.text} inactiveColor={c.off} heights={BAR_HEIGHTS} barWidth={3} />
      {rating > 0 && <Text style={{ color: c.text, fontSize: 13, fontWeight: '800' }}>{rating}</Text>}
    </View>
  );
}

// ─── Full review row ──────────────────────────────────────────────────────────

function ReviewRow({
  item,
  social,
  onAlbumPress,
  onUsernamePress,
  onMentionPress,
  isDark,
}: {
  item: PopularReview;
  social: ReviewSocial;
  onAlbumPress: () => void;
  onUsernamePress?: () => void;
  onMentionPress: (username: string) => void;
  isDark: boolean;
}) {
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  // The list's own like count leaves yours out.
  const { liked, count: displayCount } = social.likeState(item.id, item.likeCount);
  const displayCommentCount = social.commentCount(item.id, item.commentCount);
  const c = useCoverCard(item.artworkUrl, isDark);

  return (
    <View
      style={[s.row, { backgroundColor: c.bg }]}>
      {/* Top: art + album meta — tappable to open album profile */}
      <Pressable
        onPress={onAlbumPress}
        style={({ pressed }) => [s.topRow, { opacity: pressed ? 0.7 : 1 }]}>
        <ExpoImage source={{ uri: item.artworkUrl }} style={s.art}
          contentFit="cover" cachePolicy="disk"
        />
        <View style={s.albumInfo}>
          <Text style={[s.albumTitle, { color: c.text }]}>
            {item.albumTitle}
          </Text>
          <Text style={[s.albumArtist, { color: c.subtext }]}>
            {item.albumArtist} · {item.albumYear}
          </Text>
          <View style={s.ratingRow}>
            <VolumeBadge rating={item.rating} cover={c} />
          </View>
        </View>
      </Pressable>

      {/* Full review text */}
      <Text style={[s.reviewText, { color: c.text }]}>
        <MentionText text={item.review} onPress={onMentionPress} color={c.text} />
      </Text>

      {/* Footer: avatar + username | comments + like */}
      <View style={s.footer}>
        <Pressable style={s.userRow} onPress={onUsernamePress} hitSlop={6}>
          <ProRing who={item.userId ?? item.username} size={26} on={c.bg}>
            <View style={[s.avatar, { backgroundColor: avatarColor(item.username), overflow: 'hidden' }]}>
              {item.avatarUrl
                ? <ExpoImage source={{ uri: item.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                : <Text style={s.avatarLetter}>{prHandle(item).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
              }
            </View>
          </ProRing>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Text style={[s.username, { color: c.text }]}>{prHandle(item)}</Text>
            {item.isPro && <ProBadge size="xs" color={c.text} />}
          </View>
        </Pressable>
        <View style={s.footerActions}>
          <Pressable
            onPress={() => { social.loadComments(item.id); setCommentsExpanded(prev => !prev); }}
            hitSlop={8}
            style={s.actionBtn}>
            <FontAwesome
              name={commentsExpanded ? 'comment' : 'comment-o'}
              size={16}
              color={c.text}
            />
            <Text style={[s.actionCount, { color: c.text }]}>
              {displayCommentCount}
            </Text>
          </Pressable>
          <Pressable onPress={() => social.toggleLike(item.id, item.likeCount)} hitSlop={10} style={s.actionBtn}>
            <FontAwesome
              name={liked ? 'heart' : 'heart-o'}
              size={16}
              color={c.text}
            />
            <Text style={[s.actionCount, { color: c.text }]}>
              {displayCount}
            </Text>
          </Pressable>
        </View>
      </View>

      <LikedBy targetId={item.id} likes={social.likeState(item.id, item.likeCount)} colors={{ text: c.text, subtext: c.subtext, background: c.bg, surface: c.bg }} style={{ marginTop: -4 }} />

      {/* Comments section */}
      {commentsExpanded && (
        <CommentsSection
          comments={social.comments(item.id)}
          isDark={isDark}
          colors={{ text: c.text, subtext: c.subtext, background: c.bg, surface: c.chip }}
          accent={c.text}
          onAddComment={(...args) => social.addComment(item.id, ...args)}
          onUsernamePress={onUsernamePress}
          large
        />
      )}
    </View>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

// Belt-and-braces: `handle` is filled in by homeData, but these cards are also
// built from the /api/home/this-week payload, which has no such field. Never
// render an empty byline because a field went missing upstream.
function prHandle(r: PopularReview): string {
  return r.handle || `@${r.username}`;
}

export default function PopularReviewsScreen() {
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const isDark = colorScheme === 'dark';
  const router = useRouter();
  const { user } = useAuth();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();

  const [reviews,      setReviews]      = useState<PopularReview[]>(() => getHomePopularReviews(user?.id) ?? []);
  const social = useReviewSocial(reviews.map(r => r.id));

  // Open on the list Home's preview row is showing, so its ten line up with
  // the top of this one; only fetch when Home hasn't loaded it.
  useEffect(() => {
    if (getHomePopularReviews(user?.id)?.length) return;
    fetchPopularReviews(user?.id).then(setReviews);
  }, [user?.id]);

  const pull = usePullRefresh(async () => {
    const list = await fetchPopularReviews(user?.id);
    if (!list?.length) return;
    keepPopularReviews(user?.id, list);
    setReviews(list);
    loadReviews(list.map(r => r.id), true);
  });

  async function navigateToAlbum(title: string, artist: string, artworkUrl: string, year: string) {
    try {
      const q = encodeURIComponent(`${title} ${artist}`);
      const res = await fetch(`${API_URL}/search?q=${q}&type=album`);
      if (res.ok) {
        const data: CatalogAlbum[] = await res.json();
        const match = data[0];
        if (match) {
          router.push({ pathname: '/album-detail', params: { id: match.id, title: match.title, artist: match.artist, year: String(match.year), artworkUrl: match.artworkUrl } });
          return;
        }
      }
    } catch {}
    router.push({ pathname: '/album-detail', params: { id: '', title, artist, artworkUrl, year } });
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <FlatList
        data={reviews}
        extraData={social}
        keyExtractor={item => item.id}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[s.list, { paddingBottom: 40 }]}
        refreshControl={pullControl(pull, colors.tint)}
        ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{ top: 16 }} />}
        ListHeaderComponentStyle={{ marginBottom: -14 }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <ReviewRow
            item={item}
            social={social}
            onAlbumPress={() => navigateToAlbum(item.albumTitle, item.albumArtist, item.artworkUrl, item.albumYear)}
            onUsernamePress={() => navigateToProfile(item.username, router)}
            onMentionPress={(username) => navigateToProfile(username, router)}
            isDark={isDark}
          />
        )}
      />
    </KeyboardAvoidingView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  list: { padding: 16, gap: 14 },

  row: {
    borderRadius: 20,
    padding: 16,
    gap: 12,
  },

  topRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  art: {
    width: 84,
    height: 84,
    borderRadius: 10,
  },
  albumInfo: {
    flex: 1,
    gap: 4,
    paddingTop: 2,
  },
  albumTitle:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, lineHeight: 22 },
  albumArtist: { fontSize: 13 },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },

  reviewText: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },

  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  avatar: {
    width: 26,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarLetter: { color: '#fff', fontSize: 11, fontWeight: '700' },
  username:     { fontSize: 14, fontWeight: '700' },
  footerActions: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  actionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionCount: { fontSize: 14, fontWeight: '700' },
});
