import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import VolumeBars from '@/components/VolumeBars';
import { blend } from '@/lib/coverColor';
import { effectiveRating } from '@/lib/effectiveRating';
import { primaryGenre } from '@/lib/genres';
import { countRatings, nearestHalf } from '@/lib/volume';
import { genreWord } from '@/components/stats/TasteStats';
import {
  AccentCard, ArtistPic, CardTitle, Cover, CoverRow, SeeAll, StatsCard, StatsHeading, StatsNote, plural, score, type StatsColors,
} from '@/components/stats/StatsKit';

// The Compare tab. You're always the theme's colour and the other person its
// text colour: a second bright colour would clash with one Pro theme or another.

type Person = { name: string; avatarUrl: string | null };
const themColor = (colors: StatsColors) => colors.text;

function Legend({ them, colors }: { them: string; colors: StatsColors }) {
  return (
    <View style={s.legend}>
      {([['You', colors.tint], [them, themColor(colors)]] as const).map(([name, color], i) => (
        <View key={i} style={s.legendItem}>
          <View style={[s.dot, { backgroundColor: color }]} />
          <Text style={[s.legendText, { color: colors.subtext }]} numberOfLines={1}>{name}</Text>
        </View>
      ))}
    </View>
  );
}

/** How alike you are, with what you share. */
export function CompareHero({ me, them, compatibility, label, sharedAlbums, sharedArtists, colors }: {
  me: Person; them: Person; compatibility: number;
  /** "Frequency Matched" etc. */
  label: string;
  sharedAlbums: number; sharedArtists: number; colors: StatsColors;
}) {
  return (
    <AccentCard colors={colors} style={s.hero}>
      {c => (
        <>
          <View style={s.faces}>
            {[me, them].map((p, i) => (
              <View key={i} style={i > 0 && { marginLeft: -14 }}>
                <ArtistPic name={p.name} uri={p.avatarUrl} size={76} ring={c.bg} colors={colors} />
              </View>
            ))}
          </View>
          <Text style={[s.match, { color: c.text }]}>{compatibility}%</Text>
          <Text style={[s.matchLabel, { color: c.text }]}>{label}</Text>
          <Text style={[s.sub, { color: c.subtext, textAlign: 'center' }]}>
            {plural(sharedAlbums, 'album')} and {plural(sharedArtists, 'artist')} in common with {them.name}
          </Text>
        </>
      )}
    </AccentCard>
  );
}

type Num = number | null; // null: not known (yet)
export type HeadToHeadRow = {
  label: string; mine: string; theirs: string;
  /** For the bar; left out of rows that aren't "more is more". */
  mineN?: Num; theirsN?: Num;
};

/** The two libraries by size, then their habits. */
export function HeadToHead({ them, rows, colors }: { them: Person; rows: HeadToHeadRow[]; colors: StatsColors }) {
  const sized = rows.filter(r => r.mineN != null && r.theirsN != null && r.mineN + r.theirsN > 0);
  const plain = rows.filter(r => !sized.includes(r));
  const ahead = sized.filter(r => r.mineN! > r.theirsN!).length;
  const behind = sized.filter(r => r.mineN! < r.theirsN!).length;
  const albums = rows[0];
  const title = sized.length > 1 && ahead === sized.length ? 'You’ve logged more of everything'
    : sized.length > 1 && behind === sized.length ? `${them.name} has more of everything`
    : (albums.mineN ?? 0) === (albums.theirsN ?? 0) ? 'You’re neck and neck'
    : (albums.mineN ?? 0) > (albums.theirsN ?? 0) ? 'You’ve logged more albums' : `${them.name} has logged more albums`;
  return (
    <StatsCard colors={colors} style={{ gap: 15 }}>
      <View style={{ gap: 6 }}>
        <CardTitle title={title} colors={colors} />
        <Legend them={them.name} colors={colors} />
      </View>
      {[...sized, ...plain].map(r => (
        <View key={r.label} style={{ gap: 6 }}>
          <View style={s.line}>
            <Text style={[s.value, { color: colors.text }]} numberOfLines={1}>{r.mine}</Text>
            <Text style={[s.legendText, { color: colors.subtext }]} numberOfLines={1}>{r.label}</Text>
            <Text style={[s.value, { color: colors.text, textAlign: 'right' }]} numberOfLines={1}>{r.theirs}</Text>
          </View>
          {sized.includes(r) && (
            <View style={s.tug}>
              <View style={{ flex: r.mineN!, backgroundColor: colors.tint }} />
              <View style={{ width: r.mineN! > 0 && r.theirsN! > 0 ? 4 : 0 }} />
              <View style={{ flex: r.theirsN!, backgroundColor: themColor(colors) }} />
            </View>
          )}
        </View>
      ))}
    </StatsCard>
  );
}

