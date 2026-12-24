import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  Alert,
  Keyboard,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { MentionInput } from '@/components/MentionInput';
import { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import { useAlbums } from '@/context/AlbumsContext';
import { useFlip } from '@/context/FlipContext';
import { capture } from '@/lib/analytics';
import { useCoverPage } from '@/hooks/useCoverPage';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { TrackRatingsEditor, useTrackRatingsDraft } from '@/components/TrackRatingsEditor';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';


// Heights in px for bars 1–10 (staircase, bottom-aligned)
const BAR_HEIGHTS = [6, 9, 12, 15, 18, 22, 26, 30, 34, 38];

// ─── Inner bar track — gesture handling only ─────────────────────────────────

function RatingBar({
  rating,
  onRatingChange,
  containerWidth,
  activeColor,
  inactiveColor,
}: {
  rating: number;
  onRatingChange: (r: number) => void;
  containerWidth: number;
  activeColor: string;
  inactiveColor: string;
}) {
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      const val = Math.max(1, Math.min(10, Math.ceil((e.x / containerWidth) * 10)));
      onRatingChange(val === rating ? 0 : val);
    });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onUpdate((e) => {
      const val = Math.ceil((e.x / containerWidth) * 10);
      onRatingChange(Math.max(1, Math.min(10, val)));
    });

  const composed = Gesture.Simultaneous(tap, pan);

  return (
    <GestureDetector gesture={composed}>
      <View style={{
        width: containerWidth,
        height: 44,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 4,
        paddingBottom: 2,
      }}>
        {BAR_HEIGHTS.map((h, i) => (
          <View
            key={i}
            style={[styles.bar, { height: h, backgroundColor: i + 1 <= rating ? activeColor : inactiveColor }]}
          />
        ))}
      </View>
    </GestureDetector>
  );
}

// ─── Outer wrapper — layout measurement + full row ────────────────────────────

function RatingPicker({ rating, onChange, isDark, color, offColor }: {
  rating: number;
  onChange: (r: number) => void;
  isDark: boolean;
  /** Lit and unlit bars on a page painted in a cover's colour. */
  color?: string;
  offColor?: string;
}) {
  const [barWidth, setBarWidth] = useState(0);
  const activeColor   = color ?? '#D4A017';
  const inactiveColor = offColor ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);

  return (
    <View style={styles.ratingContainer}>
      <View style={styles.ratingRow}>
        <FontAwesome name="volume-up" size={22} color={rating > 0 ? activeColor : inactiveColor} />
        <View style={{ flex: 1 }} onLayout={(e) => setBarWidth(e.nativeEvent.layout.width)}>
          {barWidth > 0 && (
            <RatingBar
              rating={rating}
              onRatingChange={onChange}
              containerWidth={barWidth}
              activeColor={activeColor}
              inactiveColor={inactiveColor}
            />
          )}
        </View>
        <View style={styles.ratingNumBox}>
          <Text style={[styles.ratingNum, { color: rating > 0 ? activeColor : inactiveColor }]}>
            {rating > 0 ? rating : '–'}
          </Text>
        </View>
      </View>
      <Text style={[styles.ratingHint, { color: color ?? '#a07850' }]}>
        {rating > 0 ? RATING_LABELS[rating] : ' '}
      </Text>
    </View>
  );
}

