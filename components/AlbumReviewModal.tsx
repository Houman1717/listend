import {
  StyleSheet, View, Text, Pressable, ScrollView,
  Modal, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { LikedBy } from '@/components/LikedBy';
import { ProRing } from '@/components/ProRing';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useReviewSheet } from '@/hooks/useReviewSheet';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { MentionText } from '@/components/MentionText';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { handleOrName } from '@/lib/userHandle';
import { useReviewSocial } from '@/hooks/useReviewSocial';
import { loadThread } from '@/lib/reviewSocial';
import { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { ReviewTrackRatings } from '@/components/ReviewTrackRatings';
import { ReviewShareButton } from '@/components/share/ReviewShareButton';
import { useAppColors } from '@/hooks/useAppColors';

function VolumeBadge({ rating, isDark, tint: tintProp, offColor }: { rating: number; isDark?: boolean; tint?: string; offColor?: string }) {
  const app = useAppColors();
  const tint = tintProp ?? app.tint;
  const inactive = offColor ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <SpeakerIcon rating={rating} offColor={inactive} size={9} color={tint} />
      <VolumeBars rating={rating} activeColor={tint} inactiveColor={inactive} />
      <Text style={{ color: tint, fontSize: 10, fontWeight: '700' }}>{rating}</Text>
    </View>
  );
}

