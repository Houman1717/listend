import { useEffect, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Gesture, GestureDetector, ScrollView as GHScrollView } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useFrameCallback,
  withDelay,
  withTiming,
  runOnJS,
  scrollTo,
  type SharedValue,
} from 'react-native-reanimated';
import { PLAYLIST_BAR_H, playlistPanel } from '@/components/PlaylistLook';
import { dangerOn } from '@/lib/coverColor';
import type { ColorsShape } from '@/constants/Colors';

const ROW_H = 64;

// Auto-scroll while dragging: once the held row comes within EDGE px of the
// top or bottom of the visible page, the page scrolls toward it, faster the deeper
// into the edge it is, up to MAX_SCROLL_SPEED px per ms.
const EDGE             = 90;
const MAX_SCROLL_SPEED = 1.1;

const AnimatedScrollView = Animated.createAnimatedComponent(GHScrollView);

export type ReorderItem = {
  id: string;
  title: string;
  subtitle: string;
  artworkUrl?: string | null;
  /** Behind the first letter when there's no cover. */
  color?: string;
};

/** Where the page was when editing began: how far down, and where its parts sat. */
export type ReorderFrom = {
  y: number;
  panelTop: number;
  listTop: number;
  listHeight: number;
  /** The item held to start editing, and where on the screen the finger was. */
  held?: { id: string; pageY: number } | null;
};

const PANEL_BOTTOM = 48;
// The panel's own padding and the hint line, above the first row.
const ABOVE_ROWS = 52;

// Places the dragged row under the finger. The page may have auto-scrolled
// since the drag began, so the row moves by that distance too, or it would
// drift away from the finger as the list slides under it.
function placeDraggedRow(
  index: number,
  count: number,
  translationY: number,
  scrolledBy: number,
  dragY: SharedValue<number>,
  hoverIdx: SharedValue<number>,
) {
  'worklet';
  // Keep the row inside the list's bounds.
  const minY = -index * ROW_H;
  const maxY = (count - 1 - index) * ROW_H;
  const y = Math.max(minY, Math.min(maxY, translationY + scrolledBy));
  dragY.value = y;
  hoverIdx.value = Math.max(0, Math.min(count - 1, Math.round(index + y / ROW_H)));
}

// ─── Row — drag the handle to move, minus to remove ──────────────────────────

