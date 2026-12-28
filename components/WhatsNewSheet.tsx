import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Image as ExpoImage } from 'expo-image';
import { useIsFocused } from '@react-navigation/native';
import { useAuth } from '@/context/AuthContext';
import { useAppColors } from '@/hooks/useAppColors';
import { capture } from '@/lib/analytics';

// ── This update. For the next big one, change these and the pictures. ────────
const UPDATE = '1.1.0';
/** Anyone who joined after this never saw the old app, so nothing here is new to them. */
const RELEASED_AT = Date.parse('2026-12-28T12:00:00Z');
const NEWS = [
  { art: require('@/assets/images/whats-new/album.png'), title: 'Pages that match the music', text: 'Album pages take their colours from the cover.' },
  { art: require('@/assets/images/whats-new/half.png'),  title: 'Half ratings',               text: 'Stuck between an 8 and a 9? Give it an 8.5.' },
  { art: require('@/assets/images/whats-new/tag.png'),   title: 'Tag people in reviews',      text: "Type @ and their name, and they'll get a notification." },
  { art: require('@/assets/images/whats-new/flip.png'),  title: 'A new Flip a Record',        text: 'More streak levels, and a page for all your flips.' },
  { art: require('@/assets/images/whats-new/picks.png'), title: 'Albums picked for you',      text: 'Find them in Search.' },
];

const SEEN_KEY = 'whatsNewSeen'; // the last UPDATE shown on this phone

// Tapping the update notification shows it even if it's been seen
// (listend-server/updateAnnouncement.js → app/_layout.tsx). The tap can land
// before Home exists, so the request waits here until Home picks it up.
let requested = false;
const listeners = new Set<() => void>();
export function showWhatsNew() {
  requested = true;
  listeners.forEach(fn => fn());
}

/**
 * "Welcome to the new Listend": slides up over Home once after a big update.
 * `blocked` while Home has another sheet open; iOS can't stack two.
 */
export function WhatsNewSheet({ blocked }: { blocked: boolean }) {
  const { user } = useAuth();
  const focused = useIsFocused();
  const [visible, setVisible] = useState(false);
  const [asked, setAsked] = useState(0);

  useEffect(() => {
    const ask = () => setAsked(n => n + 1);
    listeners.add(ask);
    return () => { listeners.delete(ask); };
  }, []);

  const userId = user?.id;
  const joinedAt = user?.created_at;
  useEffect(() => {
    if (!userId || !focused || blocked) return;
    let cancelled = false;
    // A beat after Home is in front, so it doesn't land mid-transition.
    const timer = setTimeout(async () => {
      const tapped = requested;
      if (!tapped) {
        if (joinedAt && Date.parse(joinedAt) >= RELEASED_AT) return;
        // Can't tell whether it's been seen: leave it, rather than show it every time.
        const seen = await AsyncStorage.getItem(SEEN_KEY).catch(() => UPDATE);
        if (cancelled || seen === UPDATE) return;
      }
      requested = false;
      AsyncStorage.setItem(SEEN_KEY, UPDATE).catch(() => {});
      capture('whats_new_shown', { update: UPDATE, from: tapped ? 'notification' : 'home' });
      setVisible(true);
    }, 900);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [userId, joinedAt, focused, blocked, asked]);

  const close = () => setVisible(false);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      {/* Its own provider: a Modal is a separate view tree, so insets are 0 without one */}
      <SafeAreaProvider>
        <Sheet onClose={close} />
      </SafeAreaProvider>
    </Modal>
  );
}

function Sheet({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const app = useAppColors();
  return (
    <View style={[s.backdrop, { paddingTop: insets.top + 12 }]}>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { backgroundColor: app.background }]}>
        <View style={{ backgroundColor: app.solid }}>
          <Text style={[s.title, { color: app.onSolid }]} accessibilityRole="header">
            Welcome to the{'\n'}
            <Text style={{ color: app.themed ? app.onSolid : '#FFFFFF' }}>new Listend.</Text>
          </Text>
          <View style={s.hero}>
            <ExpoImage source={require('@/assets/images/whats-new/hero.png')} style={s.heroImage} contentFit="cover" accessible={false} />
          </View>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close"
            style={({ pressed }) => [s.close, { backgroundColor: app.onSolid, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name="times" size={14} color={app.solid} />
          </Pressable>
        </View>

        {/* Scrolls only where it has to: small phones, large text. */}
        <ScrollView style={s.scroll} contentContainerStyle={s.list} bounces={false} showsVerticalScrollIndicator={false}>
          {NEWS.map(n => (
            <View key={n.title} style={s.row} accessible accessibilityLabel={`${n.title}. ${n.text}`}>
              <ExpoImage source={n.art} style={s.art} />
              <View style={s.words}>
                <Text style={[s.rowTitle, { color: app.text }]}>{n.title}</Text>
                <Text style={[s.rowText, { color: app.subtext }]}>{n.text}</Text>
              </View>
            </View>
          ))}
        </ScrollView>

        <Pressable onPress={onClose} accessibilityRole="button"
          style={({ pressed }) => [s.cta, { backgroundColor: app.text, marginBottom: insets.bottom + 14, opacity: pressed ? 0.85 : 1 }]}>
          <Text style={[s.ctaText, { color: app.background }]}>Take a look</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop:  { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet:     { width: '100%', maxWidth: 560, maxHeight: '100%', alignSelf: 'center', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  title:     { fontSize: 31, lineHeight: 34, fontWeight: '800', letterSpacing: -1.2, paddingHorizontal: 22, paddingTop: 22, paddingRight: 64 },
  // The picture is 640:380; the sheet covers its bottom third.
  hero:      { width: '100%', aspectRatio: 640 / 260, overflow: 'hidden' },
  heroImage: { width: '100%', aspectRatio: 640 / 380 },
  close:     { position: 'absolute', top: 18, right: 18, width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  scroll:    { flexGrow: 0, flexShrink: 1 },
  list:      { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 6, gap: 14 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 14 },
  art:       { width: 62, height: 62, borderRadius: 15 },
  words:     { flex: 1 },
  rowTitle:  { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  rowText:   { fontSize: 14, lineHeight: 19, fontWeight: '500', marginTop: 2 },
  cta:       { marginHorizontal: 20, marginTop: 12, borderRadius: 26, paddingVertical: 16, alignItems: 'center' },
  ctaText:   { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
});
