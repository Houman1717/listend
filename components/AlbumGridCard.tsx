import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { RankCorner } from '@/components/ListChrome';
import { useAppColors } from '@/hooks/useAppColors';

const GAP = 12;
const COLS = 3;
const PADDING = 16;

export { GAP, COLS, PADDING };

export function cardWidth(screenWidth: number): number {
  // Whole numbers: an exact third can come out a hair too wide on Android, and
  // the last one in each row wraps onto the next.
  return Math.floor((screenWidth - PADDING * 2 - GAP * (COLS - 1)) / COLS);
}

type Album = {
  id: string;
  title: string;
  artist: string;
  artworkUrl?: string | null;
};

export function AlbumGridCard({
  album,
  width,
  onPress,
  textColor,
  subColor,
  isDark,
  isLogged,
  rank,
}: {
  album: Album;
  width: number;
  onPress?: () => void;
  textColor: string;
  subColor: string;
  isDark: boolean;
  isLogged?: boolean;
  /** Chart position, shown in the cover's corner. */
  rank?: number;
}) {
  const app = useAppColors();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, { width, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {album.artworkUrl ? (
          <ExpoImage
            source={{ uri: album.artworkUrl }}
            style={{ width, height: width, borderRadius: 10 }}
            contentFit="cover"
            cachePolicy="disk"
            transition={200}
          />
        ) : (
          <View style={[s.fallback, { width, height: width, backgroundColor: app.themed ? app.placeholder : isDark ? '#241811' : '#E6DDCF' }]}>
            <FontAwesome name="music" size={width * 0.28} color={app.subtext} />
          </View>
        )}
        {rank !== undefined && <RankCorner rank={rank} />}
      </View>
      <Text style={[s.title, { color: textColor }]} numberOfLines={1}>
        {isLogged && <ListendMark />}{album.title}
      </Text>
      <Text style={[s.artist, { color: subColor }]} numberOfLines={1}>{album.artist}</Text>
    </Pressable>
  );
}

export function AlbumGridCardPlaceholder({
  width,
  isDark,
}: {
  width: number;
  isDark: boolean;
}) {
  const app = useAppColors();
  return (
    <View style={[s.card, { width }]}>
      <View style={{ width, height: width, borderRadius: 10, backgroundColor: app.themed ? app.placeholder : isDark ? '#241811' : '#E6DDCF' }} />
      <View style={[s.placeholderText, { width: width * 0.7, backgroundColor: app.themed ? app.placeholder : isDark ? '#241811' : '#E6DDCF' }]} />
      <View style={[s.placeholderText, { width: width * 0.5, backgroundColor: app.themed ? app.placeholder : isDark ? '#241811' : '#E6DDCF' }]} />
    </View>
  );
}

const s = StyleSheet.create({
  card:          { gap: 2 },
  fallback:      { borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  title:         { fontSize: 13, fontWeight: '700', marginTop: 4 },
  artist:        { fontSize: 12 },
  placeholderText: { height: 10, borderRadius: 4, marginTop: 2 },
});

/**
 * The "you've listend to this" mark: gold headphones before an album title,
 * inside the title's <Text> so it truncates with it. Off the cover so it never
 * hides the art or blends into a warm one.
 */
export function ListendMark({ size = 11, color: colorProp }: { size?: number; color?: string }) {
  const app = useAppColors();
  const color = colorProp ?? app.tint;
  return (
    <Text>
      <Ionicons name="headset" size={size} color={color} />{' '}
    </Text>
  );
}
