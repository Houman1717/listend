import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing, View, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';

// Three covers fanned out, like the Year in Review banner on Home. Sits on the
// solid blocks at the top of the reviews, My Stats and the Pro page.

/** Up to three covers, best rated first, each album once. */
export function fanCovers(albums: LoggedAlbum[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const a of [...albums].sort((x, y) => effectiveRating(y) - effectiveRating(x))) {
    if (!a.artworkUrl || seen.has(a.artworkUrl)) continue;
    seen.add(a.artworkUrl);
    out.push(a.artworkUrl.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/300x300bb.$1'));
    if (out.length === 3) break;
  }
  return out;
}

/** A record sliding up out of the front cover, like a flipped album's on Your Flips. */
function RisingRecord({ size, draw }: { size: number; draw: (size: number) => ReactNode }) {
  const up = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    // Once the sheet it sits on has arrived.
    const rise = Animated.timing(up, { toValue: 1, delay: 380, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    rise.start();
    return () => rise.stop();
  }, [up]);
  const disc = size * 0.86;
  return (
    <Animated.View style={{
      position: 'absolute', left: (size - disc) / 2, top: (size - disc) / 2,
      transform: [{ translateY: up.interpolate({ inputRange: [0, 1], outputRange: [0, -recordPeek(size) - (size - disc) / 2] }) }],
    }}>
      {draw(disc)}
    </Animated.View>
  );
}

/** How far the record comes out. */
const recordPeek = (size: number) => Math.round(size * 0.34);

export function CoverFan({ covers, size, ring, record, style }: {
  covers: string[];
  /** Width of one cover. */
  size: number;
  /** The colour behind, so overlapping covers stay apart. */
  ring: string;
  /** Draws the record coming out of the front cover. */
  record?: (size: number) => ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  if (covers.length === 0) return null;
  const step = size * 0.5;
  // Back to front: left, right, then the best one in the middle.
  const spots = covers.length === 1 ? [{ i: 0, x: 0, y: 0, r: 0 }]
    : covers.length === 2 ? [{ i: 1, x: step, y: size * 0.14, r: 10 }, { i: 0, x: 0, y: 0, r: -6 }]
    : [{ i: 1, x: 0, y: size * 0.16, r: -13 }, { i: 2, x: step * 2, y: size * 0.16, r: 13 }, { i: 0, x: step, y: 0, r: 0 }];
  return (
    <View style={[{ width: size + step * (covers.length - 1), height: size * 1.22 }, record && { marginTop: recordPeek(size) }, style]} pointerEvents="none">
      {spots.map(p => (
        <Fragment key={p.i}>
        {record && p.i === 0 && (
          <View style={{ position: 'absolute', left: p.x, top: p.y, width: size, height: size, transform: [{ rotate: `${p.r}deg` }] }}>
            <RisingRecord size={size} draw={record} />
          </View>
        )}
        <View
          style={[s.cover, {
            width: size, height: size, left: p.x, top: p.y, borderColor: ring, backgroundColor: ring,
            borderRadius: Math.round(size * 0.12), transform: [{ rotate: `${p.r}deg` }],
          }]}>
          <ExpoImage source={{ uri: covers[p.i] }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
        </View>
        </Fragment>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  cover: { position: 'absolute', overflow: 'hidden', borderWidth: 3 },
});
