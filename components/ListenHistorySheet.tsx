import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { MentionText } from '@/components/MentionText';
import { ReListenCard } from '@/components/ReListenCard';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { useCoverCard } from '@/hooks/useCoverColors';
import { dangerOn, type CoverColors } from '@/lib/coverColor';
import { navigateToProfile } from '@/lib/navigateToProfile';

export type HistoryEntry = {
  key:        string;
  label:      string;
  /** 0 when not rated. */
  rating:     number;
  review?:    string;
  listenedAt: string;
  onDelete?:  () => void;
};

const REVIEW_LINES = 3;
const BARS = [6, 8, 10, 12, 14, 17, 19, 22, 25, 28];

function formatDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Every listen of one album or song, newest first, in the look of the Re-listend
 * screen it opens from: its card on top, then a card for each listen.
 */
export function ListenHistorySheet({ artworkUrl, title, artist, entries, isDark, colors, onClose, onPress }: {
  artworkUrl?: string;
  title:       string;
  artist:      string;
  entries:     HistoryEntry[];
  isDark:      boolean;
  /** The page's own colours, not the cover's, or the cards won't show on it. */
  colors:      { background: string; text: string };
  onClose:     () => void;
  onPress?:    () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useCoverCard(artworkUrl, isDark);

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
        <View style={s.header}>
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close" style={s.side}>
            <FontAwesome name="chevron-down" size={16} color={colors.text} />
          </Pressable>
          <Text style={[s.headerTitle, { color: colors.text }]}>Listen history</Text>
          <View style={s.side} />
        </View>

        <ScrollView contentContainerStyle={{ paddingTop: 8, paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
          <ReListenCard
            artworkUrl={artworkUrl}
            title={title}
            artist={artist}
            listens={entries.length}
            scores={entries.map(e => e.rating).reverse()}
            isDark={isDark}
            onPress={onPress}
          />
          <Text style={[s.heading, { color: colors.text }]}>Every listen</Text>
          {entries.map(entry => (
            <View key={entry.key} style={[s.card, { backgroundColor: c.bg }]}>
              <View style={s.top}>
                <View style={s.info}>
                  <Text style={[s.label, { color: c.text }]}>{entry.label}</Text>
                  <View style={s.dateRow}>
                    <Text style={[s.date, { color: c.subtext }]}>{formatDate(entry.listenedAt)}</Text>
                    {entry.onDelete && (
                      <Pressable
                        onPress={entry.onDelete}
                        hitSlop={12}
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${entry.label}`}
                        style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
                        <FontAwesome name="trash" size={14} color={dangerOn(c.bg, c.isDark, c.text)} />
                      </Pressable>
                    )}
                  </View>
                </View>
                {entry.rating > 0 ? (
                  <View style={s.rating} accessible accessibilityLabel={`Rated ${entry.rating} out of 10`}>
                    <SpeakerIcon rating={entry.rating} offColor={c.off} size={16} color={c.text} />
                    <VolumeBars rating={entry.rating} activeColor={c.text} inactiveColor={c.off} heights={BARS} barWidth={5} gap={2.5} />
                    <Text style={[s.score, { color: c.text }]}>{entry.rating}</Text>
                  </View>
                ) : <Text style={[s.date, { color: c.subtext }]}>Not rated</Text>}
              </View>
              {!!entry.review && (
                <Review text={entry.review} c={c} onMentionPress={username => { onClose(); navigateToProfile(username, router); }} />
              )}
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

// An invisible uncapped copy measures the real line count, so "Read more" only
// appears when something is actually cut.
function Review({ text, c, onMentionPress }: { text: string; c: CoverColors; onMentionPress: (username: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  const [long, setLong] = useState(false);
  return (
    <Pressable onPress={() => setExpanded(v => !v)} disabled={!long}>
      <Text style={[s.review, s.measure]} onTextLayout={e => setLong(e.nativeEvent.lines.length > REVIEW_LINES)} aria-hidden>{text}</Text>
      <Text style={[s.review, { color: c.text }]} numberOfLines={expanded ? undefined : REVIEW_LINES}>
        <MentionText text={text} onPress={onMentionPress} color={c.text} />
      </Text>
      {long && <Text style={[s.more, { color: c.text }]}>{expanded ? 'Show less' : 'Read more'}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  header:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 14 },
  side:        { width: 24 },
  headerTitle: { fontSize: 17, fontWeight: '700' },
  heading:     { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, marginHorizontal: 16, marginTop: 14, marginBottom: 10 },
  card:        { padding: 14, borderRadius: 18, marginHorizontal: 16, marginBottom: 10 },
  top:         { flexDirection: 'row', alignItems: 'center', gap: 12 },
  info:        { flex: 1, gap: 3 },
  label:       { fontSize: 16, lineHeight: 20, fontWeight: '800', letterSpacing: -0.3 },
  dateRow:     { flexDirection: 'row', alignItems: 'center', gap: 12 },
  date:        { fontSize: 13 },
  rating:      { flexDirection: 'row', alignItems: 'center', gap: 7 },
  score:       { fontSize: 18, fontWeight: '800', minWidth: 23, textAlign: 'right' },
  review:      { fontSize: 15, lineHeight: 21, marginTop: 8 },
  measure:     { position: 'absolute', left: 0, right: 0, opacity: 0 },
  more:        { fontSize: 13, fontWeight: '700', marginTop: 4 },
});