export default function LogAlbumScreen() {
  const router = useRouter();
  const { pendingAlbum, logAlbum, reListenMode, setReListenMode } = useAlbums();
  const { markLogged } = useFlip();
  // The same colours as the album's own page.
  const { page, colors, accent, onAccent } = useCoverPage(pendingAlbum?.artworkUrl);
  const isDark = colors.isDark;
  const [rating, setRating] = useState(0);
  const [review, setReview] = useState('');
  const [logDate, setLogDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const reviewFocused = useRef(false);
  const trackDraft = useTrackRatingsDraft(pendingAlbum ? {
    id:         pendingAlbum.spotifyId,
    title:      pendingAlbum.title,
    artist:     pendingAlbum.artist,
    artworkUrl: pendingAlbum.artworkUrl,
  } : null, null, { reListen: reListenMode });
  const androidKeyboardHeight = useAndroidKeyboardHeight();
  const insets = useSafeAreaInsets();

  // Once the keys are up, scroll the whole review box (and the Log button under
  // it) into view — otherwise it opens behind the keyboard, or on iOS with
  // only its first line showing.
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      if (reviewFocused.current) scrollRef.current?.scrollToEnd({ animated: true });
    });
    return () => sub.remove();
  }, []);
  // Android: the window never resizes, so scroll the review box's bottom (where
  // the cursor sits while typing, plus the char count) above the keys ourselves.
  // Re-run once the padding has laid out (onContentSizeChange — a scroll sent in
  // the same commit runs against the old content size) and whenever the box
  // grows a line. Targets the box, not the end: with the track list open,
  // scrollToEnd threw the review off the top of the screen.
  const scrollY = useRef(0);
  const viewportHeight = useRef(0);
  const reviewFrame = useRef({ y: 0, height: 0 });
  function keepReviewAboveKeyboard() {
    if (androidKeyboardHeight === 0 || !reviewFocused.current) return;
    const visibleBottom = viewportHeight.current - (androidKeyboardHeight + insets.bottom);
    const needed = reviewFrame.current.y + reviewFrame.current.height + 32 - visibleBottom;
    if (needed > scrollY.current) scrollRef.current?.scrollTo({ y: needed, animated: true });
  }
  useEffect(() => { keepReviewAboveKeyboard(); }, [androidKeyboardHeight]);

  // Clears reListenMode on every dismissal path (Cancel, swipe-down, hardware
  // back) — it was previously only reset after a successful submit, so
  // backing out of a re-listen attempt left it stuck true and silently
  // mis-routed the next log (even for an unrelated, brand-new album).
  useEffect(() => {
    return () => { if (reListenMode) setReListenMode(false); };
  }, [reListenMode]);

  if (!pendingAlbum) return null;

  async function handleLog() {
    capture('album_logged', {
      rating: rating > 0 ? rating : undefined,
      has_review: review.trim().length > 0,
    });
    const flipId = pendingAlbum?.flipId;
    setSaving(true);
    const ok = await logAlbum(rating, review, logDate);
    if (!ok) {
      setSaving(false);
      Alert.alert('Couldn\'t save', 'Check your connection and try again — your changes are still here.');
      return;
    }
    // Resolve the flip directly by the flip's own id rather than waiting for
    // the logged album's (possibly remapped) canonical id to match back up —
    // otherwise a canonical-id remap leaves Flip a Record stuck on this album.
    if (flipId) markLogged(flipId);
    // The album is logged either way; a failed track save just gets a heads-up.
    const tracksOk = await trackDraft.save(logDate);
    if (!tracksOk) Alert.alert('Some track ratings didn\'t save', 'Your album was logged. You can rate the tracks again from the album page.');
    router.dismiss();
  }

  return (
    <>
    <Stack.Screen options={{
      contentStyle: { backgroundColor: colors.background },
      headerStyle: { backgroundColor: colors.background },
      headerTintColor: colors.text,
      headerShadowVisible: false,
    }} />
    <CoverStatusBar cover={page} />
    <ScrollView
      ref={scrollRef}
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={[
        styles.container,
        // The IME height is measured from the top of the nav bar, so add it back.
        androidKeyboardHeight > 0 && { paddingBottom: 40 + androidKeyboardHeight + insets.bottom },
      ]}
      keyboardShouldPersistTaps="handled"
      onLayout={e => { viewportHeight.current = e.nativeEvent.layout.height; }}
      onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
      scrollEventThrottle={16}
      onContentSizeChange={keepReviewAboveKeyboard}
      // iOS: inset the content by the keyboard. A KeyboardAvoidingView here
      // left the review box under the keys until the user scrolled by hand.
      automaticallyAdjustKeyboardInsets>

      <ExpoImage source={{ uri: pendingAlbum.artworkUrl }} style={styles.artwork} 
          contentFit="cover" cachePolicy="disk"
        />

      <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>
        {pendingAlbum.title}
      </Text>
      <Text style={[styles.artist, { color: colors.subtext }]}>
        {pendingAlbum.artist} · {pendingAlbum.year}
      </Text>

      <Pressable
        style={[styles.dateRow, { backgroundColor: colors.surface }]}
        onPress={() => {
          // Android's picker is a native dialog, not an inline view. Rendering
          // <DateTimePicker> re-opens that dialog on every re-render, so any tap
          // on this screen (or OK/Cancel itself) popped it straight back up and
          // trapped the user. Open it imperatively instead — it closes itself.
          if (Platform.OS === 'android') {
            DateTimePickerAndroid.open({
              value: logDate,
              mode: 'date',
              maximumDate: new Date(),
              onChange: (event, d) => { if (event.type === 'set' && d) setLogDate(d); },
            });
            return;
          }
          setShowDatePicker(v => !v);
        }}>
        <Text style={[styles.dateRowText, { color: colors.subtext }]}>
          Listend {logDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
        </Text>
        <View style={styles.dateEditBtn}>
          <FontAwesome name="pencil" size={11} color={accent} />
          <Text style={[styles.dateEditBtnText, { color: accent }]}>Edit Date</Text>
        </View>
      </Pressable>
      {Platform.OS === 'ios' && showDatePicker && (
        <DateTimePicker
          value={logDate}
          mode="date"
          display="inline"
          maximumDate={new Date()}
          onChange={(_, d) => { if (d) setLogDate(d); }}
          themeVariant={isDark ? 'dark' : 'light'}
          accentColor={accent}
          style={{ width: '100%', marginTop: 10 }}
        />
      )}

      <Text style={[styles.sectionLabel, { color: colors.text }]}>
        Your rating <Text style={{ fontWeight: '400' }}>(optional)</Text>
      </Text>
      <RatingPicker rating={rating} onChange={setRating} isDark={isDark} color={page?.text} offColor={page?.off} />

      <Text style={[styles.sectionLabel, { color: colors.text, marginTop: 28 }]}>
        Review <Text style={{ fontWeight: '400' }}>(optional)</Text>
      </Text>
      <MentionInput
        colors={colors}
        style={[
          styles.reviewInput,
          {
            color: colors.text,
            backgroundColor: colors.surface,
          },
        ]}
        placeholder="What did you think?"
        placeholderTextColor={colors.subtext}
        value={review}
        onChangeText={setReview}
        onFocus={() => { reviewFocused.current = true; keepReviewAboveKeyboard(); }}
        onBlur={() => { reviewFocused.current = false; }}
        onLayout={e => {
          const { y, height } = e.nativeEvent.layout;
          reviewFrame.current = { y, height };
          keepReviewAboveKeyboard();
        }}
        multiline
        textAlignVertical="top"
        maxLength={1000}
      />
      {review.length > 0 && (
        <Text style={[styles.charCount, { color: colors.subtext }]}>
          {review.length}/1000
        </Text>
      )}

      <TrackRatingsEditor draft={trackDraft} isDark={isDark} colors={colors} page={page && { accent, off: page.off, background: page.bg }} />

      <Pressable
        style={[styles.logButton, { backgroundColor: accent, opacity: saving ? 0.6 : 1 }]}
        disabled={saving}
        onPress={handleLog}>
        <Text style={[styles.logButtonText, { color: onAccent }]}>
          Log Album
        </Text>
      </Pressable>

      <Pressable style={styles.cancelButton} onPress={() => router.dismiss()}>
        <Text style={[styles.cancelText, { color: colors.subtext }]}>Cancel</Text>
      </Pressable>
    </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    paddingTop: 40,
    paddingHorizontal: 32,
    paddingBottom: 40,
  },
  artwork: {
    width: 160,
    height: 160,
    borderRadius: 12,
  },
  title: {
    marginTop: 20,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.5,
  },
  artist: {
    marginTop: 4,
    fontSize: 14,
    textAlign: 'center',
  },
  dateRow: {
    marginTop: 16,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  dateRowText: {
    fontSize: 13,
    fontWeight: '500',
  },
  dateEditBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateEditBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#D4A017',
  },
  sectionLabel: {
    marginTop: 28,
    alignSelf: 'flex-start',
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  ratingContainer: {
    width: '100%',
    marginTop: 10,
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 12,
  },
  barsTrack: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingBottom: 2,
  },
  bar: {
    flex: 1,
    borderRadius: 2,
  },
  ratingNumBox: {
    width: 30,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 2,
  },
  ratingNum: {
    fontSize: 20,
    fontWeight: '700',
  },
  ratingHint: {
    marginTop: 10,
    fontSize: 13,
    textAlign: 'center',
    height: 18,
  },
  reviewInput: {
    width: '100%',
    minHeight: 100,
    marginTop: 10,
    borderRadius: 18,
    padding: 14,
    fontSize: 15,
    lineHeight: 22,
  },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 12,
    marginTop: 4,
  },
  logButton: {
    marginTop: 28,
    width: '100%',
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logButtonText: {
    fontSize: 17,
    fontWeight: '800',
  },
  cancelButton: {
    marginTop: 14,
    padding: 8,
  },
  cancelText: {
    fontSize: 15,
  },
});
