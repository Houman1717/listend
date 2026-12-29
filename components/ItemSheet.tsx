import { useEffect, type ReactNode } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withSpring, runOnJS, Easing } from 'react-native-reanimated';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { closeKeyboardOnTap } from '@/lib/keyboard';

export type SheetColors = { text: string; subtext: string; border: string; tint: string; surface: string };

/**
 * A sheet for doing something with one album or song: its cover and name at the
 * top, so it's clear what you're sending or adding. Swipe the top down to close.
 */
export function ItemSheet({ visible, title, item, colors, bg, full = false, below, children, onClose }: {
  visible: boolean;
  title: string;
  item: { title: string; artist: string; artworkUrl?: string | null };
  colors: SheetColors;
  bg: string;
  /** Fills the screen under the status bar: while searching, so the keyboard only covers the end of the list. */
  full?: boolean;
  /** Under the header, and also swipes. */
  below?: ReactNode;
  children: ReactNode;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  // The sheet slides itself, so the dimmed page behind it can fade instead of sliding along.
  const dragY = useSharedValue(height);
  useEffect(() => { dragY.value = withTiming(visible ? 0 : height, { duration: 260, easing: Easing.out(Easing.cubic) }); }, [visible]);
  function dismiss() {
    Keyboard.dismiss();
    onClose();
  }
  const swipeDown = Gesture.Pan()
    .activeOffsetY(8)
    .failOffsetX([-20, 20])
    .onUpdate(e => { dragY.value = Math.max(0, e.translationY); })
    .onEnd(e => {
      if (e.translationY > 120 || e.velocityY > 800) {
        dragY.value = withTiming(height, { duration: 200 }, done => { if (done) runOnJS(dismiss)(); });
      } else {
        dragY.value = withSpring(0, { damping: 20, stiffness: 220 });
      }
    });
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dismiss}>
      {/* A Modal is its own native root, so gestures inside it need their own root view. */}
      <GestureHandlerRootView style={s.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close" />
        <Animated.View {...closeKeyboardOnTap} style={[s.sheet, full ? s.full : s.resting, { backgroundColor: bg }, dragStyle]}>
          <GestureDetector gesture={swipeDown}>
            <View>
              <View style={[s.handle, { backgroundColor: colors.border }]} />
              <View style={s.head}>
                <View style={[s.cover, { backgroundColor: colors.surface }]}>
                  {!!item.artworkUrl && <ExpoImage source={{ uri: item.artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />}
                </View>
                <View style={s.words}>
                  <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{title}</Text>
                  <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{item.title} · {item.artist}</Text>
                </View>
                <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close" style={({ pressed }) => [s.close, { backgroundColor: colors.surface, opacity: pressed ? 0.6 : 1 }]}>
                  <FontAwesome name="times" size={15} color={colors.text} />
                </Pressable>
              </View>
              {below}
            </View>
          </GestureDetector>
          {children}
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const s = StyleSheet.create({
  // Dimmed, or the sheet disappears into a page card of the same colour.
  overlay: { flex: 1, justifyContent: 'flex-end', paddingTop: 60, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet:   { borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 10 },
  resting: { maxHeight: '80%' },
  full:    { flex: 1 },
  handle:  { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  head:    { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, marginBottom: 14 },
  cover:   { width: 54, height: 54, borderRadius: 12, overflow: 'hidden' },
  words:   { flex: 1, gap: 2 },
  title:   { fontSize: 21, fontWeight: '800', letterSpacing: -0.6 },
  sub:     { fontSize: 14, fontWeight: '500' },
  close:   { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
