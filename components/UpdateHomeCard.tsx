import { useEffect, useState } from 'react';
import { Platform, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image as ExpoImage } from 'expo-image';
import * as Application from 'expo-application';
import { HomeCard } from '@/components/HomeCard';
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
 * "Update available" card at the top of Home.
 *
 * OTA updates only reach binaries with a matching runtimeVersion, so users who
 * never update from the store get stranded on old JS. The installed version
 * comes from the native binary (expo-application, already in every build) and
 * the latest from GET /app-version on the server, so a new store release only
 * needs a server bump — no OTA.
 *
 * Dismissal lasts a few days, and a newer release brings the card straight back.
 */
export function UpdateHomeCard({ onVisibleChange }: {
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
        // Builds from this one on get everything in `newest` over the air, so
        // there's nothing in the store for them.
        if (typeof data?.sameFrom === 'string' && compareVersions(installed, data.sameFrom) >= 0) return;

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
    <HomeCard
      c={{ bg: app.solid, text: app.onSolid }}
      title="There's a new Listend"
      sub={`Version ${latest} is on ${store}, with new features and fixes.`}
      action="Update"
      icon="arrow-down"
      art={<ExpoImage source={require('@/assets/images/icon.png')} style={{ width: 88, height: 88, borderRadius: 21, marginRight: 14 }} />}
      onPress={() => Linking.openURL(STORE_URL).catch(() => {})}
      onDismiss={dismiss}
    />
  );
}