function ReorderRow({
  item, index, count, held, draggingIdx, hoverIdx, dragY, dragTranslation, scrollY, scrollAtDragStart, colors, onDragStart, onDrop, onRemove,
}: {
  item: ReorderItem;
  index: number;
  count: number;
  /** Lit up for a moment, to show where the held item went. */
  held: boolean;
  draggingIdx: SharedValue<number>;
  hoverIdx: SharedValue<number>;
  dragY: SharedValue<number>;
  dragTranslation: SharedValue<number>;
  scrollY: SharedValue<number>;
  scrollAtDragStart: SharedValue<number>;
  colors: ColorsShape;
  onDragStart: () => void;
  onDrop: (from: number, to: number) => void;
  onRemove: () => void;
}) {
  const animStyle = useAnimatedStyle(() => {
    const d = draggingIdx.value;
    if (d === index) {
      return {
        transform: [{ translateY: dragY.value }, { scale: 1.02 }],
        zIndex: 10,
        shadowOpacity: 0.3,
      };
    }
    if (d === -1) return { transform: [{ translateY: 0 }, { scale: 1 }], zIndex: 0, shadowOpacity: 0 };
    // Rows between the dragged row's origin and its hover slot slide over to make room.
    const h = hoverIdx.value;
    let shift = 0;
    if (d < index && index <= h) shift = -ROW_H;
    else if (h <= index && index < d) shift = ROW_H;
    return { transform: [{ translateY: withTiming(shift, { duration: 140 }) }, { scale: 1 }], zIndex: 0, shadowOpacity: 0 };
  });

  const glow = useSharedValue(held ? 1 : 0);
  useEffect(() => { if (held) glow.value = withDelay(500, withTiming(0, { duration: 500 })); }, []);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));

  const pan = Gesture.Pan()
    .minDistance(0)
    .onStart(() => {
      draggingIdx.value = index;
      hoverIdx.value = index;
      dragY.value = 0;
      dragTranslation.value = 0;
      scrollAtDragStart.value = scrollY.value;
      runOnJS(onDragStart)();
    })
    .onUpdate((e) => {
      if (draggingIdx.value !== index) return;
      dragTranslation.value = e.translationY;
      placeDraggedRow(index, count, e.translationY, scrollY.value - scrollAtDragStart.value, dragY, hoverIdx);
    })
    .onFinalize(() => {
      if (draggingIdx.value !== index) return;
      runOnJS(onDrop)(index, hoverIdx.value);
    });

  return (
    <Animated.View
      style={[
        s.row,
        { backgroundColor: colors.background },
        { shadowColor: '#000', shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
        animStyle,
      ]}>
      {held && <Animated.View pointerEvents="none" style={[s.glow, { backgroundColor: colors.surface }, glowStyle]} />}
      <Text style={[s.rank, { color: colors.subtext }]}>{index + 1}</Text>
      {item.artworkUrl ? (
        <ExpoImage source={{ uri: item.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
      ) : (
        <View style={[s.art, s.fallback, { backgroundColor: item.color ?? colors.surface }]}>
          {item.color
            ? <Text style={s.fallbackText}>{item.title.charAt(0)}</Text>
            : <FontAwesome name="music" size={14} color={colors.subtext} />}
        </View>
      )}
      <View style={s.text}>
        <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{item.subtitle}</Text>
      </View>
      <Pressable onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${item.title}`} style={s.remove}>
        <FontAwesome name="minus-circle" size={22} color={dangerOn(colors.background, colors.isDark, colors.text)} />
      </Pressable>
      <GestureDetector gesture={pan}>
        <View style={s.handle} hitSlop={8}>
          <FontAwesome name="bars" size={18} color={colors.subtext} />
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * The editing side of a playlist's page, for albums and songs alike: drag to
 * reorder, minus to take out. It lies over the page, which keeps its place
 * underneath for when you're done.
 */
export default function PlaylistReorder({ items, header, from, colors, onReorder, onRemove, onDone }: {
  items: ReorderItem[];
  /** The playlist's hero, so the page looks the same as before editing. */
  header: ReactNode;
  from: ReorderFrom;
  colors: ColorsShape;
  /** The new order, as ids. */
  onReorder: (ids: string[]) => void;
  onRemove: (id: string) => void;
  onDone: () => void;
}) {
  const [scrollLock, setScrollLock] = useState(false);
  const draggingIdx = useSharedValue(-1);
  const hoverIdx    = useSharedValue(-1);
  const dragY       = useSharedValue(0);
  const dragTranslation   = useSharedValue(0);
  const scrollAtDragStart = useSharedValue(0);
  const itemCount         = useSharedValue(0);

  // Open with the held item still under the finger, or else on the part of the
  // list that was showing.
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [startY] = useState(() => {
    const barH = insets.top + PLAYLIST_BAR_H;
    const rowsTop = from.panelTop + ABOVE_ROWS;
    const at = from.held ? items.findIndex(x => x.id === from.held!.id) : -1;
    const past = from.y - from.listTop;
    let y = from.y;
    if (at >= 0) y = rowsTop + (at + 0.5) * ROW_H - (from.held!.pageY - barH);
    else if (past > 0 && from.listHeight > 0) y = from.listTop + (past / from.listHeight) * items.length * ROW_H;
    const end = rowsTop + items.length * ROW_H + PANEL_BOTTOM - (height - barH);
    return Math.max(0, Math.min(y, end));
  });

  const scrollRef  = useAnimatedRef<any>();
  const scrollY    = useSharedValue(startY);
  const viewportH  = useSharedValue(0);
  const contentH   = useSharedValue(0);
  const listTop    = useSharedValue(0); // within the panel
  const panelTop   = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    scrollY.value = e.contentOffset.y;
  });
  const autoScroll = useFrameCallback((frame) => {
    const d = draggingIdx.value;
    if (d < 0) return;
    // Where the finger holds the row on screen. Unclamped, unlike dragY, so
    // holding at the edge keeps scrolling past the list's ends to the very
    // top or bottom of the page.
    const rowTop = panelTop.value + listTop.value + d * ROW_H + dragTranslation.value - scrollAtDragStart.value;
    const rowBottom = rowTop + ROW_H;
    let depth = 0;
    if (rowTop < EDGE) depth = -(EDGE - rowTop) / EDGE;
    else if (rowBottom > viewportH.value - EDGE) depth = (rowBottom - (viewportH.value - EDGE)) / EDGE;
    if (depth === 0) return;
    depth = Math.max(-1, Math.min(1, depth));
    const dt = Math.min(frame.timeSincePreviousFrame ?? 16, 32);
    const maxScroll = Math.max(0, contentH.value - viewportH.value);
    const next = Math.max(0, Math.min(maxScroll, scrollY.value + depth * MAX_SCROLL_SPEED * dt));
    if (next === scrollY.value) return;
    // Set it here rather than waiting for the scroll event, so the row's
    // position below uses the offset this frame actually scrolled to.
    scrollY.value = next;
    scrollTo(scrollRef, 0, next, false);
    placeDraggedRow(d, itemCount.value, dragTranslation.value, next - scrollAtDragStart.value, dragY, hoverIdx);
  }, false);

  function handleDragStart() {
    setScrollLock(true);
    itemCount.value = items.length;
    autoScroll.setActive(true);
  }

  function handleDrop(at: number, to: number) {
    setScrollLock(false);
    autoScroll.setActive(false);
    if (at !== to) {
      const next = items.map(x => x.id);
      const [moved] = next.splice(at, 1);
      next.splice(to, 0, moved);
      onReorder(next);
    }
    draggingIdx.value = -1;
    hoverIdx.value = -1;
    dragY.value = 0;
  }

  // Android's back button finishes editing instead of leaving the playlist.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onDone(); return true; });
    return () => sub.remove();
  });

  // Nothing left to edit.
  const empty = items.length === 0;
  useEffect(() => { if (empty) onDone(); }, [empty]);

  return (
    <AnimatedScrollView
      ref={scrollRef}
      style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}
      contentOffset={{ x: 0, y: startY }}
      scrollEnabled={!scrollLock}
      onScroll={onScroll}
      scrollEventThrottle={16}
      onLayout={(e) => { viewportH.value = e.nativeEvent.layout.height; }}
      onContentSizeChange={(_w, h) => { contentH.value = h; }}
      showsVerticalScrollIndicator={false}>
      {header}
      <View
        style={[playlistPanel, s.panel, { backgroundColor: colors.background }]}
        onLayout={(e) => { panelTop.value = e.nativeEvent.layout.y; }}>
        <Text style={[s.hint, { color: colors.subtext }]}>
          Drag <FontAwesome name="bars" size={12} color={colors.subtext} /> to change the order. Tap <FontAwesome name="minus-circle" size={13} color={colors.subtext} /> to remove.
        </Text>
        <View
          style={{ height: items.length * ROW_H }}
          onLayout={(e) => { listTop.value = e.nativeEvent.layout.y; }}>
          {items.map((item, i) => (
            <ReorderRow
              key={item.id}
              item={item}
              index={i}
              count={items.length}
              held={item.id === from.held?.id}
              draggingIdx={draggingIdx}
              hoverIdx={hoverIdx}
              dragY={dragY}
              dragTranslation={dragTranslation}
              scrollY={scrollY}
              scrollAtDragStart={scrollAtDragStart}
              colors={colors}
              onDragStart={handleDragStart}
              onDrop={handleDrop}
              onRemove={() => onRemove(item.id)}
            />
          ))}
        </View>
      </View>
    </AnimatedScrollView>
  );
}

const s = StyleSheet.create({
  panel:  { paddingHorizontal: 16, paddingBottom: PANEL_BOTTOM },
  hint:   { fontSize: 13, paddingBottom: 14 },
  row:    { height: ROW_H, flexDirection: 'row', alignItems: 'center', gap: 12 },
  glow:   { position: 'absolute', top: 2, bottom: 2, left: -8, right: -4, borderRadius: 14 },
  rank:   { width: 26, fontSize: 15, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  art:    { width: 48, height: 48, borderRadius: 6 },
  fallback:     { alignItems: 'center', justifyContent: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.5)', fontWeight: '700', fontSize: 16 },
  text:   { flex: 1, gap: 2 },
  title:  { fontSize: 15, fontWeight: '600' },
  sub:    { fontSize: 13 },
  remove: { padding: 6 },
  handle: { width: 40, height: ROW_H, alignItems: 'center', justifyContent: 'center' },
});
