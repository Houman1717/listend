import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, RefreshControl, StyleSheet, View, type RefreshControlProps } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

// Pull to refresh, the same on every page that has it: a record in the gap above
// the page on iPhone, and Android's own spinner in the page's colour.

// Closing sooner than this makes the page jump back while it's still being let go.
const MIN_MS = 800;
// A request that never answers mustn't leave the page held open.
const MAX_MS = 12000;
const SIZE = 34;
const SPIN_MS = 1100;

const wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms));

/** `load` should keep what's on the page if it fails. */
export function usePullRefresh(load: () => unknown) {
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);
  const mounted = useRef(true);
  const latest = useRef(load);
  latest.current = load;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const onRefresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    const work = Promise.resolve()
      .then(() => latest.current())
      .catch(err => console.warn('[refresh] failed:', err?.message ?? err));
    await Promise.all([Promise.race([work, wait(MAX_MS)]), wait(MIN_MS)]);
    busy.current = false;
    if (mounted.current) setRefreshing(false);
  }, []);

  return { refreshing, onRefresh };
}

// Next to nothing, to hide iPhone's own spinner behind the record. iOS drops the
// colour a page opens with (RN 0.81 stores it and never applies it), so it's
// changed once the page is up: only a change gets through. Not 'transparent',
// which counts as no colour at all.
const HIDDEN = ['rgba(255,255,255,0.01)', 'rgba(255,255,255,0.02)'];
const PAGE_UP_MS = 400;

function Control(props: RefreshControlProps) {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setUp(true), PAGE_UP_MS);
    return () => clearTimeout(t);
  }, []);
  // Android wraps the list in this, so everything it's handed goes through.
  return <RefreshControl {...props} tintColor={HIDDEN[up ? 1 : 0]} />;
}

/** For a list's `refreshControl`. Goes with a PullRecord at the top of the list. */
export function pullControl({ refreshing, onRefresh }: ReturnType<typeof usePullRefresh>, tint: string) {
  return <Control refreshing={refreshing} onRefresh={onRefresh} colors={[tint]} />;
}

/**
 * The record that shows as the page is pulled down. First child of a ScrollView,
 * or a FlatList's header with `inList`: how far down the header starts. A list with a
 * `gap` also needs it taken off again in ListHeaderComponentStyle.
 */
export function PullRecord({ refreshing, disc, label, inList }: {
  refreshing: boolean;
  disc: string;
  label: string;
  inList?: { top?: number };
}) {
  const turn = useSharedValue(0);
  useEffect(() => {
    if (refreshing) {
      turn.value = 0;
      turn.value = withRepeat(withTiming(360, { duration: SPIN_MS, easing: Easing.linear }), -1);
    } else {
      cancelAnimation(turn);
    }
  }, [refreshing, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  if (Platform.OS !== 'ios') return null;

  const record = (
    <View pointerEvents="none" style={[s.slot, { top: -(SIZE + 13) - (inList?.top ?? 0) }]}>
      <Animated.View style={[s.disc, { backgroundColor: disc }, spin]}>
        {/* Two arcs of shine, so you can see it turn. */}
        <View style={[s.shine, { borderTopColor: label, borderBottomColor: label }]} />
        <View style={[s.label, { backgroundColor: label }]} />
      </Animated.View>
    </View>
  );
  return inList ? <View style={{ height: 0 }}>{record}</View> : record;
}

const s = StyleSheet.create({
  slot:  { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  disc:  { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  shine: { position: 'absolute', width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: 'transparent' },
  label: { width: 12, height: 12, borderRadius: 6 },
});