export function AlbumReviewModal({
  album,
  reviewUserId,
  username,
  displayName,
  authorId,
  avatarUrl,
  onClose,
  onAlbumPress,
  onUsernamePress,
  isDark: isDarkProp,
  colors: theme,
  isOwner = false,
  onUndoReListen,
  onDelete,
  onEdit,
  onReport,
}: {
  album: LoggedAlbum;
  reviewUserId: string;
  username: string;
  /** Used with `authorId` to fall back to a display name when the account never picked a username. */
  displayName?: string | null;
  authorId?: string | null;
  avatarUrl?: string | null;
  onClose: () => void;
  onAlbumPress: () => void;
  onUsernamePress?: (username: string) => void;
  isDark: boolean;
  colors: any;
  isOwner?: boolean;
  onUndoReListen?: () => void;
  onDelete?: () => void;
  /** Owner only: edit the rating/review (opens the album page in edit mode). */
  onEdit?: () => void;
  onReport?: () => void;
}) {
  // The theme knows whether it's dark. Some callers pass the phone's light/dark
  // setting instead, which put near-black text on a dark pro theme.
  const isDark: boolean = theme?.isDark ?? isDarkProp;
  const { user } = useAuth();
  const router = useRouter();
  // Close first: router pushes don't land from inside a Modal.
  const openMention = (name: string) => { onClose(); navigateToProfile(name, router); };
  const targetId = `${reviewUserId}_${album.id}`;
  // Accounts that signed in with Apple/Google never picked a username, so show
  // their display name rather than the auto-generated placeholder handle.
  const handle   = username || displayName
    ? handleOrName(username, displayName, authorId ?? reviewUserId, displayName || '…')
    : '…';

  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const social = useReviewSocial([targetId]);
  const { liked, count: likeCount } = social.likeState(targetId);
  const comments = social.comments(targetId);
  const commentCount = social.commentCount(targetId);
  useEffect(() => { loadThread(targetId); }, [targetId]);

  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const { page, colors, card: c, accent } = useReviewSheet(album.artworkUrl, theme, isDark);
  // Red can't be read on a red cover, so it's only used on a plain page.
  const danger = page ? colors.text : isDark ? '#E07A6E' : '#8B1A1A';
  const dateStr = album.dateLogged
    ? new Date(album.dateLogged).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <CoverStatusBar cover={page} />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: colors.background, paddingBottom: keyboardHeight }}>
        <View style={{ flex: 1, paddingTop: insets.top, paddingBottom: insets.bottom }}>

          {/* Header */}
          <View style={s.header}>
            <Pressable onPress={onClose} hitSlop={12} style={s.headerSide}>
              <FontAwesome name="chevron-down" size={16} color={colors.subtext} />
            </Pressable>
            <Text style={[s.headerTitle, { color: colors.text }]}>Review</Text>
            {/* Share (anyone's public review, credited to its author) + Report (others' only) */}
            <View style={s.headerActions}>
              <ReviewShareButton
                reviewerId={reviewUserId}
                album={{ id: album.id, title: album.title, artist: album.artist, year: album.year || undefined, artworkUrl: album.artworkUrl }}
                rating={album.lastRating ?? album.rating}
                review={album.lastReview ?? album.review}
                color={colors.tint} />
              {!isOwner && onReport && reviewUserId !== user?.id ? (
                <Pressable onPress={onReport} hitSlop={12}>
                  <FontAwesome name="flag-o" size={15} color={colors.subtext} />
                </Pressable>
              ) : null}
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[s.body, { paddingBottom: 40 }]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>

            <View style={[s.block, { backgroundColor: c.bg }]}>
            {/* Album row */}
            <Pressable
              onPress={onAlbumPress}
              style={({ pressed }) => [s.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
              {album.artworkUrl ? (
                <ExpoImage source={{ uri: album.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.art, { backgroundColor: album.coverColor, justifyContent: 'center', alignItems: 'center' }]}>
                  <FontAwesome name="music" size={20} color="rgba(255,255,255,0.4)" />
                </View>
              )}
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={[s.albumTitle, { color: c.text }]}>{album.title}</Text>
                <Text style={[s.albumArtist, { color: c.subtext }]}>
                  {album.artist}{album.year > 0 ? ` · ${album.year}` : ''}
                </Text>
                {(album.lastRating ?? album.rating) > 0 && (
                  <View style={s.ratingRow}>
                    <VolumeBadge rating={album.lastRating ?? album.rating} isDark={c.isDark} tint={c.text} offColor={c.off} />
                  </View>
                )}
                {album.isRelistened && (
                  <FontAwesome name="repeat" size={9} color={c.text} style={{ marginTop: 2 }} />
                )}
              </View>
            </Pressable>

            {/* Author + date */}
            <Pressable
              style={s.authorRow}
              onPress={() => onUsernamePress?.(username)}
              disabled={!onUsernamePress}>
              <ProRing who={reviewUserId} size={32} on={c.bg}>
                {avatarUrl ? (
                  <ExpoImage source={{ uri: avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
                ) : (
                  <View style={[s.avatar, { backgroundColor: avatarColor(username || '?') }]}>
                    <Text style={s.avatarLetter}>{handle.replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
                  </View>
                )}
              </ProRing>
              <View style={{ gap: 1 }}>
                <Text style={[s.username, { color: c.text }]}>{handle}</Text>
                {dateStr ? (
                  <Text style={[s.listenedDate, { color: c.subtext }]}>
                    Listend {dateStr}
                  </Text>
                ) : null}
              </View>
            </Pressable>

            {/* Review text */}
            {(album.lastReview ?? album.review) ? (
              <Text style={[s.reviewText, { color: c.text }]}>
                <MentionText text={(album.lastReview ?? album.review)!} onPress={openMention} color={c.text} />
              </Text>
            ) : (
              <Text style={[s.reviewText, { color: c.subtext }]}>
                No written review.
              </Text>
            )}
            </View>

            <ReviewTrackRatings
              userId={reviewUserId}
              album={{ id: album.id, title: album.title, artist: album.artist }}
              card={c}
              style={{ marginBottom: 6 }}
              isDark={isDark}
              colors={colors}
              onUsernamePress={openMention}
            />

            {/* Like + comment row */}
            <View style={s.likeCommentRow}>
              <Pressable onPress={() => social.toggleLike(targetId)} hitSlop={8} style={s.likeBtn}>
                <FontAwesome
                  name={liked ? 'heart' : 'heart-o'}
                  size={15}
                  color={liked ? colors.tint : colors.subtext}
                />
                <Text style={[s.likeCount, { color: liked ? colors.tint : colors.subtext }]}>
                  {likeCount}
                </Text>
              </Pressable>

              <Pressable
                onPress={() => setCommentsExpanded(prev => !prev)}
                hitSlop={8}
                style={[s.commentsToggle, { backgroundColor: colors.surface, flex: 1, marginBottom: 0 }]}>
                <FontAwesome
                  name="comment-o"
                  size={13}
                  color={colors.text}
                />
                <Text style={[s.commentsToggleText, { color: colors.text }]}>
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

            <LikedBy targetId={targetId} likes={social.likeState(targetId)} colors={colors} onLeave={onClose} style={{ marginTop: 8 }} />

            {commentsExpanded && (
              <CommentsSection
                comments={comments}
                isDark={isDark}
                colors={colors}
                accent={accent}
                onAddComment={(...args) => social.addComment(targetId, ...args)}
                onUsernamePress={onUsernamePress}
              />
            )}

            {isOwner && onEdit && (
              <Pressable
                onPress={onEdit}
                style={({ pressed }) => [s.editBtn, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
                <FontAwesome name="pencil" size={13} color={colors.tint} />
                <Text style={[s.editBtnText, { color: colors.tint }]}>Edit Review</Text>
              </Pressable>
            )}
            {isOwner && album.isRelistened && onUndoReListen && (
              <Pressable
                onPress={onUndoReListen}
                style={({ pressed }) => [s.undoRelistenBtn, onEdit && { marginTop: 10 }, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
                <FontAwesome name="undo" size={13} color={danger} />
                <Text style={[s.undoRelistenBtnText, { color: danger }]}>Undo Last Re-listen</Text>
              </Pressable>
            )}
            {isOwner && onDelete && !album.isRelistened && (
              <Pressable
                onPress={onDelete}
                style={({ pressed }) => [s.deleteBtn, onEdit && { marginTop: 10 }, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
                <FontAwesome name="trash" size={13} color={danger} />
                <Text style={[s.deleteBtnText, { color: danger }]}>Remove from Listend</Text>
              </Pressable>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingVertical: 14,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  // Equal-width sides keep the title centred with one or two icons on the right.
  headerSide:    { width: 64 },
  headerActions: { width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 18 },
  body: { paddingHorizontal: 16, paddingTop: 4 },
  block: { borderRadius: 20, padding: 16, gap: 14, marginBottom: 14 },
  albumRow:    { flexDirection: 'row', gap: 14, alignItems: 'center' },
  art:         { width: 92, height: 92, borderRadius: 10 },
  albumTitle:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, lineHeight: 22 },
  albumArtist: { fontSize: 13 },
  ratingRow:   { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  authorRow:   { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar:      { width: 32, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  avatarLetter:{ color: '#fff', fontWeight: '700', fontSize: 14 },
  username:    { fontWeight: '700', fontSize: 14 },
  listenedDate:{ fontSize: 12 },
  reviewText:  { fontSize: 16, lineHeight: 23, fontWeight: '500' },
  likeCommentRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 10, marginBottom: 16,
  },
  likeBtn:   { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 4 },
  likeCount: { fontSize: 14, fontWeight: '600' },
  commentsToggle: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    height: 42, paddingHorizontal: 14, borderRadius: 21, marginBottom: 12,
  },
  commentsToggleText: { fontSize: 14, fontWeight: '700' },
  editBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 24, height: 48, borderRadius: 24,
  },
  editBtnText: { fontWeight: '700', fontSize: 15 },
  deleteBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 24, height: 48, borderRadius: 24,
  },
  deleteBtnText: { fontWeight: '700', fontSize: 15 },
  undoRelistenBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    marginTop: 24, height: 48, borderRadius: 24,
  },
  undoRelistenBtnText: { fontWeight: '700', fontSize: 15 },
});
