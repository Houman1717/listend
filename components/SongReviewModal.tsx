import { Modal, View, Text, Pressable, StyleSheet, Alert, Keyboard } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { textOn } from '@/lib/coverColor';
import Ionicons from '@expo/vector-icons/Ionicons';
import { RatingPage, RatingPageButton } from '@/components/RatingPage';
import { useSongReviews } from '@/context/SongReviewsContext';
import type { SongMeta } from '@/lib/songReviews';
import { useAppColors } from '@/hooks/useAppColors';


/**
 * Your own rating / review of a song, plus marking it as the album's
 * favourite. Opening it never logs anything — only Save does. Other people's
 * reviews live on the Song page, not here.
 *
 * `reListen`: a new listen of a song you've already logged — the form starts
 * blank and saving adds a re-listen, leaving earlier listens as they were.
 */
export function SongReviewModal({
  song,
  onClose,
  isDark,
  colors: colorsProp,
  offColor,
  reListen: reListenProp = false,
}: {
  song:    SongMeta | null;
  onClose: () => void;
  isDark:  boolean;
  colors?: any;
  /** Unlit bars, on a page painted in the cover's colour. */
  offColor?: string;
  reListen?: boolean;
}) {
  const app = useAppColors();
  const colors = colorsProp ?? app;
  const { getSongReview, saveSongReview, addSongReListen, removeSongReview, setFavoriteSong } = useSongReviews();
  const insets = useSafeAreaInsets();

  const existing = song ? getSongReview(song) : undefined;
  const reListen = reListenProp && !!existing;

  const [rating,     setRating]     = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [saving,     setSaving]     = useState(false);

  // Reset the form whenever a different song opens.
  useEffect(() => {
    if (!song) return;
    const r = getSongReview(song);
    setRating(reListenProp ? 0 : r?.rating ?? 0);
    setReviewText(reListenProp ? '' : r?.review ?? '');
    setSaving(false);
  }, [song?.id, reListenProp]);

  if (!song) return null;

  const accent    = colors.tint;
  const muted     = colors.subtext;
  // A re-listen can be saved blank — "listened again, no new rating".
  const dirty     = reListen || !existing || rating !== existing.rating || reviewText.trim() !== (existing.review ?? '');
  const canFavorite = !!song.albumId;
  const isFavorite  = !!existing?.isFavorite;

  async function handleSave() {
    if (!song || saving) return;
    Keyboard.dismiss();
    setSaving(true);
    const ok = reListen
      ? await addSongReListen({ song, rating, review: reviewText })
      : await saveSongReview({ song, rating, review: reviewText });
    setSaving(false);
    if (ok) onClose();
    else Alert.alert("Couldn't save", 'Check your connection and try again.');
  }

  function handleRemove() {
    if (!song) return;
    const listens = (existing?.reListenCount ?? 0) + 1;
    Alert.alert('Remove song?', listens > 1
      ? `This removes all ${listens} listens of this song, with their ratings and reviews.`
      : 'This removes your rating and review for this song.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const ok = await removeSongReview(song);
          if (ok) onClose();
          else Alert.alert("Couldn't remove", 'Check your connection and try again.');
        },
      },
    ]);
  }

  async function handleFavorite() {
    if (!song) return;
    const ok = await setFavoriteSong(song, !isFavorite);
    if (!ok) Alert.alert("Couldn't update favourite", 'Check your connection and try again.');
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <RatingPage
          artworkUrl={song.artworkUrl}
          title={song.title}
          details={[song.artist, song.albumTitle]}
          colors={colors}
          accent={accent}
          onAccent={textOn(accent)}
          offColor={offColor}
          isDark={isDark}
          topInset={insets.top + 6}
          onClose={onClose}
          topRight={canFavorite ? (
            <RatingPageButton onPress={handleFavorite} label={isFavorite ? 'Unmark favourite track' : 'Mark as favourite track'} colors={colors}>
              <Ionicons name={isFavorite ? 'trophy' : 'trophy-outline'} size={18} color={isFavorite ? accent : colors.text} />
            </RatingPageButton>
          ) : null}
          note={reListen && existing!.rating > 0 ? (
            <View style={s.lastTime}>
              <FontAwesome name="repeat" size={12} color={muted} />
              <Text style={[s.lastTimeText, { color: muted }]}>Last time: {existing!.rating}</Text>
            </View>
          ) : null}
          rating={rating}
          onRating={setRating}
          review={reviewText}
          onReview={setReviewText}
          placeholder={reListen ? 'How did it land this time? (optional)' : 'What did you think of this song? (optional)'}
          maxLength={5000}
          action={reListen ? 'Log re-listen' : existing ? 'Save' : rating > 0 || reviewText.trim() ? 'Log song' : 'Log as listened'}
          onAction={handleSave}
          saving={saving}
          disabled={!dirty}>
          {existing && !reListen && (
            <Pressable onPress={handleRemove} hitSlop={8} style={({ pressed }) => [s.removeBtn, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[s.removeText, { color: muted }]}>Remove from My Songs</Text>
            </Pressable>
          )}
        </RatingPage>
      </GestureHandlerRootView>
    </Modal>
  );
}

const s = StyleSheet.create({
  lastTime: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 12 },
  lastTimeText: { fontSize: 14, fontWeight: '600' },
  removeBtn: { alignSelf: 'center', marginTop: 18, paddingVertical: 4 },
  removeText: { fontSize: 14 },
});
