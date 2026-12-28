import { useEffect, useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import { LikedBy } from '@/components/LikedBy';
import { ProRing } from '@/components/ProRing';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useReviewSheet } from '@/hooks/useReviewSheet';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import type { CoverColors } from '@/lib/coverColor';
import Ionicons from '@expo/vector-icons/Ionicons';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { MentionText } from '@/components/MentionText';
import { avatarColor, CommentsSection } from '@/components/ReviewComments';
import { ratingLabel } from '@/lib/volume';
import { useAuth } from '@/context/AuthContext';
import { handleOrName } from '@/lib/userHandle';
import { reportContent } from '@/lib/reports';
import { songKey, type SongMeta } from '@/lib/songReviews';
import { songReviewTargetId } from '@/lib/reviewTargets';
import { useReviewSocial, type ReviewSocial } from '@/hooks/useReviewSocial';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { useAppColors } from '@/hooks/useAppColors';

export type SongReviewAuthor = {
  userId:       string;
  username?:    string | null;
  displayName?: string | null;
  avatarUrl?:   string | null;
};

export type SongReviewEntry = SongReviewAuthor & {
  rating:      number;
  review?:     string;
  isFavorite:  boolean;
  listenedAt:  string;
};

/**
 * One person's review of one song — the song equivalent of AlbumReviewModal.
 * Lives in a Modal, so navigation goes through callbacks.
 */
