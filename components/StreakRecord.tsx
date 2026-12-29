import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { rgb } from '@/lib/coverColor';
import { getStreakTier, STREAK_META, type StreakTier } from '@/lib/flipStreak';

// The Flip a Record streak as a coloured record: each level is a new pressing,
// with the run on its label. The one mark for streaks, everywhere they show.

/** Below this the number doesn't fit, so the label has a centre hole instead. */
const NUMBER_FROM = 40;

/** Whether two colours are near enough to lose one on the other. */
function blends(a: string, b?: string) {
  if (!b || !/^#[0-9a-f]{6}$/i.test(b)) return false;
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 80;
}

const circle = (d: number) => ({ position: 'absolute' as const, width: d, height: d, borderRadius: d / 2 });

/** A level's vinyl without its label. `art` makes the top level a picture disc. */
export function StreakVinyl({ tier, size, behind, art, plain }: { tier: StreakTier; size: number; behind?: string; art?: string; plain?: boolean }) {
  const { color, shade, groove, split } = STREAK_META[tier];
  const cells = !split ? [] : split.length === 1
    ? [{ c: split[0], left: 0.5, top: 0, w: 0.5, h: 1 }]
    : [{ c: split[0], left: 0.5, top: 0, w: 0.5, h: 0.5 }, { c: split[1], left: 0.5, top: 0.5, w: 0.5, h: 0.5 }, { c: split[2], left: 0, top: 0.5, w: 0.5, h: 0.5 }];
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: blends(color, behind) ? shade : color }}>
      {cells.map((p, i) => (
        <View key={i} style={{ position: 'absolute', left: size * p.left, top: size * p.top, width: size * p.w, height: size * p.h, backgroundColor: blends(p.c, behind) ? shade : p.c }} />
      ))}
      {tier === 12 && art ? <ExpoImage source={{ uri: art }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" /> : null}
      {!plain && [0.9, 0.78, 0.66].map(r => (
        <View key={r} style={[circle(size * r), { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: groove }]} />
      ))}
    </View>
  );
}

/**
 * The level at a glance beside a name: a record in the text's own colour, so
 * it suits any theme, with only the label in the level's. Ember Run is black
 * with an orange label, which goes with anything, so it's drawn as it is.
 */
export function StreakMark({ streak, size, color, behind }: { streak: number; size: number; color: string; behind?: string }) {
  const tier = getStreakTier(streak);
  const { color: level, shade, paper, split } = STREAK_META[tier];
  const vinyl = tier !== 1 ? color : blends(level, behind) ? shade : level;
  // Silver keeps to its grey: its black label is Ember Run's vinyl.
  const label = tier === 1 ? paper : !blends(level, color) ? level : tier === 7 || blends(paper, color) ? shade : paper;
  return (
    <View style={[s.centre, { width: size, height: size, borderRadius: size / 2, backgroundColor: vinyl }]}>
      {split
        ? <View style={{ position: 'absolute' }}><StreakVinyl tier={tier} size={size * 0.6} behind={color} plain /></View>
        : <View style={[circle(size * 0.54), { backgroundColor: label }]} />}
      <View style={[circle(size * 0.13), { backgroundColor: vinyl }]} />
    </View>
  );
}

export function StreakRecord({ streak, tier: tierProp, size, behind, still, art }: {
  streak: number;
  /** Draw another level's record (the next one up) instead of this streak's. */
  tier?: StreakTier;
  size: number;
  /** The colour it sits on. */
  behind?: string;
  /** No turning, for pictures. */
  still?: boolean;
  /** The latest album's cover, for the top level's picture disc. */
  art?: string;
}) {
  const tier = tierProp ?? getStreakTier(streak);
  const { paper, ink, groove } = STREAK_META[tier];
  const big = size >= NUMBER_FROM;
  const turning = big && !still && tier > 0;

  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!turning) return;
    let live = true;
    const spin = Animated.loop(Animated.timing(turn, { toValue: 1, duration: 4200, easing: Easing.linear, useNativeDriver: true }));
    AccessibilityInfo.isReduceMotionEnabled().then(reduce => { if (live && !reduce) spin.start(); }).catch(() => {});
    return () => { live = false; spin.stop(); };
  }, [turning, turn]);

  const labelSize = size * (big ? 0.52 : 0.44);
  const digits = String(streak).length;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[circle(size), s.centre, { transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }] }]}>
        <StreakVinyl tier={tier} size={size} behind={behind} art={art} plain={!big} />
        {/* Light catching the grooves: the part that shows it turning. */}
        {turning && [0.84, 0.72].map(r => (
          <View key={r} style={[circle(size * r), { borderWidth: Math.max(1.5, size * 0.025), borderColor: 'transparent', borderTopColor: groove, borderBottomColor: groove }]} />
        ))}
      </Animated.View>
      <View style={[circle(labelSize), s.centre, { backgroundColor: paper }]}>
        {big
          ? <Text allowFontScaling={false} style={{ color: ink, fontWeight: '800', fontSize: labelSize * (digits > 3 ? 0.34 : digits > 2 ? 0.42 : 0.54), letterSpacing: -labelSize * 0.02 }}>{streak}</Text>
          : <View style={[circle(size * 0.12), { backgroundColor: ink }]} />}
      </View>
    </View>
  );
}

const s = StyleSheet.create({ centre: { alignItems: 'center', justifyContent: 'center' } });
