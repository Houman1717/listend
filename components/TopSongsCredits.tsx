import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import Top5EmptySlot from '@/components/Top5EmptySlot';

type CreditSong = { title: string; artist: string; artworkUrl?: string } | null | undefined;

const THUMB = 38;

// Catalog noise that only lengthens a title: "(Original)", "(Remastered 2011)",
// "- 2009 Remaster", "- Single Version"… Featured artists, remixes and live tags are kept.
const NOISE =
  '(?:original(?: version| mix)?|(?:\\d{4} )?remaster(?:ed)?(?: \\d{4})?(?: version)?|single(?: version)?|album version|explicit|clean|bonus track|deluxe(?: edition)?|mono|stereo)';
const BRACKETED_NOISE = new RegExp(`\\s*[(\\[]${NOISE}[)\\]]`, 'gi');
const DASHED_NOISE = new RegExp(`\\s+-\\s+${NOISE}$`, 'i');

export function cleanSongTitle(title: string): string {
  const cleaned = title.replace(BRACKETED_NOISE, '').replace(DASHED_NOISE, '').trim();
  return cleaned || title;
}

// Top 5 Songs as a tracklist: one pressable row per song, in slot order.
// Long names wrap instead of truncating so every title and artist survives a screenshot.
export default function TopSongsCredits({
  songs,
  colors,
  onSongPress,
  onAddPress,
}: {
  songs: CreditSong[];
  colors: { text: string; textMuted: string; subtext?: string; border: string; tint: string; card?: string; surface?: string };
  onSongPress?: (index: number) => void;
  /** Own profile only: ends the list with a row that fills the next open spot. */
  onAddPress?: (index: number) => void;
}) {
  const filled = songs
    .map((song, i) => (song ? { song, i } : null))
    .filter((x): x is { song: NonNullable<CreditSong>; i: number } => !!x);

  // padTo5 keeps five slots, but older saved lists can be shorter.
  const open = songs.findIndex(song => !song);
  const place = open >= 0 ? open : songs.length;

  return (
    <View>
      {filled.map(({ song, i }) => (
        <Pressable
          key={i}
          onPress={onSongPress ? () => onSongPress(i) : undefined}
          style={({ pressed }) => [songRow.row, pressed && { opacity: 0.6 }]}>
          {song.artworkUrl ? (
            <ExpoImage source={{ uri: song.artworkUrl }} style={songRow.thumb} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={[songRow.thumb, { backgroundColor: colors.card ?? colors.surface ?? colors.border }]} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={[songRow.title, { color: colors.text }]}>{cleanSongTitle(song.title)}</Text>
            {!!song.artist && <Text style={[songRow.artist, { color: colors.subtext ?? colors.textMuted }]}>{song.artist}</Text>}
          </View>
        </Pressable>
      ))}
      {onAddPress && place < 5 && (
        <Pressable
          onPress={() => onAddPress(place)}
          accessibilityRole="button"
          style={({ pressed }) => [songRow.row, pressed && { opacity: 0.6 }]}>
          <Top5EmptySlot place={place + 1} next size={THUMB} radius={5} colors={{ tint: colors.tint, subtext: colors.subtext ?? colors.textMuted }} />
          <Text style={[songRow.title, { color: colors.subtext ?? colors.textMuted }]}>
            {filled.length === 0 ? 'Add your top 5 songs' : 'Add a song'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Shared with the editing list, so pressing Edit doesn't move anything. */
export const songRow = StyleSheet.create({
  row:   { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingVertical: 5 },
  thumb: { width: THUMB, height: THUMB, borderRadius: 5 },
  title: { fontSize: 15, fontWeight: '700', lineHeight: 19 },
  artist: { fontSize: 13, lineHeight: 17, marginTop: 1 },
});
