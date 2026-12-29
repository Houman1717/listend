import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { useAppColors, useAppStyles } from '@/hooks/useAppColors';

const PADDING = 16;
const GAP     = 12;
const COLS    = 3;

const BAR_HEIGHTS = [3, 4, 5, 6, 7, 9, 11, 13, 15, 17];

function VolumeBadge({ rating, isDark }: { rating: number; isDark?: boolean }) {
  const colors = useAppColors();
  const s = useAppStyles(sBase);
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={s.badge}>
      <SpeakerIcon rating={rating} offColor={inactive} size={9} color={rating > 0 ? colors.tint : inactive} />
      <VolumeBars rating={rating} activeColor={colors.tint} inactiveColor={inactive} heights={BAR_HEIGHTS} barWidth={2.5} gap={1.5} />
      {rating > 0 && <Text style={s.badgeNum}>{rating}</Text>}
    </View>
  );
}

function AlbumCard({ album, cardWidth, isDark, onPress }: { album: LoggedAlbum; cardWidth: number; isDark: boolean; onPress: () => void }) {
  const s = useAppStyles(sBase);
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, { width: cardWidth, opacity: pressed ? 0.7 : 1 }]}>
      {album.artworkUrl ? (
        <ExpoImage
          source={{ uri: album.artworkUrl }}
          style={{ width: cardWidth, height: cardWidth, borderRadius: 8 }}
          contentFit="cover" cachePolicy="disk"
        />
      ) : (
        <View style={[s.fallback, { width: cardWidth, height: cardWidth, backgroundColor: album.coverColor }]}>
          <Text style={[s.fallbackText, { fontSize: cardWidth * 0.32 }]}>{album.title.charAt(0)}</Text>
        </View>
      )}
      <View style={s.ratingWrap}>
        <VolumeBadge rating={album.rating} isDark={isDark} />
      </View>
    </Pressable>
  );
}

export default function RecentListensScreen() {
  const s = useAppStyles(sBase);
  const { width } = useWindowDimensions();
  // Whole points: a fraction can round up and push the third cover onto the next line.
  const cardWidth = Math.floor((width - PADDING * 2 - GAP * (COLS - 1)) / COLS);
  const colorScheme = useColorScheme();
  const colors = useAppColors();
  const router = useRouter();
  const { loggedAlbums } = useAlbums();

  const recent = loggedAlbums.slice(0, 20);

  return (
    <ScrollView
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.gridWrap}
      showsVerticalScrollIndicator={false}>
      {recent.length === 0 ? (
        <Text style={[s.emptyText, { color: colors.subtext }]}>
          No albums logged yet — head to Search!
        </Text>
      ) : (
        <View style={s.grid}>
          {recent.map((album) => (
            <AlbumCard
              key={album.id}
              album={album}
              cardWidth={cardWidth}
              isDark={colorScheme === 'dark'}
              onPress={() => router.push({ pathname: '/album-detail', params: { id: album.id } })}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const sBase = StyleSheet.create({
  container: { flex: 1 },
  gridWrap:  { padding: PADDING, paddingBottom: 48 },
  grid:      { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },

  card: { gap: 0 },

  fallback: { borderRadius: 8, justifyContent: 'center', alignItems: 'center' },
  fallbackText: { color: 'rgba(255,255,255,0.5)', fontWeight: '700' },

  ratingWrap: { marginTop: 6, alignItems: 'center' },

  badge:     { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  badgeNum:  { color: '#D4A017', fontSize: 9, fontWeight: '700', lineHeight: 14 },

  emptyText: { textAlign: 'center', marginTop: 80, fontSize: 15 },
});
