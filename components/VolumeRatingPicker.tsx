import { useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import { useAppColors } from '@/hooks/useAppColors';
import { ratingLabel } from '@/lib/volume';

// The Volume dial (1–10). Tap the lower half of a bar for its half, higher up for
// the full number; sliding passes through both.
// Inside a <Modal> this needs a GestureHandlerRootView above it.

const BAR_HEIGHTS = [15, 22, 28, 35, 42, 50, 58, 68, 77, 86];
const TRACK_HEIGHT = 86;
const BARE_HEIGHT = 64;

export function VolumeRatingPicker({ rating, onChange, isDark, tint: tintProp, offColor, bare = false }: {
  rating: number;
  onChange: (r: number) => void;
  isDark: boolean;
  tint?: string;
  /** Unlit bars, on a page painted in a cover's colour. */
  offColor?: string;
  /** Just the bars, a little shorter: the page shows the number itself, in a list that scrolls. */
  bare?: boolean;
}) {
  const app = useAppColors();
  const tint = tintProp ?? app.tint;
  const [trackWidth, setTrackWidth] = useState(0);
  const inactiveColor = offColor ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  const valueAt = (x: number) => Math.max(1, Math.min(10, Math.ceil((x / trackWidth) * 20) / 2));
  const trackHeight = bare ? BARE_HEIGHT : TRACK_HEIGHT;
  const barHeight = (i: number) => Math.round(BAR_HEIGHTS[i] * trackHeight / TRACK_HEIGHT);

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(e => {
      // By height, not side: a half is drawn as the lower half of its bar.
      const bar = Math.max(1, Math.min(10, Math.ceil((e.x / trackWidth) * 10)));
      const lower = trackHeight - e.y <= barHeight(bar - 1) / 2;
      const val = lower ? Math.max(1, bar - 0.5) : bar;
      onChange(val === rating ? 0 : val);
    });

  const slide = Gesture.Pan()
    .runOnJS(true)
    .onUpdate(e => onChange(valueAt(e.x)));
  // In a list, up and down belongs to the list.
  const pan = bare ? slide.activeOffsetX([-6, 6]).failOffsetY([-12, 12]) : slide;

  const gesture = Gesture.Simultaneous(tap, pan);

  return (
    <View style={s.container}>
      {!bare && <View style={s.line}>
        <Text style={[s.word, { color: rating > 0 ? app.text : app.subtext }, offColor ? { color: tint } : null]} numberOfLines={1}>
          {ratingLabel(rating) || 'Tap or slide to rate'}
        </Text>
        <Text style={[s.num, { color: rating > 0 ? tint : inactiveColor }]}>{rating > 0 ? rating : '–'}</Text>
      </View>}
      <View style={s.row}>
        <SpeakerIcon rating={rating} offColor={inactiveColor} size={26} color={rating > 0 ? tint : inactiveColor} />
        <View style={{ flex: 1 }} onLayout={e => setTrackWidth(e.nativeEvent.layout.width)}>
          {trackWidth > 0 && (
            <GestureDetector gesture={gesture}>
              <View style={[s.track, { height: trackHeight }]} hitSlop={{ top: 8, bottom: 12 }}>
                {BAR_HEIGHTS.map((_, i) => (
                  <View key={i} style={[s.bar, { height: barHeight(i), backgroundColor: i + 1 <= rating ? tint : inactiveColor }]}>
                    {i + 0.5 === rating && <View style={[s.half, { backgroundColor: tint }]} />}
                  </View>
                ))}
              </View>
            </GestureDetector>
          )}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: { width: '100%' },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 },
  word: { flexShrink: 1, fontSize: 20, lineHeight: 26, fontWeight: '800', letterSpacing: -0.4 },
  num: { fontSize: 38, lineHeight: 42, fontWeight: '800', letterSpacing: -1.5 },
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  track: { flexDirection: 'row', alignItems: 'flex-end', gap: 6 },
  bar: { flex: 1, borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  half: { height: '50%' },
});

// ─── Compact variant ─────────────────────────────────────────────────────────
// One-line dial for lists (rating albums on the way in; whole numbers).
// The drag only claims horizontal movement so the list can still scroll.

const COMPACT_HEIGHTS = [4, 5, 7, 8, 10, 11, 13, 14, 16, 18];

export function CompactVolumePicker({ rating, onChange, isDark, width = 120, color: colorProp, offColor }: {
  rating: number;
  onChange: (r: number) => void;
  isDark: boolean;
  width?: number;
  /** Lit and unlit bars, for a page that isn't in the app's own colours. */
  color?: string;
  offColor?: string;
}) {
  const app = useAppColors();
  const color = colorProp ?? app.tint;
  const inactiveColor = offColor ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  const valueAt = (x: number) => Math.max(1, Math.min(10, Math.ceil((x / width) * 10)));

  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd(e => {
      const val = valueAt(e.x);
      onChange(val === rating ? 0 : val);
    });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .activeOffsetX([-6, 6])
    .failOffsetY([-10, 10])
    .onUpdate(e => onChange(valueAt(e.x)));

  return (
    <View style={c.row}>
      <SpeakerIcon rating={rating} offColor={inactiveColor} size={12} color={rating > 0 ? color : inactiveColor} />
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View style={[c.track, { width }]} hitSlop={{ top: 10, bottom: 10 }}>
          {COMPACT_HEIGHTS.map((h, i) => (
            <View key={i} style={[c.bar, { height: h, backgroundColor: i + 1 <= rating ? color : inactiveColor }]} />
          ))}
        </View>
      </GestureDetector>
      <Text style={[c.num, { color: rating > 0 ? color : inactiveColor }]}>{rating > 0 ? rating : '–'}</Text>
    </View>
  );
}

const c = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  track: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 22, paddingBottom: 2 },
  bar: { flex: 1, borderRadius: 1.5 },
  num: { width: 18, fontSize: 13, fontWeight: '700', textAlign: 'right' },
});
