import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { FIRST_ALBUMS } from '@/constants/FirstAlbums';

const ACCENT = '#D4A017';
const COVERS = FIRST_ALBUMS.slice(0, 3);

/**
 * Top-of-Home card for accounts that haven't logged an album yet. Opens the
 * same grid as the onboarding step. Home only renders it while the library is
 * empty, so it goes away by itself after the first log (no ✕ on purpose).
 */
export function FirstAlbumsHomeCard({ colors }: {
  colors: { card: string; text: string; subtext: string };
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push('/first-albums?source=home_card')}
      style={({ pressed }) => [
        s.card,
        { backgroundColor: colors.card, borderColor: ACCENT, opacity: pressed ? 0.85 : 1 },
      ]}>
      <View style={s.covers}>
        {COVERS.map((a, i) => (
          <ExpoImage
            key={a.id}
            source={{ uri: a.artworkUrl }}
            style={[s.cover, { left: i * 16, zIndex: 3 - i, borderColor: colors.card }]}
            contentFit="cover"
          />
        ))}
      </View>

      <View style={{ flex: 1 }}>
        <Text style={[s.title, { color: colors.text }]}>Log your first album</Text>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={2}>
          Tap the albums you've heard. It takes a minute.
        </Text>
      </View>

      <FontAwesome name="chevron-right" size={13} color={ACCENT} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginHorizontal: 16, marginTop: 14, marginBottom: 2,
    padding: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
  },
  covers: { width: 38 + 2 * 16, height: 38 },
  cover:  { position: 'absolute', top: 0, width: 38, height: 38, borderRadius: 5, borderWidth: 1.5 },
  title:  { fontSize: 14.5, fontWeight: '700', letterSpacing: -0.2 },
  sub:    { fontSize: 12, lineHeight: 17, marginTop: 3 },
});
