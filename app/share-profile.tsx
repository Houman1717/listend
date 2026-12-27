import { StyleSheet, View, Text, Pressable, Share, Platform, ScrollView } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { usePro } from '@/context/ProContext';
import { useAuth } from '@/context/AuthContext';
import { useProfileColors } from '@/hooks/useAppColors';
import { isAutoUsername } from '@/lib/userHandle';
import { accentHero } from '@/lib/coverColor';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { QRCode } from '@/components/QRCode';

// Your profile's colour, a QR code and the share sheet. Built only
// from core RN + JS so it ships over OTA. Copy link / save image need native
// modules (expo-clipboard, react-native-view-shot) and wait for the next build.

const CARD_INK = '#1A0F0A';
const QR_SIZE  = 220;
const AVATAR   = 88;
const CODE_PAD = 26;

function profileShareUrl(username: string) {
  return `https://listend.uk/u/${encodeURIComponent(username)}`;
}

export default function ShareProfileScreen() {
  const { isPro, proTheme } = usePro();
  // The coloured top of your profile, as a whole page.
  const hero = accentHero(useProfileColors());
  const router = useRouter();
  const { user } = useAuth();
  const { username = '', displayName = '', avatarUrl = '' } =
    useLocalSearchParams<{ username?: string; displayName?: string; avatarUrl?: string }>();

  const hasHandle = !!username && !isAutoUsername(username, user?.id);
  const url = hasHandle ? profileShareUrl(username) : '';
  const initial = (displayName || username || '?').charAt(0).toUpperCase();

  async function handleShare() {
    if (!url) return;
    try {
      await Share.share(
        Platform.OS === 'ios'
          ? { message: 'Find me on Listend', url }
          : { message: `Find me on Listend: ${url}` },
      );
    } catch {}
  }

  const header = (
    <Stack.Screen options={{
      title: 'Share profile',
      headerStyle: { backgroundColor: hero.bg },
      headerTintColor: hero.text,
      headerShadowVisible: false,
    }} />
  );

  if (!hasHandle) {
    return (
      <View style={[s.center, s.empty, { backgroundColor: hero.bg }]}>
        <CoverStatusBar cover={hero} />
        {header}
        <FontAwesome name="at" size={36} color={hero.text} />
        <Text style={[s.emptyTitle, { color: hero.text }]}>Pick a username first</Text>
        <Text style={[s.emptySub, { color: hero.subtext }]}>
          Your profile link and QR code use your username.
        </Text>
        <Pressable
          onPress={() => router.replace('/choose-username?mode=settings')}
          style={({ pressed }) => [s.button, { backgroundColor: hero.text, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.buttonText, { color: hero.bg }]}>Choose username</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: hero.bg }}
      contentContainerStyle={s.content}>
      <CoverStatusBar cover={hero} />
      {header}

      <ProRing theme={isPro ? proTheme : null} size={AVATAR} on={hero.bg}>
        {avatarUrl
          ? <ExpoImage source={{ uri: avatarUrl }} style={s.avatar} contentFit="cover" cachePolicy="disk" />
          : (
            <View style={[s.avatar, s.center, { backgroundColor: hero.text }]}>
              <Text style={[s.avatarInitial, { color: hero.bg }]}>{initial}</Text>
            </View>
          )}
      </ProRing>
      <View style={s.nameRow}>
        <Text style={[s.name, { color: hero.text }]} numberOfLines={1}>{displayName || `@${username}`}</Text>
        {isPro && <ProBadge color={hero.text} />}
      </View>
      {!!displayName && displayName !== `@${username}` && (
        <Text style={[s.handle, { color: hero.subtext }]} numberOfLines={1}>@{username}</Text>
      )}

      <View>
        {/* Always dark on white, so any camera can read it. */}
        <View style={s.code}>
          <QRCode value={url} size={QR_SIZE} color={CARD_INK} />
        </View>
        <Text style={[s.link, { color: hero.subtext }]} selectable>{url.replace('https://', '')}</Text>

        <Pressable
          onPress={handleShare}
          accessibilityRole="button"
          style={({ pressed }) => [s.button, { backgroundColor: hero.text, opacity: pressed ? 0.8 : 1 }]}>
          <Text style={[s.buttonText, { color: hero.bg }]}>Share profile</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  center:  { alignItems: 'center', justifyContent: 'center' },
  empty:   { flex: 1, paddingHorizontal: 32 },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 24, paddingTop: 24, paddingBottom: 40 },

  avatar:        { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  avatarInitial: { fontSize: 34, fontWeight: '800' },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 18 },
  name:    { fontSize: 28, fontWeight: '800', letterSpacing: -0.6, flexShrink: 1 },
  handle:  { fontSize: 14, fontWeight: '600', marginTop: 2 },

  code: { backgroundColor: '#FFFFFF', borderRadius: 28, padding: CODE_PAD, marginTop: 24 },
  link: { fontSize: 14, fontWeight: '600', marginTop: 16, textAlign: 'center' },

  button:     { alignItems: 'center', borderRadius: 26, paddingVertical: 16, paddingHorizontal: 32, marginTop: 24 },
  buttonText: { fontSize: 16, fontWeight: '700' },

  emptyTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, marginTop: 14 },
  emptySub:   { fontSize: 15, textAlign: 'center', marginTop: 6 },
});
