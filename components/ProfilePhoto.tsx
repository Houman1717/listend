import { useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

/**
 * A profile picture that opens big when pressed: it grows out of its place on
 * the page, and goes back there when the screen is pressed. Nothing to open
 * without a picture.
 */
export function ProfilePhoto({ uri, name, children }: { uri: string | null | undefined; name: string; children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const small = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState({ x: 0, y: 0, scale: 0.3 });
  const progress = useSharedValue(0);

  const size = Math.min(width - 40, height * 0.6, 460);

  function show() {
    small.current?.measureInWindow((x, y, w, h) => {
      setFrom({ x: x + w / 2 - width / 2, y: y + h / 2 - height / 2, scale: w / size });
      progress.value = 0;
      setOpen(true);
    });
  }
  function hide() {
    progress.value = withTiming(0, { duration: 180 }, done => { if (done) runOnJS(setOpen)(false); });
  }

  const backdrop = useAnimatedStyle(() => ({ opacity: progress.value }));
  const photo = useAnimatedStyle(() => ({
    transform: [
      { translateX: interpolate(progress.value, [0, 1], [from.x, 0]) },
      { translateY: interpolate(progress.value, [0, 1], [from.y, 0]) },
      { scale: interpolate(progress.value, [0, 1], [from.scale, 1]) },
    ],
  }));

  if (!uri) return <>{children}</>;

  return (
    <>
      <Pressable
        ref={small}
        onPress={show}
        accessibilityRole="imagebutton"
        accessibilityLabel={`${name}'s profile picture`}
        accessibilityHint="Opens it bigger">
        {children}
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onShow={() => { progress.value = withTiming(1, { duration: 220 }); }}
        onRequestClose={hide}>
        <Pressable style={s.fill} onPress={hide} accessibilityRole="button" accessibilityLabel="Close picture">
          <Animated.View style={[StyleSheet.absoluteFill, s.backdrop, backdrop]} />
          <Animated.View style={photo}>
            <ExpoImage source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="disk" />
          </Animated.View>
        </Pressable>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  fill:     { flex: 1, alignItems: 'center', justifyContent: 'center' },
  backdrop: { backgroundColor: 'rgba(0,0,0,0.88)' },
});
