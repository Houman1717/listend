import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { holdPan } from '@/lib/holdPan';
import Top5EmptySlot from '@/components/Top5EmptySlot';
import { cleanSongTitle, songRow } from '@/components/TopSongsCredits';
import type { TopSong } from '@/context/AlbumsContext';
import type { ColorsShape } from '@/constants/Colors';

type Slot = TopSong | null;

// The same tracklist you see when viewing, with a remove button and a grip on
// each row, so Edit never swaps the song names for a line of covers.
export default function TopSongsEditor({ songs, colors, canAdd, onReorder, onRemove, onAdd, onDragActive }: {
  songs: Slot[];
  colors: ColorsShape;
  /** Off until the saved list is read. */
  canAdd: boolean;
  onReorder: (songs: Slot[]) => void;
  onRemove: (song: TopSong) => void;
  onAdd: (index: number) => void;
  /** The page must not scroll while a row is held. */
  onDragActive: (active: boolean) => void;
}) {
  const [order, setOrder] = useState<Slot[]>(songs);
  const [from, setFrom] = useState(-1);
  const [to, setTo] = useState(-1);
  const drag = useRef({ from: -1, to: -1 });
  const heights = useRef<number[]>([]);   // titles can wrap, so rows differ
  const dragY = useSharedValue(0);

  useEffect(() => { setOrder(songs); }, [songs]);

  function target(start: number, dy: number) {
    let y = 0;
    const mids = order.map((_, i) => { const h = heights.current[i] ?? 0; const mid = y + h / 2; y += h; return mid; });
    const centre = mids[start] + dy;
    return mids.filter((mid, i) => i !== start && mid < centre).length;
  }

  function start(index: number) {
    drag.current = { from: index, to: index };
    dragY.value = 0;
    setFrom(index);
    setTo(index);
    onDragActive(true);
  }

  function move(dy: number) {
    if (drag.current.from < 0) return;
    dragY.value = dy;
    const next = target(drag.current.from, dy);
    if (next !== drag.current.to) { drag.current.to = next; setTo(next); }
  }

  function end(success: boolean) {
    const { from: a, to: b } = drag.current;
    if (a < 0) return;
    drag.current = { from: -1, to: -1 };
    setFrom(-1);
    setTo(-1);
    onDragActive(false);
    if (!success || a === b) return;
    const next = [...order];
    const [moved] = next.splice(a, 1);
    next.splice(b, 0, moved);
    setOrder(next);
    onReorder(next);
  }

  const nextOpen = order.findIndex(song => !song);

  // Rows between the old and new spot step aside by the held row's height.
  function shiftOf(i: number) {
    if (from < 0 || i === from) return 0;
    const h = heights.current[from] ?? 0;
    if (i > from && i <= to) return -h;
    if (i < from && i >= to) return h;
    return 0;
  }

  return (
    <View>
      {order.map((song, i) => song ? (
        <SongRow
          key={`${song.id}:${order.slice(0, i).filter(o => o?.id === song.id).length}`}
          song={song}
          colors={colors}
          held={from === i}
          dragging={from >= 0}
          shift={shiftOf(i)}
          dragY={dragY}
          onHeight={h => { heights.current[i] = h; }}
          onStart={() => start(i)}
          onMove={move}
          onEnd={end}
          onRemove={() => onRemove(song)}
        />
      ) : (
        <Shifting key={`empty:${i}`} shift={shiftOf(i)} dragging={from >= 0} onHeight={h => { heights.current[i] = h; }}>
          <Pressable
            onPress={() => onAdd(i)}
            disabled={!canAdd}
            accessibilityRole="button"
            accessibilityLabel={`Add number ${i + 1}`}
            style={({ pressed }) => [songRow.row, pressed && { opacity: 0.6 }]}>
            <Top5EmptySlot place={i + 1} next={canAdd && i === nextOpen} size={38} radius={5} colors={colors} />
            {canAdd && i === nextOpen && <Text style={[songRow.title, { color: colors.subtext }]}>Add a song</Text>}
          </Pressable>
        </Shifting>
      ))}
    </View>
  );
}

function Shifting({ shift, dragging, onHeight, children }: {
  shift: number; dragging: boolean; onHeight: (h: number) => void; children: React.ReactNode;
}) {
  // Straight to 0 on drop: the list is re-ordered in the same moment.
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: dragging ? withTiming(shift, { duration: 150 }) : 0 }],
  }), [shift, dragging]);
  return <Animated.View style={style} onLayout={e => onHeight(e.nativeEvent.layout.height)}>{children}</Animated.View>;
}

function SongRow({ song, colors, held, dragging, shift, dragY, onHeight, onStart, onMove, onEnd, onRemove }: {
  song: TopSong;
  colors: ColorsShape;
  held: boolean;
  dragging: boolean;
  shift: number;
  dragY: SharedValue<number>;
  onHeight: (h: number) => void;
  onStart: () => void;
  onMove: (dy: number) => void;
  onEnd: (success: boolean) => void;
  onRemove: () => void;
}) {
  const style = useAnimatedStyle(() => (held
    ? { transform: [{ translateY: dragY.value }, { scale: withTiming(1.03, { duration: 120 }) }], zIndex: 10 }
    : { transform: [{ translateY: dragging ? withTiming(shift, { duration: 150 }) : 0 }, { scale: 1 }], zIndex: 0 }
  ), [held, dragging, shift]);

  const wire = (g: ReturnType<typeof Gesture.Pan>) => g
    .runOnJS(true)
    .onStart(onStart)
    .onUpdate(e => onMove(e.translationY))
    .onEnd((_e, success) => onEnd(success));
  // Hold anywhere on the row, or pull the grip straight away.
  const holdRow = wire(holdPan(250));
  const pullGrip = wire(Gesture.Pan().minDistance(2)).blocksExternalGesture(holdRow);
  const name = cleanSongTitle(song.title);

  return (
    <GestureDetector gesture={holdRow}>
      <Animated.View style={style} onLayout={e => onHeight(e.nativeEvent.layout.height)}>
        <View style={[songRow.row, s.row, held && { backgroundColor: colors.card }]}>
          {song.artworkUrl ? (
            <ExpoImage source={{ uri: song.artworkUrl }} style={songRow.thumb} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={[songRow.thumb, { backgroundColor: colors.card }]} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={[songRow.title, { color: colors.text }]}>{name}</Text>
            {!!song.artist && <Text style={[songRow.artist, { color: colors.subtext }]}>{song.artist}</Text>}
          </View>
          <Pressable
            onPress={onRemove}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${name}`}
            style={({ pressed }) => [s.icon, { opacity: pressed ? 0.5 : 1 }]}>
            <FontAwesome name="times" size={16} color={colors.subtext} />
          </Pressable>
          <GestureDetector gesture={pullGrip}>
            <View style={s.icon} accessibilityLabel={`Move ${name}`}>
              <FontAwesome name="bars" size={16} color={colors.subtext} />
            </View>
          </GestureDetector>
        </View>
      </Animated.View>
    </GestureDetector>
  );
}

const s = StyleSheet.create({
  // Bleeds 8 each side so the held row's background clears the cover without moving it.
  row:  { marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 12 },
  icon: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
});
