import { Alert, Keyboard, Platform, StyleSheet, Text } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAlbums } from '@/context/AlbumsContext';
import { useFlip } from '@/context/FlipContext';
import { capture } from '@/lib/analytics';
import { earliestListen } from '@/lib/releaseDate';
import { useCoverPage } from '@/hooks/useCoverPage';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { RatingPage, RatingPageButton } from '@/components/RatingPage';
import { TrackRatingsEditor, useTrackRatingsDraft } from '@/components/TrackRatingsEditor';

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
  const trackDraft = useTrackRatingsDraft(pendingAlbum ? {
    id:         pendingAlbum.spotifyId,
    title:      pendingAlbum.title,
    artist:     pendingAlbum.artist,
    artworkUrl: pendingAlbum.artworkUrl,
  } : null, null, { reListen: reListenMode });
  const insets = useSafeAreaInsets();

  // Clears reListenMode on every dismissal path (Cancel, swipe-down, hardware
  // back) — it was previously only reset after a successful submit, so
  // backing out of a re-listen attempt left it stuck true and silently
  // mis-routed the next log (even for an unrelated, brand-new album).
  useEffect(() => {
    return () => { if (reListenMode) setReListenMode(false); };
  }, [reListenMode]);

  if (!pendingAlbum) return null;
  const earliest = earliestListen(pendingAlbum.title, pendingAlbum.year);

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

  function pickDate() {
    // Or the page keeps the review box in view, scrolling past the calendar.
    Keyboard.dismiss();
    // Android's picker is a native dialog, not an inline view. Rendering
    // <DateTimePicker> re-opens that dialog on every re-render, so any tap
    // on this screen (or OK/Cancel itself) popped it straight back up and
    // trapped the user. Open it imperatively instead — it closes itself.
    if (Platform.OS === 'android') {
      DateTimePickerAndroid.open({
        value: logDate,
        mode: 'date',
        minimumDate: earliest,
        maximumDate: new Date(),
        onChange: (event, d) => { if (event.type === 'set' && d) setLogDate(d); },
      });
      return;
    }
    setShowDatePicker(v => !v);
  }

  const now = new Date();
  const day = logDate.toDateString() === now.toDateString() ? 'today' : logDate.toLocaleDateString('en-GB', {
    day: 'numeric', month: 'short', ...(logDate.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });

  return (
    <>
      <Stack.Screen options={{ contentStyle: { backgroundColor: colors.background } }} />
      <CoverStatusBar cover={page} />
      <RatingPage
        artworkUrl={pendingAlbum.artworkUrl}
        title={pendingAlbum.title}
        details={[pendingAlbum.artist, pendingAlbum.year]}
        colors={colors}
        accent={accent}
        onAccent={onAccent}
        offColor={page?.off}
        isDark={isDark}
        // iOS shows it as a sheet that already starts below the status bar.
        topInset={Platform.OS === 'ios' ? 18 : insets.top + 8}
        onClose={() => router.dismiss()}
        topRight={
          <RatingPageButton onPress={pickDate} label={`Listend ${day}. Change the date`} colors={colors}>
            <Text style={[styles.date, { color: colors.text }]}>Listend {day}</Text>
            <FontAwesome name="pencil" size={12} color={colors.text} style={{ marginRight: 6 }} />
          </RatingPageButton>
        }
        note={Platform.OS === 'ios' && showDatePicker ? (
          <DateTimePicker
            value={logDate}
            mode="date"
            display="inline"
            minimumDate={earliest}
            maximumDate={new Date()}
            onChange={(_, d) => { if (d) setLogDate(d); }}
            themeVariant={isDark ? 'dark' : 'light'}
            accentColor={accent}
            style={{ width: '100%', marginTop: 10 }}
          />
        ) : null}
        rating={rating}
        onRating={setRating}
        review={review}
        onReview={setReview}
        placeholder={reListenMode ? 'How did it land this time? (optional)' : 'What did you think? (optional)'}
        maxLength={1000}
        action={reListenMode ? 'Log re-listen' : 'Log album'}
        onAction={handleLog}
        saving={saving}>
        <TrackRatingsEditor draft={trackDraft} isDark={isDark} colors={colors} pageColors={colors} accent={accent} offColor={page?.off} albumRating={rating} onUseRating={setRating} />
      </RatingPage>
    </>
  );
}

const styles = StyleSheet.create({
  date: { fontSize: 14, fontWeight: '700', marginLeft: 6 },
});