/** The albums and artists in both libraries. */
export function InCommon({ albums, albumRatings, artists, artistImages, likedArtists, onAlbumPress, onSeeAlbums, onSeeArtists, colors }: {
  /** Shared albums, best first. */
  albums: LoggedAlbum[];
  /** Your rating and theirs per album id. */
  albumRatings: Map<string, { mine: number; theirs: number }>;
  /** Shared artist names (display case), most-logged first. */
  artists: string[];
  artistImages: Record<string, string>;
  likedArtists: string[];
  onAlbumPress: (album: LoggedAlbum) => void;
  onSeeAlbums: () => void;
  onSeeArtists: () => void;
  colors: StatsColors;
}) {
  const tens = albums.filter(a => { const r = albumRatings.get(a.id); return r?.mine === 10 && r.theirs === 10; }).slice(0, 4);
  const others = albums.filter(a => !tens.includes(a)).slice(0, 12);
  const mark = (n: number | undefined) => (n ? score(n) : '–');
  return (
    <>
      {tens.length > 0 && (
        <>
          <StatsHeading title={tens.length === 1 ? 'You both gave this a 10' : 'You both gave these a 10'} colors={colors} />
          <View style={s.tens}>
            {tens.map(a => (
              <Pressable key={a.id} onPress={() => onAlbumPress(a)} accessibilityRole="button" accessibilityLabel={a.title} style={({ pressed }) => [s.ten, { opacity: pressed ? 0.7 : 1 }]}>
                <Cover uri={a.artworkUrl} colors={colors} style={s.tenCover} />
              </Pressable>
            ))}
          </View>
        </>
      )}

      <StatsHeading title={`${plural(albums.length, 'album')} in common`} sub={others.length > 0 ? 'Your rating, then theirs' : undefined} colors={colors} />
      {others.length > 0 && (
        <CoverRow
          colors={colors}
          items={others.map(a => {
            const r = albumRatings.get(a.id);
            const rated = !!r && (r.mine > 0 || r.theirs > 0);
            return { key: a.id, uri: a.artworkUrl, title: a.title, strong: rated ? mark(r.mine) : '', rest: rated ? ` vs ${mark(r.theirs)}` : a.artist, onPress: () => onAlbumPress(a) };
          })}
        />
      )}
      {albums.length > 0
        ? <SeeAll label={`See all ${plural(albums.length, 'album')}`} colors={colors} onPress={onSeeAlbums} />
        : <StatsNote text="No albums in common yet." colors={colors} />}

      <StatsHeading title={`${plural(artists.length, 'artist')} in common`} colors={colors} />
      {artists.length > 0 ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.artists}>
            {artists.slice(0, 12).map(name => (
              <View key={name} style={s.artist}>
                <ArtistPic name={name} uri={artistImages[name]} size={76} colors={colors} />
                <Text style={[s.artistName, { color: colors.text }]} numberOfLines={1}>{name}</Text>
              </View>
            ))}
          </ScrollView>
          <SeeAll label={`See all ${plural(artists.length, 'artist')}`} colors={colors} onPress={onSeeArtists} />
        </>
      ) : <StatsNote text="No artists in common yet." colors={colors} />}

      {likedArtists.length > 0 && (
        <StatsCard colors={colors} style={s.liked}>
          <FontAwesome name="heart" size={15} color={colors.tint} />
          <Text style={[s.sub, { color: colors.subtext, flex: 1 }]}>
            <Text style={{ color: colors.text, fontWeight: '800' }}>You both liked </Text>
            {likedArtists.slice(0, 4).join(', ')}{likedArtists.length > 4 ? ` and ${likedArtists.length - 4} more` : ''}
          </Text>
        </StatsCard>
      )}
    </>
  );
}

const GENRES = 7;

