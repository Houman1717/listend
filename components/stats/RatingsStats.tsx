import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { dangerOn } from '@/lib/coverColor';
import { effectiveRating } from '@/lib/effectiveRating';
import { countRatings, wholeRating } from '@/lib/volume';
import {
  AccentCard, ArtistPic, CardTitle, ColumnChart, Cover, CoverRow, PictureCard, ScoreLine, SeeAll, StatsCard, StatsHeading, StatsNote, plural, score, type StatsColors,
} from '@/components/stats/StatsKit';

export type AlbumGap = { album: LoggedAlbum; communityAvg: number; delta: number };
export type ArtistGap = { artist: string; mine: number; community: number; delta: number; albums: LoggedAlbum[] };

/** Ratings from other people before an album is compared with them. */
export const MIN_COMMUNITY = 10;
// Fewer such albums than this and "everyone else" says little.
const MIN_SHARED = 5;
const an = (n: number) => (n === 8 ? 'an 8' : `a ${n}`);

/** The average, next to what everyone else gives the same albums. */
export function AverageCard({ rated, communityAvgs, theirs, colors }: {
  /** Rated albums only. */
  rated: LoggedAlbum[];
  communityAvgs: Record<string, { avg: number; count: number }>;
  theirs: boolean;
  colors: StatsColors;
}) {
  const { average, mine, everyone, shared } = useMemo(() => {
    const mean = (n: number[]) => n.reduce((a, b) => a + b, 0) / Math.max(n.length, 1);
    const both = rated.filter(a => (communityAvgs[a.id]?.count ?? 0) >= MIN_COMMUNITY);
    return {
      average: mean(rated.map(effectiveRating)),
      mine: mean(both.map(effectiveRating)),
      everyone: mean(both.map(a => communityAvgs[a.id].avg)),
      shared: both.length,
    };
  }, [rated, communityAvgs]);
  const who = theirs ? 'They rate' : 'You rate';
  const compared = shared >= MIN_SHARED;
  const gap = mine - everyone;
  const title = !compared ? 'Average rating' : gap >= 0.3 ? `${who} high` : gap <= -0.3 ? `${who} low` : `${who} like everyone else`;
  return (
    <AccentCard colors={colors} style={s.average}>
      {c => (
        <>
          <Text style={[s.averageValue, { color: c.text }]}>{average.toFixed(1)}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.averageTitle, { color: c.text }]}>{title}</Text>
            <Text style={[s.sub, { color: c.subtext }]}>
              {compared ? `Everyone else gives them ${everyone.toFixed(1)}` : `Across ${plural(rated.length, 'rated album')}`}
            </Text>
          </View>
        </>
      )}
    </AccentCard>
  );
}

