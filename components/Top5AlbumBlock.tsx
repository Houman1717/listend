import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { holdPan } from '@/lib/holdPan';
import Top5EmptySlot from '@/components/Top5EmptySlot';
import { textOn } from '@/lib/coverColor';
import { TOP5_LEAD, top5Frame, top5Size, top5SlotAt } from '@/lib/top5Layout';
import type { ColorsShape } from '@/constants/Colors';

type Item = { id: string; artworkUrl?: string; title: string } | null;

const SETTLE = { duration: 180 };

/** Own Top 5 Albums. Editing keeps the same layout: a cover dragged onto the big spot grows into number 1. */
export default function Top5AlbumBlock({ items, editMode, canAdd, onReorder, onRemove, onPress, onDragActive, colors }: {
  items: Item[];
  editMode: boolean;
  /** Off until the saved Top 5 is read, or a pick could overwrite one that hasn't shown up yet. */
  canAdd: boolean;
  /** The old spot of what now sits in each spot. */
  onReorder: (spots: number[]) => void;
  onRemove: (index: number) => void;
  onPress: (index: number) => void;
  /** The page must not scroll while a cover is held. */
  onDragActive: (active: boolean) => void;
  colors: ColorsShape;
}) {
  const [order, setOrder] = useState<Item[]>(items);
  const [held, setHeld] = useState<{ from: number; to: number } | null>(null);
  const drag = useRef<{ from: number; to: number } | null>(null);

  useEffect(() => { setOrder(items); }, [JSON.stringify(items)]);

  function start(index: number) {
    drag.current = { from: index, to: index };
    setHeld(drag.current);
    onDragActive(true);
  }

  function move(x: number, y: number) {
    if (!drag.current) return;
    const to = top5SlotAt(x, y);
    if (to === drag.current.to) return;
    drag.current = { ...drag.current, to };
    setHeld(drag.current);
  }

  function end(success: boolean) {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    setHeld(null);
    onDragActive(false);
    if (!success || d.from === d.to) return;
    const spots = [0, 1, 2, 3, 4];
    [0, 1, 2, 3, 4].forEach(i => { spots[slotOf(i, d)] = i; });
    setOrder(prev => spots.map(i => prev[i] ?? null));
    onReorder(spots);
  }

  // The rest step along by one to make room for the held cover; an open spot just swaps with it.
  function slotOf(i: number, d = held) {
    if (!d) return i;
    if (i === d.from) return d.to;
    if (!order[d.to]) return i === d.to ? d.from : i;
    if (i > d.from && i <= d.to) return i - 1;
    if (i < d.from && i >= d.to) return i + 1;
    return i;
  }

  const nextOpen = order.findIndex(x => !x);
  let empties = 0;

  return (
    <View style={{ height: TOP5_LEAD }}>
      {order.map((item, i) => (
        <Tile
          key={item ? item.id : `empty:${empties++}`}
          item={item}
          slot={slotOf(i)}
          held={held?.from === i}
          next={i === nextOpen && canAdd}
          editMode={editMode}
          canAdd={canAdd}
          onStart={() => start(i)}
          onMove={move}
          onEnd={end}
          onPress={() => onPress(i)}
          onRemove={() => onRemove(i)}
          colors={colors}
        />
      ))}
    </View>
  );
}