/** How much of each library is each genre. */
export function GenreCompare({ mine, theirs, theirName, colors }: { mine: LoggedAlbum[]; theirs: LoggedAlbum[]; theirName: string; colors: StatsColors }) {
  const genres = useMemo(() => {
    const shares = (albums: LoggedAlbum[]) => {
      const counts = new Map<string, number>();
      let n = 0;
      for (const a of albums) {
        const g = primaryGenre(a);
        if (!g) continue;
        counts.set(g, (counts.get(g) ?? 0) + 1);
        n++;
      }
      return { of: (g: string) => (n > 0 ? (counts.get(g) ?? 0) / n : 0), names: [...counts.keys()] };
    };
    const a = shares(mine), b = shares(theirs);
    if (a.names.length === 0 || b.names.length === 0) return null;
    return [...new Set([...a.names, ...b.names])]
      .map(genre => ({ genre, mine: a.of(genre), theirs: b.of(genre) }))
      .sort((x, y) => y.mine + y.theirs - x.mine - x.theirs);
  }, [mine, theirs]);
  if (!genres) return null;
  const shown = genres.slice(0, GENRES);
  const max = Math.max(...shown.map(g => Math.max(g.mine, g.theirs)));
  const apart = [...shown].sort((x, y) => (y.theirs - y.mine) - (x.theirs - x.mine))[0];
  const title = apart.theirs - apart.mine >= 0.05 ? `${theirName} plays more ${genreWord(apart.genre)}` : 'You play the same genres';
  return (
    <StatsCard colors={colors} style={{ gap: 14 }}>
      <View style={{ gap: 6 }}>
        <CardTitle title={title} colors={colors} />
        <Legend them={theirName} colors={colors} />
      </View>
      {shown.map(g => (
        <View key={g.genre} style={{ gap: 5 }}>
          <Text style={[s.genre, { color: colors.text }]}>{g.genre}</Text>
          {([[g.mine, colors.tint], [g.theirs, themColor(colors)]] as const).map(([v, color], i) => (
            <View key={i} style={s.genreLine}>
              <View style={[s.genreBar, { width: `${(v / max) * 82}%`, backgroundColor: color }]} />
              <Text style={[s.genreShare, { color: colors.text }]}>{Math.round(v * 100)}%</Text>
            </View>
          ))}
        </View>
      ))}
    </StatsCard>
  );
}

const CHART_H = 86;
const BARS = [6, 9, 12, 15, 18, 21, 24, 27, 30, 33];

