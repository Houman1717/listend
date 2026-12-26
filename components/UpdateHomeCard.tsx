import { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Platform, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import * as Application from 'expo-application';
import { useAppColors } from '@/hooks/useAppColors';

const API_URL      = process.env.EXPO_PUBLIC_API_URL ?? '';
const DISMISS_KEY  = 'updateHomeCardDismissed'; // stores "<latest version>|<timestamp>"
const DISMISS_DAYS = 3;

const STORE_URL = Platform.OS === 'ios'
  ? 'https://apps.apple.com/app/id6768100093'
  : 'https://play.google.com/store/apps/details?id=com.houman.listend';

/** -1 / 0 / 1 for dotted numeric versions ("1.0.10" > "1.0.9"). */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/**
 * "Update available" card at the top of Home, styled like ProHomeCard.
 *
 * OTA updates only reach binaries with a matching runtimeVersion, so users who
 * never update from the store get stranded on old JS. The installed version
 * comes from the native binary (expo-application, already in every build) and
 * the latest from GET /app-version on the server, so a new store release only
 * needs a server bump — no OTA.
 *
 * Dismissal lasts a few days, and a newer release brings the card straight back.
 */
export function UpdateHomeCard({
  colors,
  onVisibleChange,
}: {
  colors: { card: string; border: string; text: string; subtext: string };
  onVisibleChange?: (visible: boolean) => void;
}) {
  const app = useAppColors();
  const [latest, setLatest] = useState<string | null>(null);

  useEffect(() => { onVisibleChange?.(latest !== null); }, [latest, onVisibleChange]);

  useEffect(() => {
    const installed = Application.nativeApplicationVersion;
    if (!installed || !API_URL || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
    let cancelled = false;

    Promise.all([
      fetch(`${API_URL}/app-version`).then(r => (r.ok ? r.json() : null)),
      AsyncStorage.getItem(DISMISS_KEY),
    ])
      .then(([data, rawDismissed]) => {
        if (cancelled) return;
        const newest: unknown = data?.[Platform.OS];
        if (typeof newest !== 'string' || compareVersions(installed, newest) >= 0) return;

        const [dismissedFor, at] = (rawDismissed ?? '').split('|');
        const recentlyDismissed =
          dismissedFor === newest && Date.now() - Number(at) < DISMISS_DAYS * 24 * 60 * 60 * 1000;
        if (!recentlyDismissed) setLatest(newest);
      })
      .catch(() => {}); // offline or server down — just don't show it
    return () => { cancelled = true; };
  }, []);

  if (!latest) return null;

  function dismiss() {
    AsyncStorage.setItem(DISMISS_KEY, `${latest}|${Date.now()}`).catch(() => {});
    setLatest(null);
  }

  const store = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

  return (
    <Pressable
      onPress={() => Linking.openURL(STORE_URL).catch(() => {})}
      style={({ pressed }) => [
        s.card,
        { backgroundColor: colors.card, borderColor: app.tint + '8C', opacity: pressed ? 0.85 : 1 },
      ]}>
      <View style={[s.iconWrap, { backgroundColor: app.tint + '24' }]}>
        <FontAwesome name="download" size={16} color={app.tint} />
      </View>

      <View style={{ flex: 1 }}>
        <Text style={[s.title, { color: colors.text }]}>Update available</Text>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={2}>
          Listend {latest} is out with new features and fixes. Tap to update on {store}.
        </Text>
      </View>

      <Pressable
        onPress={dismiss}
        hitSlop={12}
        style={({ pressed }) => [s.close, { opacity: pressed ? 0.5 : 1 }]}>
        <FontAwesome name="times" size={13} color={colors.subtext} />
      </Pressable>
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    padding: 14, borderRadius: 16,
  },
  iconWrap: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(212,160,23,0.14)',
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: 14.5, fontWeight: '700', letterSpacing: -0.2 },
  sub:   { fontSize: 12, lineHeight: 17, marginTop: 3 },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
