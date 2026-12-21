import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';

const ACCENT = '#D4A017';
const DARK   = '#140D08';
const CREAM  = '#F5E6C8';
const COVER  = 70;

// In Rainbows, The Dark Side of the Moon, IGOR: known, and bright on dark.
const COVERS = ['1109714933', '1065973699', '1463409338']
  .map(id => FIRST_ALBUMS.find(a => a.id === id)!)
  .filter(Boolean);

/**
 * Top-of-Home card for accounts that haven't logged an album yet. Opens the
 * same grid as the onboarding step. Home only renders it while the library is
 * empty, so it goes away by itself after the first log (no ✕ on purpose).
 * Same dark Listend look as the Year in Review card so it stands out on Home.
 */
export function FirstAlbumsHomeCard() {
  const router = useRouter();

  // A hand of records: middle one on top with a record sliding out of the
  // sleeve and the gold "logged" tick, the outer two tilted out.
  const fan = [
    { i: 0, rotate: '-13deg', left: 0,  top: 26, z: 1 },
    { i: 2, rotate: '13deg',  left: 66, top: 26, z: 1 },
    { i: 1, rotate: '0deg',   left: 33, top: 10, z: 3 },
  ];

  return (
    <Pressable
      onPress={() => router.push('/first-albums?source=home_card')}
      accessibilityRole="button"
      accessibilityLabel="Start your diary. Log your first album."
      style={({ pressed }) => [s.card, { opacity: pressed ? 0.92 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }]}>
      <View style={s.glow} />

      <View style={{ flex: 1, zIndex: 4 }}>
        <Text style={s.eyebrow}>START YOUR DIARY</Text>
        <Text style={s.title}>Log your{'\n'}first album</Text>
        <Text style={s.sub}>Tap the ones you've heard. Rate them out of 10 if you like.</Text>
        <View style={s.cta}>
          <Text style={s.ctaText}>Pick albums</Text>
          <FontAwesome name="arrow-right" size={11} color={DARK} />
        </View>
      </View>

      <View style={s.fan}>
        {/* The record peeking out of the front sleeve */}
        <View style={s.vinyl}>
          <View style={[s.groove, { width: 58, height: 58, borderRadius: 29 }]} />
          <View style={[s.groove, { width: 44, height: 44, borderRadius: 22 }]} />
          <View style={s.label}><View style={s.hole} /></View>
        </View>

        {fan.map(f => COVERS[f.i] ? (
          <View key={f.i} style={[s.cover, { left: f.left, top: f.top, zIndex: f.z, transform: [{ rotate: f.rotate }] }]}>
            <ExpoImage source={{ uri: COVERS[f.i].artworkUrl }} style={s.img} contentFit="cover" />
          </View>
        ) : null)}

        <View style={s.tick}>
          <FontAwesome name="check" size={12} color={DARK} />
        </View>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  // Always dark, in light mode too: it should jump off Home.
  card: {
    flexDirection: 'row', alignItems: 'center',
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    paddingVertical: 20, paddingLeft: 20, paddingRight: 10,
    borderRadius: 20, backgroundColor: DARK, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(212,160,23,0.45)',
  },
  // Soft gold disc behind the records, like a spotlight.
  glow: {
    position: 'absolute', right: -50, top: -40, width: 210, height: 210, borderRadius: 105,
    backgroundColor: ACCENT, opacity: 0.14,
  },
  eyebrow: { color: ACCENT, fontSize: 11, fontWeight: '800', letterSpacing: 1.6 },
  title:   { color: CREAM, fontSize: 27, fontWeight: '900', letterSpacing: -0.8, lineHeight: 30, marginTop: 6 },
  sub:     { color: 'rgba(245,230,200,0.72)', fontSize: 12.5, lineHeight: 17, marginTop: 6, paddingRight: 8 },
  cta: {
    flexDirection: 'row', alignItems: 'center', gap: 7, alignSelf: 'flex-start',
    backgroundColor: ACCENT, borderRadius: 18, paddingHorizontal: 15, paddingVertical: 8, marginTop: 14,
  },
  ctaText: { color: DARK, fontSize: 13.5, fontWeight: '800' },

  fan:   { width: 140, height: 122 },
  cover: {
    position: 'absolute', width: COVER, height: COVER, borderRadius: 6, overflow: 'hidden',
    backgroundColor: '#2E2018', borderWidth: 1.5, borderColor: DARK,
    shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 6,
  },
  img: { width: '100%', height: '100%' },
  vinyl: {
    position: 'absolute', left: 62, top: -6, zIndex: 2,
    width: 70, height: 70, borderRadius: 35, backgroundColor: '#22170F',
    borderWidth: 1.5, borderColor: 'rgba(245,230,200,0.28)',
    alignItems: 'center', justifyContent: 'center',
  },
  groove: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(245,230,200,0.2)' },
  label:  { width: 24, height: 24, borderRadius: 12, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  hole:   { width: 4, height: 4, borderRadius: 2, backgroundColor: DARK },
  tick: {
    position: 'absolute', left: 33 + COVER - 16, top: 10 + COVER - 16, zIndex: 5,
    width: 26, height: 26, borderRadius: 13, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: DARK,
  },
});