/** Both averages, and how each of you spreads your ratings. */
export function RatingCompare({ mine, theirs, theirName, colors }: { mine: LoggedAlbum[]; theirs: LoggedAlbum[]; theirName: string; colors: StatsColors }) {
  const spread = (albums: LoggedAlbum[]) => {
    const rated = albums.map(effectiveRating).filter(r => r > 0);
    // Shares, not counts: libraries differ in size, the shape is what compares.
    return { share: countRatings(rated).map(n => n / Math.max(rated.length, 1)), avg: rated.length > 0 ? rated.reduce((n, r) => n + r, 0) / rated.length : null };
  };
  const a = spread(mine), b = spread(theirs);
  if (a.avg === null || b.avg === null) return null;
  const max = Math.max(...a.share, ...b.share);
  const diff = Math.round(a.avg * 10) / 10 - Math.round(b.avg * 10) / 10;
  const title = Math.abs(diff) < 0.25 ? 'You rate almost the same' : `You rate ${Math.abs(diff).toFixed(1)} ${diff > 0 ? 'higher' : 'lower'}`;
  const people = [{ name: 'You', avg: a.avg, color: colors.tint }, { name: theirName, avg: b.avg, color: themColor(colors) }];
  const off = blend(colors.tint, colors.surface, 0.62);
  return (
    <StatsCard colors={colors} style={{ gap: 16 }}>
      <CardTitle title={title} colors={colors} />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {people.map((p, i) => (
          <View key={i} style={{ flex: 1, gap: 5 }}>
            <Text style={[s.average, { color: colors.text }]}>{p.avg.toFixed(1)}</Text>
            <VolumeBars rating={nearestHalf(p.avg)} activeColor={p.color} inactiveColor={off} heights={BARS} barWidth={6} gap={3} />
            <Text style={[s.legendText, { color: colors.subtext }]} numberOfLines={1}>{p.name}</Text>
          </View>
        ))}
      </View>
      <View style={{ gap: 6 }}>
        <View style={s.spread}>
          {a.share.map((v, i) => (
            <View key={i} style={s.spreadCol}>
              {([[v, colors.tint], [b.share[i], themColor(colors)]] as const).map(([share, color], j) => (
                <View key={j} style={[s.spreadBar, { height: share > 0 ? Math.max((share / max) * CHART_H, 4) : 0, backgroundColor: color }]} />
              ))}
            </View>
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {a.share.map((_, i) => <Text key={i} style={[s.spreadLabel, { color: colors.subtext }]}>{i + 1}</Text>)}
        </View>
        <Text style={[s.sub, { color: colors.subtext }]}>How much of each library gets each rating</Text>
      </View>
    </StatsCard>
  );
}

type Top5Item = { id: string; name: string; artworkUrl?: string };

/** Their Top 5, with the ones in yours too standing out. */
export function Top5Overlap({ theirName, albums, artists, sharedAlbumIds, sharedArtistIds, colors }: {
  theirName: string; albums: Top5Item[]; artists: Top5Item[]; sharedAlbumIds: Set<string>; sharedArtistIds: Set<string>; colors: StatsColors;
}) {
  const nAlbums = albums.filter(a => sharedAlbumIds.has(a.id)).length;
  const nArtists = artists.filter(a => sharedArtistIds.has(a.id)).length;
  const parts = [nAlbums > 0 && plural(nAlbums, 'album'), nArtists > 0 && plural(nArtists, 'artist')].filter(Boolean);
  return (
    <StatsCard colors={colors} style={{ gap: 14 }}>
      <CardTitle
        title={parts.length > 0 ? `${parts.join(' and ')} in both Top 5s` : 'Nothing shared in your Top 5s'}
        sub={`${theirName}’s Top 5${parts.length > 0 ? '. The faded ones aren’t in yours' : ''}`}
        colors={colors}
      />
      {([[albums, sharedAlbumIds, 10], [artists, sharedArtistIds, 999]] as const).filter(([list]) => list.length > 0).map(([list, shared, radius], i) => (
        <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
          {list.map(item => (
            <View key={item.id} accessible accessibilityLabel={item.name} style={{ flex: 1, maxWidth: '18.4%', opacity: parts.length === 0 || shared.has(item.id) ? 1 : 0.35 }}>
              <Cover uri={item.artworkUrl} colors={colors} style={{ width: '100%', aspectRatio: 1, borderRadius: radius }} />
            </View>
          ))}
        </View>
      ))}
    </StatsCard>
  );
}

const s = StyleSheet.create({
  sub:         { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  legend:      { flexDirection: 'row', gap: 16 },
  legendItem:  { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  legendText:  { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  dot:         { width: 11, height: 11, borderRadius: 6 },
  hero:        { alignItems: 'center', paddingVertical: 22 },
  faces:       { flexDirection: 'row' },
  match:       { fontSize: 72, lineHeight: 80, fontWeight: '800', letterSpacing: -3.5, marginTop: 4 },
  matchLabel:  { fontSize: 20, fontWeight: '800', letterSpacing: -0.6, marginBottom: 3 },
  line:        { flexDirection: 'row', alignItems: 'center', gap: 8 },
  value:       { flex: 1, fontSize: 19, fontWeight: '800', letterSpacing: -0.5 },
  tug:         { height: 11, borderRadius: 6, overflow: 'hidden', flexDirection: 'row' },
  tens:        { flexDirection: 'row', gap: 8 },
  ten:         { flex: 1, maxWidth: '48%' },
  tenCover:    { width: '100%', aspectRatio: 1, borderRadius: 12 },
  bleed:       { marginHorizontal: -16 },
  artists:     { gap: 12, paddingHorizontal: 16 },
  artist:      { width: 80, alignItems: 'center', gap: 5 },
  artistName:  { fontSize: 13, fontWeight: '700' },
  liked:       { flexDirection: 'row', alignItems: 'center', gap: 11 },
  genre:       { fontSize: 15, fontWeight: '800', letterSpacing: -0.3 },
  genreLine:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
  genreBar:    { height: 11, borderRadius: 6 },
  genreShare:  { fontSize: 13, fontWeight: '800' },
  average:     { fontSize: 40, lineHeight: 46, fontWeight: '800', letterSpacing: -2 },
  spread:      { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: CHART_H },
  spreadCol:   { flex: 1, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  spreadBar:   { flex: 1, borderRadius: 4 },
  spreadLabel: { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '700' },
});