/** How many albums sit on each rating; tap one to see them. */
export function RatingsCard({ rated, theirs, onAlbumPress, colors }: {
  /** Rated albums only. */
  rated: LoggedAlbum[]; theirs: boolean; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  const counts = useMemo(() => countRatings(rated.map(effectiveRating)), [rated]);
  // The rating given most; a tie goes to the higher one.
  const peak = counts.reduce((best, n, i) => (n >= counts[best] ? i : best), 0) + 1;
  const [selected, setSelected] = useState(peak);
  useEffect(() => { setSelected(peak); }, [peak]);
  const shown = useMemo(
    () => rated.filter(a => wholeRating(effectiveRating(a)) === selected).sort((a, b) => b.dateLogged.localeCompare(a.dateLogged)),
    [rated, selected],
  );
  const halves = shown.some(a => effectiveRating(a) !== selected);
  return (
    <StatsCard colors={colors} style={{ gap: 14 }}>
      <CardTitle
        title={rated.length < 5 ? `${theirs ? 'Their' : 'Your'} ratings` : `${theirs ? 'They' : 'You'} give ${an(peak)} more than anything`}
        colors={colors}
      />
      <ColumnChart
        columns={counts.map((n, i) => ({
          key: i + 1, label: String(i + 1), value: n, text: n > 0 ? String(n) : '',
          cover: i + 1 === selected ? shown.find(a => a.artworkUrl)?.artworkUrl : null,
        }))}
        lit={selected}
        max={Math.max(...counts)}
        describe={c => `${plural(c.value, 'album')} rated ${c.key}`}
        onPress={key => () => setSelected(key)}
        colors={colors}
      />
      <View style={{ gap: 9 }}>
        <Text style={[s.rated, { color: colors.text }]}>Rated {selected}{halves ? ` or ${selected}.5` : ''}</Text>
        {shown.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.covers}>
            {shown.map(a => (
              <Pressable key={a.id} onPress={() => onAlbumPress(a)} accessibilityRole="button" accessibilityLabel={`${a.title} by ${a.artist}`} style={({ pressed }) => [s.coverItem, { opacity: pressed ? 0.7 : 1 }]}>
                <Cover uri={a.artworkUrl} colors={colors} style={s.cover} />
                <Text style={[s.coverTitle, { color: colors.text }]} numberOfLines={1}>{a.title}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          // As tall as the covers, so the page doesn't jump.
          <Text style={[s.sub, { color: colors.subtext, height: 107 }]}>No albums rated {selected}.</Text>
        )}
      </View>
    </StatsCard>
  );
}

/** Albums and artists scored well above or below everyone else. */
export function VersusEveryone({ loaded, higher, lower, artistsHigher, artistsLower, artistImages, name, theirs, onAlbumPress, onArtistPress, colors }: {
  /** False while everyone else's averages load. */
  loaded: boolean;
  /** Biggest gap first, like the rest. */
  higher: AlbumGap[]; lower: AlbumGap[];
  artistsHigher: ArtistGap[]; artistsLower: ArtistGap[];
  artistImages: Record<string, string>;
  /** "You", or the member's name. */
  name: string;
  theirs: boolean;
  onAlbumPress: (album: LoggedAlbum) => void;
  onArtistPress: (entry: ArtistGap) => void;
  colors: StatsColors;
}) {
  const [allArtists, setAllArtists] = useState(false);
  if (!loaded) {
    return (
      <StatsCard colors={colors} style={s.loading}>
        <ActivityIndicator size="small" color={colors.tint} />
        <Text style={[s.sub, { color: colors.subtext }]}>Comparing with everyone else…</Text>
      </StatsCard>
    );
  }
  const who = theirs ? 'They' : 'You';
  if (higher.length + lower.length + artistsHigher.length + artistsLower.length === 0) {
    return (
      <>
        <StatsHeading title={theirs ? 'Them and everyone else' : 'You and everyone else'} colors={colors} />
        <StatsNote text={`${who} haven’t disagreed with everyone else yet. An album shows here once ${MIN_COMMUNITY} other people have rated it and ${theirs ? 'their' : 'your'} score is at least 1 away.`} colors={colors} />
      </>
    );
  }
  const few = allArtists ? Infinity : 3;
  const artists = [...artistsHigher.slice(0, few), ...artistsLower.slice(0, few)];
  const total = artistsHigher.length + artistsLower.length;
  const red = dangerOn(colors.surface, colors.isDark, colors.text);
  return (
    <>
      {([['more', higher], ['less', lower]] as const).filter(([, list]) => list.length > 0).map(([key, list]) => (
        <View key={key} style={{ gap: 12 }}>
          <StatsHeading title={`${who} liked these ${key}${key === 'more' ? ' than most' : ''}`} sub={plural(list.length, 'album')} colors={colors} />
          <PictureCard uri={list[0].album.artworkUrl} size={116} label={`${theirs ? 'Their' : 'Your'} biggest one`} title={list[0].album.title} colors={colors} onPress={() => onAlbumPress(list[0].album)}>
            {c => (
              <View style={{ marginTop: 5, gap: 3 }}>
                <ScoreLine name={name} value={effectiveRating(list[0].album)} c={c} />
                <ScoreLine name="Everyone" value={list[0].communityAvg} c={c} />
              </View>
            )}
          </PictureCard>
          {list.length > 1 && (
            <CoverRow
              colors={colors}
              items={list.slice(1).map(({ album, communityAvg }) => ({
                key: album.id, uri: album.artworkUrl, title: album.title,
                strong: score(effectiveRating(album)), rest: ` vs ${score(communityAvg)}`,
                onPress: () => onAlbumPress(album),
              }))}
            />
          )}
        </View>
      ))}
      {artists.length > 0 && (
        <>
          <StatsHeading title="Same with artists" colors={colors} />
          <StatsCard colors={colors} style={{ gap: 14 }}>
            {artists.map(e => (
              <Pressable key={e.artist} onPress={() => onArtistPress(e)} accessibilityRole="button" style={({ pressed }) => [s.artist, { opacity: pressed ? 0.7 : 1 }]}>
                <ArtistPic name={e.artist} uri={artistImages[e.artist]} size={48} colors={colors} />
                <View style={{ flex: 1, gap: 1 }}>
                  <Text style={[s.artistName, { color: colors.text }]} numberOfLines={1}>{e.artist}</Text>
                  <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{name} {score(e.mine)} · Everyone {score(e.community)}</Text>
                </View>
                <Text style={[s.gap, { color: e.delta > 0 ? colors.tint : red }]}>{e.delta > 0 ? '+' : '−'}{Math.abs(e.delta).toFixed(1)}</Text>
              </Pressable>
            ))}
          </StatsCard>
          {(allArtists || total > artists.length) && (
            <SeeAll label={allArtists ? 'See less' : `See all ${total} artists`} colors={colors} onPress={() => setAllArtists(v => !v)} />
          )}
        </>
      )}
    </>
  );
}

const s = StyleSheet.create({
  sub:          { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  average:      { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 18 },
  averageValue: { fontSize: 56, lineHeight: 62, fontWeight: '800', letterSpacing: -3 },
  averageTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.6 },
  rated:        { fontSize: 15, fontWeight: '800' },
  bleed:        { marginHorizontal: -16 },
  covers:       { gap: 10, paddingHorizontal: 16 },
  coverItem:    { width: 84 },
  cover:        { width: 84, height: 84, borderRadius: 10 },
  coverTitle:   { fontSize: 13, lineHeight: 18, fontWeight: '700', marginTop: 5 },
  loading:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 26 },
  artist:       { flexDirection: 'row', alignItems: 'center', gap: 12 },
  artistName:   { fontSize: 15.5, fontWeight: '700' },
  gap:          { fontSize: 19, fontWeight: '800', letterSpacing: -0.4 },
});
