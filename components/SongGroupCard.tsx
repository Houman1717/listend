import { memo } from 'react';
import { PixelRatio, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CompactRating } from '@/components/CompactRating';
import { useArtistPhoto } from '@/hooks/useArtistPhoto';
import { useCoverCard } from '@/hooks/useCoverColors';
import { tinyCoverUrl } from '@/lib/coverColor';
import type { SongGroup } from '@/lib/songGroups';
import type { SongReview } from '@/lib/songReviews';

// Fixed heights, so My Songs can place a long library without measuring it.
const SCALE  = PixelRatio.getFontScale();
const HEAD_H = Math.max(92, Math.ceil(84 * SCALE));
const SONG_H = Math.max(42, Math.ceil(40 * SCALE));
const OPEN_PAD = 8;
const GAP = 10;

export function songGroupHeight(group: SongGroup, open: boolean): number {
  return HEAD_H + GAP + (open ? group.songs.length * SONG_H + OPEN_PAD : 0);
}

/**
 * An album (or artist) on My Songs, in the colour of its cover (or photo). Tapping it opens the
 * songs underneath; a card holding one song goes straight to that song.
 */
export const SongGroupCard = memo(function SongGroupCard({ group, open, isDark, onToggle, onSongPress }: {
  group: SongGroup;
  open: boolean;
  isDark: boolean;
  onToggle: (key: string) => void;
  onSongPress: (song: SongReview) => void;
}) {
  const isArtist = !group.artist;
  // "Various Artists" is nobody, though Apple lists a few.
  const photo = useArtistPhoto(isArtist && group.title !== 'Various Artists' ? group.title : undefined);
  // An artist without a photo falls back to their album cover. Nothing shows
  // while it's being looked up, so a cover never flashes up first.
  const image = isArtist && photo === undefined ? undefined : (photo ?? group.artworkUrl);
  // A few photos are our own, not Apple's, and can't be read for a colour.
  const c = useCoverCard(image && !tinyCoverUrl(image) ? group.artworkUrl : image, isDark);
  const { songs, favorite } = group;
  const only = songs.length === 1 ? songs[0] : undefined;
  const songCount = `${songs.length} ${only ? 'song' : 'songs'}`;
  const subtitle = group.artist
    ? (only ? group.artist : `${group.artist} · ${songCount}`)
    : (group.albumCount > 1 ? `${songCount} · ${group.albumCount} albums` : songCount);
  // The song worth naming: your favourite, or the only one there is.
  const named = favorite ?? only;
  const showNamed = named && named.title !== group.title;

  return (
    <View style={[s.card, { backgroundColor: c.bg }]}>
      <Pressable
        onPress={() => (only ? onSongPress(only) : onToggle(group.key))}
        accessibilityRole="button"
        accessibilityState={only ? undefined : { expanded: open }}
        style={({ pressed }) => [s.head, { opacity: pressed ? 0.7 : 1 }]}>
        {image
          ? <ExpoImage source={{ uri: image }} style={[s.art, isArtist && s.artRound]} contentFit="cover" cachePolicy="disk" transition={200} />
          : (
            <View style={[s.art, isArtist && s.artRound, s.artEmpty, { backgroundColor: c.chip }]}>
              <FontAwesome name={isArtist ? 'user' : 'music'} size={18} color={c.subtext} />
            </View>
          )}
        <View style={s.info}>
          <Text style={[s.title, { color: c.text }]} numberOfLines={1}>{group.title}</Text>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{subtitle}</Text>
          {showNamed && (
            <View style={s.named}>
              <Ionicons name={named.isFavorite ? 'trophy' : 'musical-note'} size={12} color={c.text} />
              <Text style={[s.namedText, { color: c.text }]} numberOfLines={1}>{named.title}</Text>
            </View>
          )}
        </View>
        <View style={s.right}>
          {group.avg > 0 && <CompactRating value={only ? only.rating : group.avg} average={!only} color={c.text} size={14} />}
          {only
            ? !!only.review && <FontAwesome name="quote-left" size={10} color={c.text} />
            : <FontAwesome name={open ? 'chevron-up' : 'chevron-down'} size={11} color={c.text} />}
        </View>
      </Pressable>

      {open && (
        <View style={s.songs}>
          {songs.map(song => (
            <Pressable
              key={song.songId}
              onPress={() => onSongPress(song)}
              accessibilityRole="button"
              style={({ pressed }) => [s.song, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[s.songTitle, { color: c.text }]} numberOfLines={1}>{song.title}</Text>
              {song.isFavorite && <Ionicons name="trophy" size={12} color={c.text} />}
              <View style={s.songRight}>
                {!!song.review && <FontAwesome name="quote-left" size={9} color={c.subtext} />}
                {song.rating > 0
                  ? <CompactRating value={song.rating} color={c.text} size={13} />
                  : <Text style={[s.listened, { color: c.subtext }]}>Listened</Text>}
              </View>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
});

const s = StyleSheet.create({
  card: { borderRadius: 18, marginBottom: GAP, overflow: 'hidden' },
  head: { height: HEAD_H, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 10, paddingRight: 14 },
  art:      { width: 72, height: 72, borderRadius: 10 },
  artRound: { borderRadius: 36 },
  artEmpty: { alignItems: 'center', justifyContent: 'center' },
  info:  { flex: 1, gap: 2 },
  title: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  sub:   { fontSize: 13, fontWeight: '500' },
  named:     { flexDirection: 'row', alignItems: 'center', gap: 5 },
  namedText: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  right: { alignItems: 'flex-end', gap: 10 },
  songs: { paddingBottom: OPEN_PAD },
  song:  { height: SONG_H, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14 },
  songTitle: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  songRight: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 8 },
  listened:  { fontSize: 12 },
});