export function SongReviewDetailModal({
  song, entry, onClose, onUserPress, onUsernamePress, onSongPress, onEdit, isDark, colors: colorsProp, card,
  engagement: sharedEngagement, openComments = false, highlightCommentId,
}: {
  song:         SongMeta;
  entry:        SongReviewEntry | null;
  onClose:      () => void;
  onUserPress?: (userId: string) => void;
  /** An @mention in the review, or a commenter, was tapped. */
  onUsernamePress?: (username: string) => void;
  /** Tapping the song row — e.g. to open its Song page (average + everyone's reviews). */
  onSongPress?: () => void;
  /** Shown on your own review. */
  onEdit?:      () => void;
  isDark:       boolean;
  colors?:      any;
  /** Colours of the review's card, on a page painted in the cover's colour. */
  card?:        CoverColors;
  /** The Song page's likes/comments, so counts stay in step with its cards. Loaded here when absent. */
  engagement?:  ReviewSocial;
  /** Open with the comments expanded (a comment notification). */
  openComments?: boolean;
  highlightCommentId?: string;
}) {
  const app = useAppColors();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const { user } = useAuth();
  const targetId = entry ? songReviewTargetId(entry.userId, songKey(song.title, song.artist)) : '';
  const ownEngagement = useReviewSocial(sharedEngagement || !targetId ? [] : [targetId]);
  const engagement = sharedEngagement ?? ownEngagement;
  const [commentsOpen, setCommentsOpen] = useState(openComments);
  useEffect(() => { setCommentsOpen(openComments); }, [targetId, openComments]);
  useEffect(() => { if (targetId && commentsOpen) engagement.loadComments(targetId); }, [targetId, commentsOpen]);
  // From the Song page (`card`) it's already in the cover's colours.
  const theme = colorsProp ?? app;
  const sheet = useReviewSheet(song.artworkUrl, theme, isDark);
  const page = card ? null : sheet.page;
  const colors = card ? theme : sheet.colors;
  const c = card ?? sheet.card;
  if (!entry) return null;

  const isOwn    = entry.userId === user?.id;
  // All from the theme so pro themes recolour the card, not just its background.
  const accent   = colors.tint;
  const muted    = colors.subtext;
  // Same as the album review card: always the @handle (display name for
  // accounts that never picked one), yours included. '…' while the profile loads.
  const handle   = entry.username || entry.displayName
    ? handleOrName(entry.username, entry.displayName, entry.userId)
    : '…';
  const likes    = engagement.likeState(targetId);
  const comments = engagement.comments(targetId);
  const commentCount = engagement.commentCount(targetId);
  const likeColor = likes.liked ? accent : muted;
  // Opened from inside an album's review there's only onUsernamePress, which
  // closes that one too.
  const openLiker = onUserPress ?? (onUsernamePress && ((_id: string, name: string | null) => { if (name) onUsernamePress(name); else onClose(); }));
  const date     = new Date(entry.listenedAt);
  const dateStr  = isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <CoverStatusBar cover={page} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}>
      {/* Insets on an inner view: on iOS the KeyboardAvoidingView owns its paddingBottom. */}
      <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={12}>
            <FontAwesome name="chevron-down" size={16} color={muted} />
          </Pressable>
          <Text style={[s.headerTitle, { color: colors.text }]}>Review</Text>
          {isOwn && onEdit ? (
            <Pressable onPress={onEdit} hitSlop={12}>
              <Text style={[s.editText, { color: accent }]}>Edit</Text>
            </Pressable>
          ) : !isOwn ? (
            <Pressable
              hitSlop={12}
              onPress={() => reportContent({
                contentType:  'review',
                contentId:    `song_${entry.userId}_${song.id}`,
                reportedUser: entry.userId,
                label:        'review',
              })}>
              <FontAwesome name="flag-o" size={15} color={muted} />
            </Pressable>
          ) : (
            <View style={{ width: 24 }} />
          )}
        </View>

        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[s.block, { backgroundColor: c.bg }]}>
          {/* Song */}
          <Pressable
            style={({ pressed }) => [s.songRow, { opacity: pressed && onSongPress ? 0.7 : 1 }]}
            disabled={!onSongPress}
            onPress={onSongPress}>
            {song.artworkUrl ? (
              <ExpoImage source={{ uri: song.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
            ) : (
              <View style={[s.art, { backgroundColor: c.chip, alignItems: 'center', justifyContent: 'center' }]}>
                <FontAwesome name="music" size={20} color={c.subtext} />
              </View>
            )}
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[s.songTitle, { color: c.text }]} numberOfLines={2}>{song.title}</Text>
              <Text style={[s.songSub, { color: c.subtext }]} numberOfLines={1}>{song.artist}</Text>
              {!!song.albumTitle && <Text style={[s.songSub, { color: c.subtext }]} numberOfLines={1}>{song.albumTitle}</Text>}
            </View>
            {onSongPress && <FontAwesome name="chevron-right" size={13} color={c.subtext} />}
          </Pressable>

          {/* Author */}
          <Pressable
            style={s.authorRow}
            disabled={!onUserPress || isOwn}
            onPress={() => onUserPress?.(entry.userId)}>
            <ProRing who={entry.userId} size={36} on={c.bg}>
              {entry.avatarUrl ? (
                <ExpoImage source={{ uri: entry.avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.avatar, { backgroundColor: avatarColor(entry.username || entry.userId), alignItems: 'center', justifyContent: 'center' }]}>
                  <Text style={s.avatarLetter}>{handle === '…' ? '?' : handle.replace(/^@/, '').charAt(0).toUpperCase() || '?'}</Text>
                </View>
              )}
            </ProRing>
            <View style={{ gap: 1 }}>
              <Text style={[s.handle, { color: c.text }]}>{handle}</Text>
              {dateStr ? <Text style={[s.date, { color: c.subtext }]}>Listend {dateStr}</Text> : null}
            </View>
          </Pressable>

          {/* Rating */}
          {entry.rating > 0 && (
            <View style={s.ratingRow}>
              <SpeakerIcon rating={entry.rating} offColor={c.off} size={14} color={c.text} />
              <VolumeBars rating={entry.rating} activeColor={c.text} inactiveColor={c.off} heights={[4, 5, 7, 8, 10, 11, 13, 14, 16, 18]} barWidth={3} gap={1.5} />
              <Text style={[s.ratingNum, { color: c.text }]}>{entry.rating}</Text>
              <Text style={[s.ratingLabel, { color: c.subtext }]}>{ratingLabel(entry.rating)}</Text>
            </View>
          )}
          {entry.isFavorite && (
            <View style={s.favRow}>
              <Ionicons name="trophy" size={13} color={c.text} />
              <Text style={[s.favText, { color: c.subtext }]}>
                Favourite track{song.albumTitle ? ` on ${song.albumTitle}` : ''}
              </Text>
            </View>
          )}

          {/* Review */}
          {entry.review ? (
            <Text style={[s.review, { color: c.text }]}><MentionText text={entry.review} onPress={(username) => onUsernamePress?.(username)} color={c.text} /></Text>
          ) : (
            <Text style={[s.review, { color: c.subtext }]}>No written review.</Text>
          )}
          </View>

          {/* Like + comments — same row as the album review modal */}
          <View style={s.likeCommentRow}>
            {isOwn ? (
              <View style={s.likeBtn}>
                <FontAwesome name={likes.count > 0 ? 'heart' : 'heart-o'} size={15} color={muted} />
                <Text style={[s.likeCount, { color: muted }]}>{likes.count}</Text>
              </View>
            ) : (
              <Pressable
                onPress={() => engagement.toggleLike(targetId)}
                hitSlop={8}
                accessibilityLabel={likes.liked ? 'Unlike review' : 'Like review'}
                style={s.likeBtn}>
                <FontAwesome name={likes.liked ? 'heart' : 'heart-o'} size={15} color={likeColor} />
                <Text style={[s.likeCount, { color: likeColor }]}>{likes.count}</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => setCommentsOpen(o => !o)}
              hitSlop={8}
              style={[s.commentsToggle, { backgroundColor: colors.surface }]}>
              <FontAwesome name="comment-o" size={13} color={commentsOpen ? accent : muted} />
              <Text style={[s.commentsToggleText, { color: commentsOpen ? accent : muted }]}>
                {commentCount === 0 ? 'No comments yet' : `${commentCount} comment${commentCount !== 1 ? 's' : ''}`}
              </Text>
              <FontAwesome name={commentsOpen ? 'chevron-up' : 'chevron-down'} size={10} color={muted} style={{ marginLeft: 'auto' }} />
            </Pressable>
          </View>
          <LikedBy targetId={targetId} likes={likes} colors={colors} onLeave={onClose} onProfile={openLiker} style={{ marginTop: 8 }} />
          {commentsOpen && (
            <CommentsSection
              comments={comments}
              isDark={isDark}
              colors={colors}
              accent={card || page ? accent : undefined}
              onAddComment={(body, parentId, u, rtu, av, h) => engagement.addComment(targetId, body, parentId, u, rtu, av, h)}
              onUsernamePress={onUsernamePress}
              highlightCommentId={highlightCommentId}
            />
          )}
        </ScrollView>
      </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14 },
  headerTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  editText: { fontSize: 15, fontWeight: '600' },
  body: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 48 },
  block: { borderRadius: 20, padding: 16 },
  songRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  art: { width: 84, height: 84, borderRadius: 10 },
  songTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  songSub: { fontSize: 13 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  avatar: { width: 36, height: 36, borderRadius: 18 },
  avatarLetter: { color: '#fff', fontSize: 15, fontWeight: '700' },
  handle: { fontSize: 15, fontWeight: '700' },
  date: { fontSize: 12 },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  ratingNum: { fontSize: 15, fontWeight: '800' },
  ratingLabel: { fontSize: 13, marginLeft: 4 },
  favRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  favText: { fontSize: 13 },
  review: { fontSize: 16, lineHeight: 23, fontWeight: '500', marginTop: 6 },
  likeCommentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 14 },
  likeBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingRight: 4 },
  likeCount: { fontSize: 14, fontWeight: '600' },
  commentsToggle: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, height: 42, paddingHorizontal: 14, borderRadius: 21 },
  commentsToggleText: { fontSize: 14, fontWeight: '700' },
});
