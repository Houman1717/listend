import { useEffect } from 'react';
import { View, Text, Pressable, Image, StyleSheet } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { CoverWall } from '@/components/CoverWall';
import { capture } from '@/lib/analytics';

const ACCENT = '#D4A017';
const LOGO   = 76;

const POINTS = [
  { icon: 'book',    title: 'Log, rate and review',  sub: 'Keep every album you hear in one place.' },
  { icon: 'compass', title: 'Discover new albums',   sub: 'Charts, genres, decades and hidden gems.' },
  { icon: 'trophy',  title: 'Show off your Top 5',   sub: 'Your favourite albums, songs and artists.' },
  { icon: 'users',   title: 'Follow your friends',   sub: "See what they're listening to." },
] as const;

/**
 * First screen for anyone opening the app signed out: what Listend is, in one
 * glance, then sign up. AuthGate (app/_layout.tsx) sends people here on launch;
 * signing out goes to /login instead.
 */
export default function WelcomeScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];
  const router      = useRouter();
  const insets      = useSafeAreaInsets();
  const focused     = useIsFocused();

  useEffect(() => { capture('welcome_shown'); }, []);

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      {/* This screen stays mounted under sign-up, which needs its own status bar. */}
      {focused && <StatusBar style="light" />}

      {/* Takes whatever height the text below leaves over */}
      <View style={s.hero}><CoverWall /></View>

      <View style={s.body}>
        <Image
          source={require('@/assets/images/listend-logo.png')}
          style={[s.logo, { borderColor: colors.background }]}
        />
        <Text maxFontSizeMultiplier={1.2} style={[s.title, { color: colors.text }]}>Your music diary</Text>

        <View style={s.points}>
          {POINTS.map(p => (
            <View key={p.icon} style={s.point}>
              <View style={s.iconWrap}>
                <FontAwesome name={p.icon} size={16} color={ACCENT} />
              </View>
              <View style={{ flex: 1 }}>
                <Text maxFontSizeMultiplier={1.2} style={[s.pointTitle, { color: colors.text }]}>{p.title}</Text>
                <Text maxFontSizeMultiplier={1.2} style={[s.pointSub, { color: colors.subtext }]}>{p.sub}</Text>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Pressable
          onPress={() => { capture('welcome_get_started'); router.push('/signup'); }}
          accessibilityRole="button"
          style={({ pressed }) => [s.btn, { opacity: pressed ? 0.85 : 1 }]}>
          <Text style={s.btnText}>Get started</Text>
        </Pressable>
        <Pressable
          onPress={() => router.push('/login')}
          accessibilityRole="button"
          style={({ pressed }) => [s.signIn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[s.signInText, { color: colors.subtext }]}>I already have an account</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root:   { flex: 1 },
  hero:   { flex: 1 },
  body:   { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 24 },
  // Sits half over the covers
  logo:   { width: LOGO, height: LOGO, borderRadius: 20, borderWidth: 4, marginTop: -LOGO / 2 },
  title:  { fontSize: 34, fontWeight: '800', letterSpacing: -1, marginTop: 10 },
  points: { gap: 13, marginTop: 18 },
  point:  { flexDirection: 'row', alignItems: 'center', gap: 13 },
  iconWrap: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(212,160,23,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  pointTitle: { fontSize: 15, fontWeight: '700', letterSpacing: -0.2 },
  pointSub:   { fontSize: 13, lineHeight: 18, marginTop: 1 },
  footer:     { width: '100%', maxWidth: 520, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 22 },
  btn:        { height: 50, borderRadius: 25, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  btnText:    { color: '#1A0F0A', fontSize: 16, fontWeight: '700' },
  signIn:     { height: 46, alignItems: 'center', justifyContent: 'center' },
  signInText: { fontSize: 15, fontWeight: '600' },
});
