import { useEffect, useRef, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MentionInput } from '@/components/MentionInput';
import { VolumeRatingPicker } from '@/components/VolumeRatingPicker';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';

// Logging an album and rating a song: the cover beside its title, the Volume
// bars across the page, the review and whatever else, all in the cover's
// colour. The main button stays at the bottom however long the page gets.

type PageColors = { background: string; text: string; subtext: string; surface: string };

const FOOTER_H = 54;

/** Close, date, favourite: the row along the top. */
export function RatingPageButton({ onPress, label, colors, children }: {
  onPress: () => void; label: string; colors: PageColors; children: ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.topBtn, { backgroundColor: colors.surface, opacity: pressed ? 0.75 : 1 }]}>
      {children}
    </Pressable>
  );
}

export function RatingPage({
  artworkUrl, title, details, colors, accent, onAccent, offColor, isDark, topInset,
  onClose, topRight, note,
  rating, onRating,
  review, onReview, placeholder, maxLength,
  action, onAction, saving, disabled, children,
}: {
  artworkUrl?: string;
  title: string;
  /** Under the title, a line each: the artist, then the year or the album. */
  details: (string | number | null | undefined)[];
  colors: PageColors;
  accent: string;
  onAccent: string;
  /** Unlit bars, when the page is painted in the cover's colour. */
  offColor?: string;
  isDark: boolean;
  /** From the top of the page down to that row. */
  topInset: number;
  onClose: () => void;
  topRight?: ReactNode;
  /** Between the title and the bars: the date picker, "Last time: 8". */
  note?: ReactNode;
  rating: number;
  onRating: (rating: number) => void;
  review: string;
  onReview: (review: string) => void;
  placeholder: string;
  maxLength: number;
  action: string;
  onAction: () => void;
  saving: boolean;
  disabled?: boolean;
  /** Under the review. */
  children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const cover = Math.min(160, Math.round(width * 0.42));
  // Beside the cover there's room for about 11 letters a line.
  const longTitle = title.length > 28 || title.split(/\s+/).some(w => w.length > 11);
  const bottom = Math.max(insets.bottom, 16);
  const androidKeyboard = useAndroidKeyboardHeight();

  // Once the keys are up, bring the whole review box above them: iOS alone
  // shows only its first line, and on Android the window never resizes. Again
  // whenever the box grows a line. Aims at the box, not the end of the page,
  // which can be a long way down with the songs open.
  const scrollRef = useRef<ScrollView>(null);
  const scrollY   = useRef(0);
  const viewportH = useRef(0);
  const contentY    = useRef(0);
  const box       = useRef({ y: 0, height: 0 });
  const focused   = useRef(false);
  const keysH     = useRef(0);
  const roomDue   = useRef(false);
  function showReview() {
    if (!focused.current || keysH.current === 0) return;
    const needed = contentY.current + box.current.y + box.current.height + 20 - (viewportH.current - keysH.current);
    if (needed > scrollY.current) scrollRef.current?.scrollTo({ y: needed, animated: true });
  }
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', e => {
      // Android measures it from the top of the navigation bar.
      keysH.current = e.endCoordinates.height + (Platform.OS === 'android' ? insets.bottom : 0);
      // On Android the page grows to make room for them just after this.
      roomDue.current = Platform.OS === 'android';
      showReview();
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => { keysH.current = 0; });
    return () => { shown.remove(); hidden.remove(); };
  }, [insets.bottom]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={{ paddingBottom: FOOTER_H + bottom + 24 + (androidKeyboard > 0 ? androidKeyboard + insets.bottom : 0) }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="never"
        onLayout={e => { viewportH.current = e.nativeEvent.layout.height; }}
        onScroll={e => { scrollY.current = e.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={16}
        onContentSizeChange={() => { if (roomDue.current) { roomDue.current = false; showReview(); } }}>

        <View style={[s.top, { paddingTop: topInset }]}>
          <RatingPageButton onPress={onClose} label="Close" colors={colors}>
            <Ionicons name="close" size={22} color={colors.text} />
          </RatingPageButton>
          {topRight}
        </View>

        <View style={s.content} onLayout={e => { contentY.current = e.nativeEvent.layout.y; }}>
          <View style={s.head}>
            {artworkUrl ? (
              <ExpoImage source={{ uri: artworkUrl }} style={[s.cover, { width: cover, height: cover }]} contentFit="cover" cachePolicy="disk" />
            ) : (
              <View style={[s.cover, s.noCover, { width: cover, height: cover, backgroundColor: colors.surface }]}>
                <FontAwesome name="music" size={38} color={colors.subtext} />
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={[s.title, longTitle && s.titleLong, { color: colors.text }]} numberOfLines={longTitle ? 4 : 3}>{title}</Text>
              {details.filter(Boolean).map((line, i) => (
                <Text key={i} style={[s.detail, i === 0 && { marginTop: 5 }, { color: colors.subtext }]} numberOfLines={i === 0 ? 2 : 1}>{line}</Text>
              ))}
            </View>
          </View>
          {note}

          <View style={s.picker}>
            <VolumeRatingPicker rating={rating} onChange={onRating} isDark={isDark} tint={accent} offColor={offColor} />
          </View>

          <View
            onLayout={e => {
              // Only when it grows a line: opening the calendar moves it too.
              const grew = e.nativeEvent.layout.height > box.current.height;
              box.current = e.nativeEvent.layout;
              if (grew) showReview();
            }}>
            <MentionInput
              colors={colors}
              style={[s.review, { color: colors.text, backgroundColor: colors.surface }]}
              placeholder={placeholder}
              placeholderTextColor={colors.subtext}
              value={review}
              onChangeText={onReview}
              onFocus={() => { focused.current = true; showReview(); }}
              onBlur={() => { focused.current = false; }}
              multiline
              textAlignVertical="top"
              maxLength={maxLength}
            />
            {review.length > 0 && (
              <Text style={[s.count, { color: colors.subtext }]}>{review.length}/{maxLength}</Text>
            )}
          </View>

          {children}
        </View>
      </ScrollView>

      <View style={[s.footer, { backgroundColor: colors.background, paddingBottom: bottom }]}>
        <Pressable
          onPress={onAction}
          disabled={saving || disabled}
          accessibilityRole="button"
          style={({ pressed }) => [s.action, { backgroundColor: accent, opacity: saving || disabled ? 0.5 : pressed ? 0.8 : 1 }]}>
          {saving
            ? <ActivityIndicator size="small" color={onAccent} />
            : <Text style={[s.actionText, { color: onAccent }]}>{action}</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  top:        { paddingHorizontal: 20, flexDirection: 'row', justifyContent: 'space-between' },
  topBtn:     { minWidth: 40, height: 40, borderRadius: 20, paddingHorizontal: 9, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  content:    { paddingHorizontal: 20, paddingTop: 22 },
  head:       { flexDirection: 'row', alignItems: 'center', gap: 16 },
  cover:      { borderRadius: 20 },
  noCover:    { alignItems: 'center', justifyContent: 'center' },
  title:      { fontSize: 26, lineHeight: 30, fontWeight: '800', letterSpacing: -0.8 },
  titleLong:  { fontSize: 20, lineHeight: 24, letterSpacing: -0.5 },
  detail:     { fontSize: 15.5, lineHeight: 21 },
  picker:     { marginTop: 24, marginBottom: 22 },
  review:     { width: '100%', minHeight: 84, borderRadius: 20, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 14, fontSize: 16, lineHeight: 22 },
  count:      { alignSelf: 'flex-end', fontSize: 12, marginTop: 4 },
  footer:     { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 10 },
  action:     { height: FOOTER_H, borderRadius: FOOTER_H / 2, alignItems: 'center', justifyContent: 'center' },
  actionText: { fontSize: 17, fontWeight: '800' },
});
