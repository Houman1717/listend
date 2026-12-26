import { View, Text, Pressable, StyleSheet, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';
import { useAppStyles, useAppColors } from '@/hooks/useAppColors';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';
const GAP    = 8;

// In Rainbows, IGOR, The Dark Side of the Moon, Blonde, AM: known and bright.
const SHELF = ['1109714933', '1463409338', '1065973699', '1146195596', '663097964']
  .map(id => FIRST_ALBUMS.find(a => a.id === id)!)
  .filter(Boolean);

/**
 * Top-of-Home card for accounts that haven't logged an album yet. Opens the
 * same grid as the onboarding step. Home only renders it while the library is
 * empty, so it goes away by itself after the first log (no ✕ on purpose).
 *
 * A shelf of albums waiting to be logged: the first one already ticked, the
 * rest with a "+", so the card shows what the grid does before you open it.
 */
export function FirstAlbumsHomeCard({ colors }: {
  colors: { card: string; text: string; subtext: string };
}) {
  const app = useAppColors();
  const s = useAppStyles(sBase);
  const router = useRouter();
  const { width } = useWindowDimensions();
  // card has 16 margin + 16 padding each side
  const size = Math.floor((width - 64 - GAP * (SHELF.length - 1)) / SHELF.length);

  return (
    <Pressable
      onPress={() => router.push('/first-albums?source=home_card')}
      accessibilityRole="button"
      accessibilityLabel="Your diary is empty. Log your first album."
      style={({ pressed }) => [s.card, { backgroundColor: colors.card, borderColor: app.tint + '8C', opacity: pressed ? 0.9 : 1 }]}>
      <View style={s.topRow}>
        <View style={[s.badge, { backgroundColor: app.tint + '26' }]}>
          <FontAwesome name="book" size={13} color={app.tint} />
        </View>
        <Text style={[s.eyebrow, { color: colors.subtext }]}>YOUR DIARY IS EMPTY</Text>
      </View>

      <Text style={[s.title, { color: colors.text }]}>What have you been listening to?</Text>
      <Text style={[s.sub, { color: colors.subtext }]}>
        Tap the albums you've heard to log them. It takes a minute.
      </Text>

      <View style={s.shelf}>
        {SHELF.map((a, i) => (
          <View key={a.id} style={{ width: size, height: size }}>
            <ExpoImage
              source={{ uri: a.artworkUrl }}
              style={[s.cover, { width: size, height: size, borderColor: i === 0 ? app.tint : 'transparent' }]}
              contentFit="cover"
            />
            {i === 0 ? (
              <View style={s.tick}>
                <FontAwesome name="check" size={10} color={app.onTint} />
              </View>
            ) : (
              <View style={s.plusWrap}>
                <View style={s.plus}>
                  <FontAwesome name="plus" size={10} color="#fff" />
                </View>
              </View>
            )}
          </View>
        ))}
      </View>

      <View style={s.cta}>
        <Text style={s.ctaText}>Log your first album</Text>
        <FontAwesome name="arrow-right" size={12} color={app.onTint} />
      </View>
    </Pressable>
  );
}

const sBase = StyleSheet.create({
  card: {
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    padding: 16, borderRadius: 18,
    borderWidth: 1, borderColor: 'rgba(212,160,23,0.55)',
  },
  topRow:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(212,160,23,0.15)',
    alignItems: 'center', justifyContent: 'center',
  },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 1.3 },
  title:   { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, lineHeight: 25, marginTop: 10 },
  sub:     { fontSize: 13, lineHeight: 18, marginTop: 4 },
  shelf:   { flexDirection: 'row', gap: GAP, marginTop: 14 },
  cover:   { borderRadius: 6, borderWidth: 2 },
  tick: {
    position: 'absolute', top: -5, right: -5, width: 20, height: 20, borderRadius: 10,
    backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: '#fff',
  },
  plusWrap: {
    ...StyleSheet.absoluteFillObject, borderRadius: 6,
    backgroundColor: 'rgba(20,13,8,0.45)', alignItems: 'center', justifyContent: 'center',
  },
  plus: {
    width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center', justifyContent: 'center',
  },
  cta: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    height: 44, borderRadius: 22, backgroundColor: ACCENT, marginTop: 16,
  },
  ctaText: { color: INK, fontSize: 15, fontWeight: '800' },
});