function Tile({ item, slot, held, next, editMode, canAdd, onStart, onMove, onEnd, onPress, onRemove, colors }: {
  item: Item;
  /** Where it sits now, 0 to 4, counting the held cover as already dropped. */
  slot: number;
  held: boolean;
  next: boolean;
  editMode: boolean;
  canAdd: boolean;
  onStart: () => void;
  onMove: (x: number, y: number) => void;
  onEnd: (success: boolean) => void;
  onPress: () => void;
  onRemove: () => void;
  colors: ColorsShape;
}) {
  const frame = top5Frame(slot);
  const left  = useSharedValue<number>(frame.left);
  const top   = useSharedValue<number>(frame.top);
  const size  = useSharedValue(top5Size(slot));
  const z     = useSharedValue(0);
  // While held: the finger, and the point of the cover it grabbed (0 to 1), so
  // the cover stays under the finger as it changes size.
  const free  = useSharedValue(false);
  const px    = useSharedValue(0);
  const py    = useSharedValue(0);
  const grabX = useSharedValue(0);
  const grabY = useSharedValue(0);
  const origin = useRef({ x: 0, y: 0 });

  useEffect(() => {
    size.value = withTiming(top5Size(slot), SETTLE);
    if (held) return;
    left.value = withTiming(top5Frame(slot).left, SETTLE);
    top.value  = withTiming(top5Frame(slot).top, SETTLE);
  }, [slot, held]);

  const style = useAnimatedStyle(() => ({
    left:   free.value ? px.value - grabX.value * size.value : left.value,
    top:    free.value ? py.value - grabY.value * size.value : top.value,
    width:  size.value,
    height: size.value,
    zIndex: z.value,
  }));

  const wire = (g: ReturnType<typeof Gesture.Pan>) => g
    .enabled(editMode && !!item)
    .runOnJS(true)
    .onStart(e => {
      const f = top5Frame(slot);
      const width = top5Size(slot);
      const x = e.x - e.translationX;
      const y = e.y - e.translationY;
      origin.current = { x: f.left + x, y: f.top + y };
      grabX.value = x / width;
      grabY.value = y / width;
      px.value = origin.current.x + e.translationX;
      py.value = origin.current.y + e.translationY;
      free.value = true;
      z.value = 10;
      onStart();
    })
    .onUpdate(e => {
      const x = origin.current.x + e.translationX;
      const y = origin.current.y + e.translationY;
      px.value = x;
      py.value = y;
      onMove(x, y);
    })
    .onEnd((e, success) => {
      // Let go from where it is; the effect above slides it into its spot.
      left.value = origin.current.x + e.translationX - grabX.value * size.value;
      top.value  = origin.current.y + e.translationY - grabY.value * size.value;
      free.value = false;
      z.value = withDelay(SETTLE.duration, withTiming(0, { duration: 0 }));
      onEnd(success);
    });
  // Sideways drags at once, since the page only scrolls up and down; a short hold lets it go any way.
  const gesture = Gesture.Race(
    wire(Gesture.Pan().activeOffsetX([-6, 6]).failOffsetY([-12, 12])),
    wire(holdPan(180)),
  );

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={[s.tile, style]}>
        {!item ? (
          <Pressable
            onPress={onPress}
            disabled={!canAdd}
            accessibilityRole="button"
            accessibilityLabel={`Add number ${slot + 1}`}
            style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
            <Top5EmptySlot place={slot + 1} next={next} size={top5Size(slot)} radius={6} colors={colors} />
          </Pressable>
        ) : (
          <>
            <Pressable
              onPress={onPress}
              disabled={editMode}
              style={({ pressed }) => [s.cover, { backgroundColor: colors.card }, pressed && { opacity: 0.7 }]}>
              {item.artworkUrl ? (
                <ExpoImage source={{ uri: item.artworkUrl }} style={s.fill} contentFit="cover" cachePolicy="disk" />
              ) : (
                <Text style={[s.initial, { color: colors.subtext }]}>{item.title.charAt(0)}</Text>
              )}
            </Pressable>
            {editMode && (
              <>
                <View pointerEvents="none" style={[s.number, { backgroundColor: colors.tint }]}>
                  <Text style={{ color: textOn(colors.tint), fontSize: 12, fontWeight: '800' }}>{slot + 1}</Text>
                </View>
                <Pressable
                  onPress={onRemove}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${item.title}`}
                  style={s.remove}>
                  <FontAwesome name="times" size={11} color="#fff" />
                </Pressable>
              </>
            )}
          </>
        )}
      </Animated.View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  tile:    { position: 'absolute' },
  cover:   { flex: 1, borderRadius: 6, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fill:    { width: '100%', height: '100%' },
  initial: { fontSize: 22, fontWeight: '700' },
  number:  { position: 'absolute', left: 0, bottom: 0, width: 24, height: 23, alignItems: 'center', justifyContent: 'center', borderBottomLeftRadius: 6, borderTopRightRadius: 8 },
  remove:  { position: 'absolute', top: 4, right: 4, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)' },
});
