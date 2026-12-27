import {
  StyleSheet, View, Text, Pressable, ScrollView,
  Modal, Platform, KeyboardAvoidingView,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ProRing } from '@/components/ProRing';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useReviewSheet } from '@/hooks/useReviewSheet';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { MentionText } from '@/components/MentionText';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReviewComment, CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { handleOrName } from '@/lib/userHandle';
import { supabase } from '@/lib/supabase';
import { fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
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

  const [liked,            setLiked]            = useState(false);
  const [likeCount,        setLikeCount]        = useState(0);
  const [commentsExpanded, setCommentsExpanded] = useState(false);
  const [localComments,    setLocalComments]    = useState<ReviewComment[]>([]);
  const pendingLikeToggle = useRef(false);

  const insets = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  const { page, colors, card: c, accent } = useReviewSheet(album.artworkUrl, theme, isDark);
  // Red can't be read on a red cover, so it's only used on a plain page.
  const danger = page ? colors.text : isDark ? '#E07A6E' : '#8B1A1A';
  const dateStr = album.dateLogged
    ? new Date(album.dateLogged).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : '';

  // Fetch the real like count/state and real comments — this modal previously
  // faked both with local-only state that never touched the database, so likes
  // shown here never matched the real count shown elsewhere (e.g. Home), and
  // comments added here silently vanished on close since they were never saved.
  useEffect(() => {
    supabase
      .from('likes')
      .select('user_id')
      .eq('target_type', 'review')
      .eq('target_id', targetId)
      .then(({ data }) => {
        const rows = (data ?? []) as any[];
        setLikeCount(rows.length);
        setLiked(!!user?.id && rows.some(r => r.user_id === user.id));
      });

    fetchReviewComments(targetId).then(setLocalComments);
  }, [targetId, user?.id]);

  async function handleLike() {
    if (!user?.id || pendingLikeToggle.current) return;
    pendingLikeToggle.current = true;

    const wasLiked = liked;
    setLiked(!wasLiked);
    setLikeCount(prev => wasLiked ? Math.max(0, prev - 1) : prev + 1);

    try {
      if (wasLiked) {
        const { error } = await supabase.from('likes').delete()
          .eq('user_id', user.id).eq('target_type', 'review').eq('target_id', targetId);
        if (error) { setLiked(true); setLikeCount(prev => prev + 1); }
      } else {
        const { error } = await supabase.from('likes').insert({
          user_id: user.id, target_type: 'review', target_id: targetId, target_owner_id: reviewUserId,
        });
        if (error) {
          setLiked(false); setLikeCount(prev => Math.max(0, prev - 1));
        } else if (reviewUserId !== user.id) {
          supabase.from('notifications').insert({
            user_id: reviewUserId, type: 'like_review', actor_id: user.id, target_id: targetId,
          }).then(({ error: notifErr }) => {
            if (notifErr) console.error('[AlbumReviewModal] notification error:', notifErr.message);
          });
        }
      }
    } finally {
      pendingLikeToggle.current = false;
    }
  }

  function handleAddComment(body: string, parentId?: string | null, commenterUsername?: string, replyToUsername?: string, avatarUrl?: string | null, commenterHandle?: string) {
    if (!user?.id) return;
    const tempId = `mlc_${Date.now()}`;
    const c: ReviewComment = {
      id:              tempId,
      reviewId:        targetId,
      userId:          user.id,
      username:        commenterUsername ?? username,
      handle:          commenterHandle ?? handle,
      avatarUrl:       avatarUrl ?? null,
      body,
      parentCommentId: parentId ?? undefined,
      replyToUsername: replyToUsername ?? null,
      createdAt:       'just now',
    };
    setLocalComments(prev => [...prev, c]);
    insertReviewComment(targetId, user.id, body, parentId ?? null).then(realId => {
      if (realId) {
        setLocalComments(prev => prev.map(item => item.id === tempId ? { ...item, id: realId } : item));
      }
    });
  }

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
                album={{ title: album.title, artist: album.artist, year: album.year || undefined, artworkUrl: album.artworkUrl }}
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
              <Pressable onPress={handleLike} hitSlop={8} style={s.likeBtn}>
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
