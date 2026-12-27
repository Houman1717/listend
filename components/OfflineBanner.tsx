import { useEffect, useRef } from 'react';
import { Text, View, StyleSheet, Animated } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppColors } from '@/hooks/useAppColors';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import { useBackendUnhealthy } from '@/lib/backendHealth';

// Two distinct failures the user needs told apart:
//   • the phone has no connection           → "No internet connection"
//   • the phone is fine, our backend isn't  → "showing saved data"
// The second used to be invisible: during the 2026-08-28 Supabase outage the
// device had full signal, so every screen rendered 0s and empty lists with no
// explanation — which reads as "all my data is gone". Saying it out loud is
// most of the fix.
export function OfflineBanner() {
  const isOnline = useNetworkStatus();
  const backendUnhealthy = useBackendUnhealthy();
  const { top } = useSafeAreaInsets();
  const BANNER_H = top + 50;
  const translateY = useRef(new Animated.Value(-BANNER_H)).current;

  const app = useAppColors();
  const offline = !isOnline;
  const visible = offline || backendUnhealthy;

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: visible ? 0 : -BANNER_H,
      useNativeDriver: true,
      tension: 80,
      friction: 10,
    }).start();
  }, [visible, BANNER_H]);

  return (
    <Animated.View pointerEvents="none" style={[s.banner, { paddingTop: top + 4, height: BANNER_H, transform: [{ translateY }] }]}>
      <View style={[s.pill, { backgroundColor: app.text }]} accessibilityLiveRegion="polite">
        <FontAwesome name={offline ? 'wifi' : 'exclamation-circle'} size={14} color={app.background} />
        <Text style={[s.text, { color: app.background }]} numberOfLines={1}>
          {offline ? 'No internet connection' : "Can't reach Listend, showing saved data"}
        </Text>
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  banner: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 999, alignItems: 'center', paddingHorizontal: 16 },
  pill:   { flexDirection: 'row', alignItems: 'center', gap: 9, height: 40, paddingHorizontal: 18, borderRadius: 20 },
  text:   { fontSize: 14, fontWeight: '700', letterSpacing: -0.2, flexShrink: 1 },
});
