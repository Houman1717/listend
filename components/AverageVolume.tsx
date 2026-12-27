import { PixelRatio, View, Text } from 'react-native';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import { useAppColors } from '@/hooks/useAppColors';

// A community average on the Volume dial — the same look as the album page's
// Ratings block: bars filled up to the average, the bar the average lands in
// partly faded by the fractional part, and the number to one decimal.

const snap = (dp: number) => Math.max(1, Math.round(dp * PixelRatio.get())) / PixelRatio.get();

const SIZES = {
  sm: { heights: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12], bar: 2,   gap: 1,   icon: 10, font: 11 },
  md: { heights: [4, 5, 7, 8, 10, 11, 13, 14, 16, 18], bar: 3, gap: 1.5, icon: 13, font: 15 },
  lg: { heights: [8, 12, 16, 20, 24, 30, 35, 41, 46, 51], bar: 0, gap: 4, icon: 18, font: 15 },
} as const;

export function AverageVolume({ avg, isDark, size = 'sm', color: colorProp, offColor, numberColor, showNumber = true }: {
  avg: number;
  isDark: boolean;
  /** lg stretches its bars to fill the row, like the album page's Ratings block. */
  size?: keyof typeof SIZES;
  color?: string;
  /** Unlit bars, on a page painted in a cover's colour. */
  offColor?: string;
  numberColor?: string;
  showNumber?: boolean;
}) {
  const app = useAppColors();
  const color = colorProp ?? app.tint;
  const stretch = size === 'lg';
  const cfg = SIZES[size];
  const inactive = offColor ?? (isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT);
  const full = Math.floor(avg);
  const frac = avg - full;
  return (
    <View style={{ flexDirection: 'row', alignItems: stretch ? 'flex-end' : 'center', gap: stretch ? 10 : 4, flex: stretch ? 1 : undefined }}>
      <SpeakerIcon rating={avg} offColor={inactive} size={cfg.icon} color={color} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: snap(cfg.gap), flex: stretch ? 1 : undefined }}>
        {cfg.heights.map((h, i) => {
          const isFull = i + 1 <= full;
          const isPartial = i === full && frac > 0;
          return (
            <View
              key={i}
              style={{
                ...(stretch ? { flex: 1 } : { width: snap(cfg.bar) }),
                height: snap(h),
                borderRadius: stretch ? 2 : 1,
                backgroundColor: isFull || isPartial ? color : inactive,
                opacity: isPartial ? Math.max(0.25, frac) : 1,
              }}
            />
          );
        })}
      </View>
      {showNumber && (
        <Text style={{ color: numberColor ?? color, fontSize: cfg.font, fontWeight: '700' }}>{avg.toFixed(1)}</Text>
      )}
    </View>
  );
}
