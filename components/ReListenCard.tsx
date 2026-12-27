import { memo } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useCoverCard } from '@/hooks/useCoverColors';

// The number of listens is written out, so the bars only need the latest few.
const MAX_BARS = 5;
const BAR_H = 46;

/**
 * An album or song you've gone back to, in its cover's colour, with a bar for
 * what you gave it on each listen (oldest first, the latest lit up). A listen
 * you didn't rate is a dash.
 */
export const ReListenCard = memo(function ReListenCard({ artworkUrl, title, artist, listens, scores, isDark, loading, onPress }: {
  artworkUrl?: string;
  title: string;
  artist: string;
  listens: number;
  scores: number[];
  isDark: boolean;
  loading?: boolean;
  onPress?: () => void;
}) {
  const c = useCoverCard(artworkUrl, isDark);
  const shown = scores.slice(-MAX_BARS);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityLabel={`${title} by ${artist}, ${listens} listen${listens === 1 ? '' : 's'}${scores.some(n => n > 0) ? `, scores ${scores.map(n => n || 'not rated').join(', ')}` : ''}`}
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {artworkUrl
        ? <ExpoImage source={{ uri: artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
        : <View style={[s.art, s.noArt, { backgroundColor: c.chip }]}><FontAwesome name="music" size={20} color={c.subtext} /></View>}
      <View style={s.info}>
        <Text style={[s.title, { color: c.text }]} numberOfLines={2}>{title}</Text>
        <Text style={[s.artist, { color: c.subtext }]} numberOfLines={1}>{artist}</Text>
        <Text style={[s.listens, { color: c.text }]}>{listens} listen{listens === 1 ? '' : 's'}</Text>
      </View>
      {loading ? <ActivityIndicator size="small" color={c.text} /> : (
        <View style={s.bars}>
          {shown.map((n, i) => {
            const latest = i === shown.length - 1;
            return <ScoreBar key={i} score={n} color={latest ? c.text : c.off} textColor={latest ? c.text : c.subtext} />;
          })}
        </View>
      )}
    </Pressable>
  );
});

/** One listen's rating with its bar, or a dash if it wasn't rated. */
function ScoreBar({ score, color, textColor }: { score: number; color: string; textColor: string }) {
  return (
    <View style={s.col}>
      <Text style={[s.score, { color: textColor }]}>{score > 0 ? score : '–'}</Text>
      <View style={[s.bar, { height: score > 0 ? Math.round((score / 10) * BAR_H) : 5, backgroundColor: color }]} />
    </View>
  );
}

const s = StyleSheet.create({
  card:    { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 18, marginHorizontal: 16, marginBottom: 10 },
  art:     { width: 76, height: 76, borderRadius: 10 },
  noArt:   { alignItems: 'center', justifyContent: 'center' },
  info:    { flex: 1, gap: 3 },
  title:   { fontSize: 16, lineHeight: 20, fontWeight: '800', letterSpacing: -0.3 },
  artist:  { fontSize: 13 },
  listens: { fontSize: 13, fontWeight: '700' },
  bars:    { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  col:     { minWidth: 20, alignItems: 'center', gap: 4 },
  score:   { fontSize: 13, fontWeight: '800' },
  bar:     { width: 20, borderRadius: 5 },
});
