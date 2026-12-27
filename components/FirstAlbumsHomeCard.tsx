import { View, StyleSheet, useWindowDimensions } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';
import { HomeCard } from '@/components/HomeCard';
import { useAppColors } from '@/hooks/useAppColors';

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
export function FirstAlbumsHomeCard() {
  const app = useAppColors();
  const router = useRouter();
  const { width } = useWindowDimensions();
  // card has 16 margin + 18 padding each side
  const size = Math.floor((width - 68 - GAP * (SHELF.length - 1)) / SHELF.length);

  return (
    <HomeCard
      c={{ bg: app.solid, text: app.onSolid }}
      title="What have you been listening to?"
      sub="Your diary is empty. Tap the albums you've heard to log them, it takes a minute."
      action="Log your first album"
      below={
        <View style={s.shelf}>
          {SHELF.map((a, i) => (
            <View key={a.id} style={{ width: size, height: size }}>
              <ExpoImage source={{ uri: a.artworkUrl }} style={{ width: size, height: size, borderRadius: 9 }} contentFit="cover" />
              {i > 0 && <View style={s.dim} />}
              <View style={[s.mark, { backgroundColor: i === 0 ? app.onSolid : '#FFFFFF' }]}>
                <FontAwesome name={i === 0 ? 'check' : 'plus'} size={11} color={i === 0 ? app.solid : '#1A0F0A'} />
              </View>
            </View>
          ))}
        </View>
      }
      onPress={() => router.push('/first-albums?source=home_card')}
    />
  );
}

const s = StyleSheet.create({
  shelf: { flexDirection: 'row', gap: GAP, marginTop: 16 },
  dim:   { ...StyleSheet.absoluteFillObject, borderRadius: 9, backgroundColor: 'rgba(20,13,8,0.35)' },
  mark:  { position: 'absolute', right: 4, bottom: 4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
});
