import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';

const GAP     = 10;
const PER_ROW = 9;
const TILT    = 8;    // degrees
const BLEED  = 80;   // the wall is tilted, so it has to run past both edges
const SPEED  = 14;   // points per second

const COVERS  = FIRST_ALBUMS.map(a => a.artworkUrl.replace('500x500bb', '300x300bb'));

/** Row r's covers, starting over (shifted, so it doesn't line up) once they run out. */
function rowCovers(r: number) {
  const start = r * PER_ROW + Math.floor((r * PER_ROW) / COVERS.length) * 4;
  return Array.from({ length: PER_ROW }, (_, i) => COVERS[(start + i) % COVERS.length]);
}

function Row({ covers, reverse, copies, size }: { covers: string[]; reverse: boolean; copies: number; size: number }) {
  const progress = useRef(new Animated.Value(0)).current;
  const setWidth = covers.length * (size + GAP);

  useEffect(() => {
    let cancelled = false;
    const loop = Animated.loop(Animated.timing(progress, {
      toValue: 1,
      duration: (setWidth / SPEED) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    }));
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then(reduce => { if (!cancelled && !reduce) loop.start(); });
    return () => { cancelled = true; loop.stop(); };
  }, [progress, setWidth]);

  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: reverse ? [-setWidth, 0] : [0, -setWidth],
  });

  return (
    <Animated.View style={[s.row, { transform: [{ translateX }] }]}>
      {Array.from({ length: copies }, (_, c) => covers.map((uri, i) => (
        <ExpoImage key={`${c}-${i}`} source={{ uri }} style={[s.cover, { width: size, height: size }]} contentFit="cover" cachePolicy="disk" transition={250} />
      )))}
    </Animated.View>
  );
}

/** Decorative wall of album covers, rows drifting in opposite directions. Fills its parent. */
export function CoverWall() {
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const size = width >= 700 ? 190 : 116;
  // Enough rows to reach the corners, which the tilt pulls away from.
  const tiltDrop = (width + BLEED * 2) * Math.tan((TILT * Math.PI) / 180);
  const rows = height ? Math.ceil((height + tiltDrop) / (size + GAP)) : 0;
  // One set scrolls out of view, so there must be a screenful left behind it.
  const copies = Math.ceil((width + BLEED * 2) / (PER_ROW * (size + GAP))) + 1;

  return (
    <View
      style={s.wall}
      onLayout={e => setHeight(e.nativeEvent.layout.height)}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <View style={s.tilt}>
        {Array.from({ length: rows }, (_, r) => (
          <Row key={`${r}-${size}`} covers={rowCovers(r)} reverse={r % 2 === 1} copies={copies} size={size} />
        ))}
      </View>
      <View style={s.dim} />
    </View>
  );
}

const s = StyleSheet.create({
  wall:  { ...StyleSheet.absoluteFillObject, overflow: 'hidden', backgroundColor: '#1A0F0A', justifyContent: 'center' },
  tilt:  { marginHorizontal: -BLEED, gap: GAP, transform: [{ rotate: `-${TILT}deg` }] },
  row:   { flexDirection: 'row', gap: GAP },
  cover: { borderRadius: 8, backgroundColor: '#3A2818' },
  // Keeps the white status bar readable over bright covers.
  dim:   { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(20,13,8,0.22)' },
});
