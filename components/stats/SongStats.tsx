import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { useArtistPhoto } from '@/hooks/useArtistPhoto';
import { useCoverColors } from '@/hooks/useCoverColors';
import { useSongStats } from '@/hooks/useSongStats';
import { coverBar } from '@/lib/coverColor';
import type { SongReview } from '@/lib/songReviews';
import {
  AccentCard, ArtistPic, CardTitle, ColumnChart, Cover, PictureCard, StatsCard, StatsHeading, StatsNote, plural, score, useStatCover, type StatsColors,
} from '@/components/stats/StatsKit';

/** The Songs tab of My Stats, and the songs in Month / Year in Review. */
export function SongStats({ userId, albums, within, minSongs, onSongPress, onArtistPress, colors }: {
  /** Whose songs: null for your own. */
  userId: string | null;
  albums: LoggedAlbum[];
  /** Keep only songs logged in a period. */
  within?: (listenedAt: Date) => boolean;
  /** Show nothing at all with fewer than this. */
  minSongs?: number;
  onSongPress: (song: SongReview) => void;
  onArtistPress?: (artist: string) => void;
  colors: StatsColors;
}) {
  const { songs, stats, peak, peakSong, loading } = useSongStats({ userId, albums, within });
  if (minSongs != null && songs.length < minSongs) return null;
  if (songs.length === 0) {
    return loading ? null : <StatsNote text={userId ? 'No songs logged yet.' : 'Log or rate a song to see your song stats.'} colors={colors} />;
  }
  const your = userId ? 'their' : 'your';
  const Your = userId ? 'Their' : 'Your';
  const peakCount = stats.distribution[peak - 1];
  const vs = stats.vsAlbums;
  const vsText = vs === null
    ? `Rate a few songs from albums ${userId ? 'they' : 'you'}’ve rated to see how they compare`
    : `${Your} songs score ${Math.abs(vs) < 0.05 ? 'the same as' : `${Math.abs(vs).toFixed(1)} ${vs > 0 ? 'above' : 'below'}`} the ${plural(stats.vsAlbumsCount, 'album')} they’re on`;
  const [latest, ...earlier] = stats.latestFavourites;

  return (
    <>
      <AccentCard colors={colors} style={{ gap: 10 }}>
        {c => (
          <>
            <View style={s.numbers}>
              {([[songs.length, songs.length === 1 ? 'song logged' : 'songs logged'], [stats.ratedCount > 0 ? stats.avg.toFixed(1) : '—', 'average rating']] as const).map(([value, label]) => (
                <View key={label} style={{ flex: 1 }}>
                  <Text style={[s.number, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
                  <Text style={[s.numberLabel, { color: c.text }]}>{label}</Text>
                </View>
              ))}
            </View>
            {stats.written > 0 && <Text style={[s.sub, { color: c.subtext }]}>{stats.written} with a review</Text>}
          </>
        )}
      </AccentCard>

      {stats.ratedCount > 0 && (
        <StatsCard colors={colors} style={{ gap: 14 }}>
          <CardTitle
            title={stats.ratedCount < 5 ? `${Your} song ratings` : `${peakCount} of ${your} songs are ${peak === 8 ? 'an' : 'a'} ${peak}`}
            sub={`Out of ${plural(stats.ratedCount, 'rated song')}`}
            colors={colors}
          />
          <ColumnChart
            columns={stats.distribution.map((n, i) => ({ key: i + 1, label: String(i + 1), value: n, text: n > 0 ? String(n) : '', cover: peakSong?.artworkUrl }))}
            lit={peak}
            max={Math.max(...stats.distribution)}
            describe={col => `${plural(col.value, 'song')} rated ${col.key}`}
            onPress={key => (key === peak && peakSong ? () => onSongPress(peakSong) : undefined)}
            colors={colors}
          />
        </StatsCard>
      )}

      <StatsHeading title={stats.standouts.length > 0 ? 'Better than their album' : 'Songs next to their albums'} sub={vsText} colors={colors} />
      {stats.standouts.length > 0 && (
        <View style={{ gap: 8 }}>
          {stats.standouts.map(({ song, albumRating }) => (
            <Standout key={song.songId} song={song} albumRating={albumRating} onPress={() => onSongPress(song)} colors={colors} />
          ))}
        </View>
      )}

      {latest && (
        <>
          <StatsHeading title={plural(stats.favourites.length, 'favourite track')} colors={colors} />
          <PictureCard uri={latest.artworkUrl} label={`${Your} latest favourite`} title={latest.title} colors={colors} onPress={() => onSongPress(latest)}>
            {c => <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{latest.artist}</Text>}
          </PictureCard>
          {earlier.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.favourites}>
              {earlier.map(song => (
                <Pressable key={song.songId} onPress={() => onSongPress(song)} accessibilityRole="button" accessibilityLabel={`${song.title} by ${song.artist}`} style={({ pressed }) => [s.favourite, { opacity: pressed ? 0.7 : 1 }]}>
                  <Cover uri={song.artworkUrl} colors={colors} style={s.favouriteCover} />
                  <Text style={[s.favouriteTitle, { color: colors.text }]} numberOfLines={1}>{song.title}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </>
      )}

      {stats.topArtists.length > 0 && (
        <>
          <StatsHeading title={artistsTitle(stats.topArtists)} colors={colors} />
          <View style={{ gap: 9 }}>
            {stats.topArtists.map(a => (
              <ArtistBar
                key={a.artist}
                artist={a.artist}
                line={`${plural(a.count, 'song')}${a.rated > 0 ? ` · avg ${score(a.sum / a.rated)}` : ''}`}
                share={a.count / stats.topArtists[0].count}
                onPress={onArtistPress && (() => onArtistPress(a.artist))}
                colors={colors}
              />
            ))}
          </View>
        </>
      )}
    </>
  );
}

function artistsTitle([first, second]: { artist: string; count: number }[]): string {
  if (!second) return `All ${first.artist} so far`;
  if (first.count === second.count) return `${first.artist} and ${second.artist} lead`;
  return first.count >= 5 && first.count >= second.count * 2 ? `${first.artist}, by a mile` : `${first.artist} comes first`;
}

function Standout({ song, albumRating, onPress, colors }: { song: SongReview; albumRating: number; onPress: () => void; colors: StatsColors }) {
  const c = useStatCover(song.artworkUrl, colors);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${song.title}, song ${song.rating}, album ${score(albumRating)}`}
      style={({ pressed }) => [s.standout, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <Cover uri={song.artworkUrl} colors={colors} style={s.standoutCover} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[s.standoutTitle, { color: c.text }]} numberOfLines={1}>{song.title}</Text>
        <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{song.albumTitle || song.artist}</Text>
      </View>
      {([[song.rating, 'song', c.text], [albumRating, 'album', c.subtext]] as const).map(([value, label, color]) => (
        <View key={label} style={{ alignItems: 'center', minWidth: 34 }}>
          <Text style={[s.standoutScore, { color }]}>{score(value)}</Text>
          <Text style={[s.standoutLabel, { color: c.subtext }]}>{label}</Text>
        </View>
      ))}
    </Pressable>
  );
}

const PHOTO = 42;
const PAD = 4;

/** A bar growing out of the artist's photo, in that photo's colour. */
function ArtistBar({ artist, line, share, onPress, colors }: { artist: string; line: string; share: number; onPress?: () => void; colors: StatsColors }) {
  const photo = useArtistPhoto(artist);
  const found = useCoverColors(photo);
  const color = found ? coverBar(found, colors.background).bg : colors.tint;
  const end = PHOTO + PAD * 2;
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={`${artist}, ${line}`} style={({ pressed }) => [s.barRow, { opacity: pressed ? 0.7 : 1 }]}>
      {/* The photo's own width is where the bar starts, so equal steps stay equal. */}
      <View style={{ width: `${share * 46}%`, minWidth: 6, marginRight: end, height: end }}>
        <View style={[s.bar, { right: -end, backgroundColor: color }]}>
          <ArtistPic name={artist} uri={photo} size={PHOTO} colors={colors} />
        </View>
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[s.barName, { color: colors.text }]} numberOfLines={1}>{artist}</Text>
        <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={2}>{line}</Text>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  sub:            { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  numbers:        { flexDirection: 'row', gap: 12 },
  number:         { fontSize: 50, lineHeight: 55, fontWeight: '800', letterSpacing: -2.4 },
  numberLabel:    { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
  standout:       { flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 20, paddingVertical: 9, paddingLeft: 9, paddingRight: 11 },
  standoutCover:  { width: 54, height: 54, borderRadius: 11 },
  standoutTitle:  { fontSize: 16, fontWeight: '800', letterSpacing: -0.3 },
  standoutScore:  { fontSize: 20, lineHeight: 24, fontWeight: '800', letterSpacing: -0.5 },
  standoutLabel:  { fontSize: 12, fontWeight: '600' },
  bleed:          { marginHorizontal: -16 },
  favourites:     { gap: 10, paddingHorizontal: 16 },
  favourite:      { width: 78 },
  favouriteCover: { width: 78, height: 78, borderRadius: 11 },
  favouriteTitle: { fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 4 },
  barRow:         { flexDirection: 'row', alignItems: 'center', gap: 11 },
  bar:            { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999, padding: PAD, alignItems: 'flex-start' },
  barName:        { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
});
