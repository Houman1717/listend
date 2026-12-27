import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { PillToggle } from '@/components/PillToggle';
import { buildDecadeBuckets, buildYearBuckets, type YearBucket } from '@/lib/releaseYears';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { accentHero, blend, textOn } from '@/lib/coverColor';
import { effectiveRating } from '@/lib/effectiveRating';
import { primaryGenre } from '@/lib/genres';
import { nearestHalf } from '@/lib/volume';
import { ArtistPic, CardTitle, ColumnChart, Cover, PictureCard, SeeAll, StatsCard, StatsHeading, StatsNote, plural, type StatsColors } from '@/components/stats/StatsKit';

type Ranking = 'listend' | 'rated';
const VIEWS: { key: Ranking; label: string }[] = [{ key: 'listend', label: 'Most Listend' }, { key: 'rated', label: 'Highest rated' }];

const SHORT: Record<string, string> = {
  'Hip-Hop / Rap': 'hip-hop', 'R&B / Soul': 'R&B', 'Indie / Alternative': 'indie',
  'Folk / Singer-Songwriter': 'folk', Latin: 'Latin', Afrobeats: 'Afrobeats',
};
/** A genre inside a sentence. */
export const genreWord = (genre: string) => SHORT[genre] ?? genre.toLowerCase();
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function Switch({ value, onChange, colors }: { value: Ranking; onChange: (v: Ranking) => void; colors: StatsColors }) {
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <PillToggle options={VIEWS} value={value} onChange={onChange} colors={{ tint: colors.tint, track: colors.surface, subtext: colors.subtext }} />
    </View>
  );
}

// ─── Genres ───────────────────────────────────────────────────────────────────

const TILES = 5;
const RATED = 6;

/** The genre mix as blocks: the bigger the block, the bigger the share. */
export function GenreTiles({ albums, onShowAlbums, onSeeAll, first = true, colors }: {
  albums: LoggedAlbum[];
  onShowAlbums: (title: string, albums: LoggedAlbum[]) => void;
  /** Opens the ranked list; without it the rest unfold here. */
  onSeeAll?: (view: Ranking) => void;
  /** At the top of a tab. */
  first?: boolean;
  colors: StatsColors;
}) {
  const [view, setView] = useState<Ranking>('listend');
  const [open, setOpen] = useState(false);
  const { listend, rated, total } = useMemo(() => {
    const by = new Map<string, LoggedAlbum[]>();
    for (const a of albums) {
      const g = primaryGenre(a);
      if (!g) continue;
      const list = by.get(g);
      if (list) list.push(a); else by.set(g, [a]);
    }
    const all = [...by].map(([genre, list]) => {
      const scored = list.filter(a => effectiveRating(a) > 0);
      return { genre, list, scored, avg: scored.length ? scored.reduce((n, a) => n + effectiveRating(a), 0) / scored.length : 0 };
    });
    return {
      listend: [...all].sort((a, b) => b.list.length - a.list.length),
      rated: all.filter(g => g.avg > 0).sort((a, b) => b.avg - a.avg),
      total: all.reduce((n, g) => n + g.list.length, 0),
    };
  }, [albums]);

  if (listend.length === 0) {
    return <><StatsHeading first={first} title="Genres" colors={colors} /><StatsNote text="No genres to show yet." colors={colors} /></>;
  }

  const top = listend[0];
  const share = (n: number) => Math.round((n / total) * 100);
  const title = view === 'rated' && rated.length > 0
    ? `${capital(genreWord(rated[0].genre))} rates highest`
    : top.list.length / total > 0.5 ? `Mostly ${genreWord(top.genre)}` : `${capital(genreWord(top.genre))} comes first`;

  const hero = accentHero(colors);
  const faces = [...top.list]
    .filter(a => a.artworkUrl)
    .sort((a, b) => effectiveRating(b) - effectiveRating(a))
    .filter((a, i, all) => all.findIndex(b => b.artist === a.artist) === i)
    .slice(0, 3);
  const rest = listend.slice(1, TILES);
  const tile = (i: number, half = false) => {
    const g = rest[i];
    if (!g) return null;
    // Each step fades towards the page, so the order reads without the numbers.
    const bg = blend(colors.tint, colors.background, [0.34, 0.56, 0.7, 0.7][i]);
    const ink = textOn(bg);
    return (
      <Pressable
        key={g.genre}
        onPress={() => onShowAlbums(g.genre, g.list)}
        accessibilityRole="button"
        accessibilityLabel={`${g.genre}, ${share(g.list.length)} percent`}
        style={({ pressed }) => [s.tile, { backgroundColor: bg, opacity: pressed ? 0.8 : 1 }, half ? { flex: 1 } : { flexGrow: i === 0 ? 1.35 : 1, flexBasis: 0 }]}>
        <Text style={[s.tileShare, { color: ink }]}>{share(g.list.length) || '<1'}%</Text>
        <Text style={[s.tileName, { color: ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{half ? g.genre.split(' / ')[0] : g.genre}</Text>
      </Pressable>
    );
  };

  return (
    <>
      <StatsHeading first={first} title={title} colors={colors} />
      <Switch value={view} onChange={setView} colors={colors} />
      {view === 'listend' ? (
        <View style={s.tiles}>
          <Pressable
            onPress={() => onShowAlbums(top.genre, top.list)}
            accessibilityRole="button"
            accessibilityLabel={`${top.genre}, ${share(top.list.length)} percent`}
            style={({ pressed }) => [s.tile, s.topTile, { backgroundColor: hero.bg, opacity: pressed ? 0.85 : 1 }]}>
            <View>
              <Text style={[s.topShare, { color: hero.text }]}>{share(top.list.length)}%</Text>
              <Text style={[s.topName, { color: hero.text }]} numberOfLines={2}>{top.genre}</Text>
            </View>
            <View style={s.topCovers}>
              {faces.map(a => <Cover key={a.id} uri={a.artworkUrl} colors={colors} style={s.topCover} />)}
            </View>
          </Pressable>
          {rest.length > 0 && (
            <View style={s.tileStack}>
              {tile(0)}
              {tile(1)}
              {rest.length > 2 && <View style={s.tileRow}>{tile(2, true)}{tile(3, true)}</View>}
            </View>
          )}
        </View>
      ) : (
        <StatsCard colors={colors} style={{ gap: 14 }}>
          {rated.length === 0 && <Text style={[s.sub, { color: colors.subtext }]}>Rate some albums to see the highest rated genres.</Text>}
          {rated.slice(0, open ? undefined : RATED).map(g => (
            <Pressable key={g.genre} onPress={() => onShowAlbums(g.genre, g.scored)} style={({ pressed }) => [s.ratedRow, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[s.ratedName, { color: colors.text }]} numberOfLines={1}>{g.genre}</Text>
              <SpeakerIcon rating={g.avg} offColor={colors.border} size={14} color={colors.tint} />
              <VolumeBars rating={nearestHalf(g.avg)} activeColor={colors.tint} inactiveColor={colors.border} heights={BARS} barWidth={3} gap={1.5} />
              <Text style={[s.ratedAvg, { color: colors.text }]}>{g.avg >= 9.95 ? '10' : g.avg.toFixed(1)}</Text>
            </Pressable>
          ))}
        </StatsCard>
      )}
      {view === 'listend' && open && listend.length > TILES && (
        <StatsCard colors={colors} style={{ gap: 14 }}>
          {listend.slice(TILES).map(g => (
            <Pressable key={g.genre} onPress={() => onShowAlbums(g.genre, g.list)} accessibilityRole="button" style={({ pressed }) => [s.ratedRow, { opacity: pressed ? 0.6 : 1 }]}>
              <Text style={[s.ratedName, { color: colors.text }]} numberOfLines={1}>{g.genre}</Text>
              <Text style={[s.ratedAvg, { color: colors.text }]}>{share(g.list.length) || '<1'}%</Text>
            </Pressable>
          ))}
        </StatsCard>
      )}
      {(view === 'listend' ? listend.length > TILES : rated.length > RATED) && (
        <SeeAll label={open ? 'See less' : `See all ${(view === 'listend' ? listend : rated).length} genres`} colors={colors} onPress={() => (onSeeAll ? onSeeAll(view) : setOpen(o => !o))} />
      )}
    </>
  );
}

// ─── Artists ──────────────────────────────────────────────────────────────────

const LISTED = 6;

/** Number 1 in their own colour, then the next few as a chart. */
export function TopArtists({ listend, listendTotal, rated, ratedTotal, view, onView, images, onArtist, onSeeAll, shown, theirs, colors }: {
  /** Artist and album count, most first. */
  listend: [string, number][];
  /** How many artists there are in all. */
  listendTotal: number;
  /** Artist and average, best first. */
  rated: [string, number][];
  ratedTotal: number;
  view: Ranking;
  onView: (v: Ranking) => void;
  images: Record<string, string>;
  onArtist: (artist: string, ratedOnly: boolean) => void;
  onSeeAll: () => void;
  /** How many to list, where "See all" adds more to the page instead of opening a list. */
  shown?: number;
  theirs: boolean;
  colors: StatsColors;
}) {
  const all = view === 'listend' ? listend : rated;
  const total = view === 'listend' ? listendTotal : ratedTotal;
  const [first, ...rest] = all.slice(0, shown ?? LISTED);
  // Bars start from the lowest rating shown minus a bit, or they'd all look full.
  const top = first?.[1] ?? 1;
  const size = (v: number) => (view === 'listend' ? v / top : Math.max(0.12, (v - 4) / Math.max(top - 4, 1)));
  const your = theirs ? 'Their' : 'Your';
  // Compared as shown, so two artists on "8.5" count as level.
  const level = all.filter(a => a[1].toFixed(1) === top.toFixed(1)).map(a => a[0]);
  const title = !first ? 'Top artists'
    : level.length > 2 ? 'A tie at the top'
    : level.length === 2 ? `${level[0]} and ${level[1]} ${view === 'rated' ? 'rate highest' : 'lead'}`
    : `${first[0]} ${view === 'rated' ? 'rates highest' : 'comes first'}`;
  return (
    <>
      <StatsHeading
        title={title}
        colors={colors}
      />
      <Switch value={view} onChange={onView} colors={colors} />
      {!first ? (
        <StatsCard colors={colors}>
          <Text style={[s.sub, { color: colors.subtext }]}>
            {view === 'listend' ? 'Log some albums to see the top artists.' : 'Rate at least 2 albums by an artist to see them here.'}
          </Text>
        </StatsCard>
      ) : (
        <>
          <PictureCard round uri={images[first[0]]} label={`${level.length > 1 ? 'Joint' : your} ${view === 'listend' ? 'most listend' : 'highest rated'} artist`} title={first[0]} colors={colors} onPress={() => onArtist(first[0], view === 'rated')}>
            {c => <Text style={[s.firstValue, { color: c.text }]}>{view === 'listend' ? plural(first[1], 'album') : `${first[1].toFixed(1)} average`}</Text>}
          </PictureCard>
          {rest.length > 0 && (
            <StatsCard colors={colors} style={{ gap: 12 }}>
              {rest.map(([name, v], i) => (
                <Pressable key={name} onPress={() => onArtist(name, view === 'rated')} style={({ pressed }) => [s.artistRow, { opacity: pressed ? 0.7 : 1 }]}>
                  <Text style={[s.rank, { color: colors.text }]}>{i + 2}</Text>
                  <ArtistPic name={name} uri={images[name]} size={46} colors={colors} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={[s.artistName, { color: colors.text }]} numberOfLines={1}>{name}</Text>
                    <View style={[s.artistBar, { backgroundColor: colors.tint, width: `${Math.min(1, size(v)) * 100}%` }]} />
                  </View>
                  <Text style={[s.artistValue, { color: colors.text }]}>{view === 'listend' ? v : v.toFixed(1)}</Text>
                </Pressable>
              ))}
            </StatsCard>
          )}
          {total > LISTED && (
            <SeeAll
              label={shown == null ? `See all ${total} artists` : shown >= total ? 'See less' : `See more, ${total - shown} left`}
              colors={colors}
              onPress={onSeeAll}
            />
          )}
        </>
      )}
    </>
  );
}

// ─── Release years ────────────────────────────────────────────────────────────

/** Albums by decade, or their average rating; a tapped decade opens its years. */
export function DecadesCard({ albums, theirs, onShowAlbums, colors }: {
  albums: LoggedAlbum[]; theirs: boolean; onShowAlbums: (title: string, albums: LoggedAlbum[]) => void; colors: StatsColors;
}) {
  const [view, setView] = useState<'albums' | 'ratings'>('albums');
  const [decade, setDecade] = useState<number | null>(null);
  const buckets = useMemo(() => (decade === null ? buildDecadeBuckets(albums) : buildYearBuckets(albums, decade)), [albums, decade]);
  if (buckets.length === 0) return <StatsNote text="Log some albums to see which years they’re from." colors={colors} />;

  const ratedIn = (b: YearBucket) => b.albums.filter(a => effectiveRating(a) > 0).length;
  const best = (list: YearBucket[], by: (b: YearBucket) => number) =>
    list.reduce<YearBucket | null>((top, b) => (by(b) > (top ? by(top) : 0) ? b : top), null);
  // Three rated albums to win, so one lone 10 can't.
  const sturdy = buckets.filter(b => ratedIn(b) >= 3);
  const peak = view === 'albums' ? best(buckets, b => b.count) : best(sturdy.length > 0 ? sturdy : buckets, b => b.avgRating);
  const total = buckets.reduce((n, b) => n + b.count, 0);
  const your = theirs ? 'their' : 'your';
  const title = !peak ? 'No ratings here yet'
    : view === 'ratings' ? (decade === null ? `The ${peak.label} rate highest` : `${peak.key} rates highest`)
    : decade !== null ? `${peak.key} comes first`
    : peak.count / total > 0.5 ? `More than half is from the ${peak.label}` : `The ${peak.label} come first`;
  const sub = !peak ? undefined
    : view === 'ratings' ? `${peak.avgRating.toFixed(1)} average across ${plural(ratedIn(peak), 'rated album')}`
    : `${peak.count} of ${your} ${plural(total, 'album')}${decade !== null ? ` from the ${decade}s` : ''}`;
  const inDecade = decade === null ? [] : albums.filter(a => a.year >= decade && a.year < decade + 10);

  return (
    <StatsCard colors={colors} style={{ gap: 14 }}>
      <CardTitle title={title} sub={sub} colors={colors} />
      <View style={s.decadeControls}>
        <PillToggle
          options={[{ key: 'albums', label: 'Albums' }, { key: 'ratings', label: 'Avg rating' }]}
          value={view}
          onChange={setView}
          colors={{ tint: colors.tint, track: colors.background, subtext: colors.subtext }}
        />
        {decade !== null && (
          <Pressable onPress={() => setDecade(null)} hitSlop={10} accessibilityRole="button" style={({ pressed }) => [s.back, { opacity: pressed ? 0.6 : 1 }]}>
            <FontAwesome name="chevron-left" size={11} color={colors.tint} />
            <Text style={{ color: colors.tint, fontSize: 14, fontWeight: '700' }}>All decades</Text>
          </Pressable>
        )}
      </View>
      <ColumnChart
        columns={buckets.map(b => ({
          key: b.key,
          label: decade === null ? `${String(b.key).slice(2)}s` : `’${String(b.key).slice(2)}`,
          value: view === 'albums' ? b.count : b.avgRating,
          text: view === 'albums' ? (b.count > 0 ? String(b.count) : '') : (b.avgRating > 0 ? b.avgRating.toFixed(1) : ''),
          cover: [...b.albums].filter(a => a.artworkUrl).sort((x, y) => effectiveRating(y) - effectiveRating(x))[0]?.artworkUrl,
        }))}
        lit={peak?.key ?? null}
        max={view === 'albums' ? Math.max(...buckets.map(b => b.count)) : 10}
        describe={c => `${c.key}${decade === null ? 's' : ''}, ${view === 'albums' ? plural(c.value, 'album') : `${c.value.toFixed(1)} average`}`}
        onPress={key => {
          if (decade === null) return () => setDecade(key);
          const list = buckets.find(b => b.key === key)?.albums ?? [];
          return list.length > 0 ? () => onShowAlbums(String(key), list) : undefined;
        }}
        colors={colors}
      />
      {decade === null
        ? <Text style={[s.sub, { color: colors.subtext }]}>Tap a decade to see its years</Text>
        : <SeeAll label={`See all ${plural(inDecade.length, 'album')} from the ${decade}s`} colors={colors} onPress={() => onShowAlbums(`${decade}s`, inDecade)} />}
    </StatsCard>
  );
}

const BARS = [4, 6, 7, 9, 10, 12, 13, 15, 16, 18];

const s = StyleSheet.create({
  sub:         { fontSize: 13.5, lineHeight: 19, fontWeight: '500' },
  tiles:       { flexDirection: 'row', gap: 8, height: 244 },
  tile:        { borderRadius: 18, padding: 12, justifyContent: 'center' },
  topTile:     { flex: 1.38, padding: 14, justifyContent: 'space-between' },
  topShare:    { fontSize: 44, lineHeight: 48, fontWeight: '800', letterSpacing: -2 },
  topName:     { fontSize: 17, lineHeight: 21, fontWeight: '800', letterSpacing: -0.4 },
  topCovers:   { flexDirection: 'row', gap: 6 },
  topCover:    { flex: 1, maxWidth: 62, aspectRatio: 1, borderRadius: 9 },
  tileStack:   { flex: 1, gap: 8 },
  tileRow:     { flexDirection: 'row', gap: 8, flexGrow: 1, flexBasis: 0 },
  tileShare:   { fontSize: 21, lineHeight: 25, fontWeight: '800', letterSpacing: -0.8 },
  tileName:    { fontSize: 13, fontWeight: '700' },
  ratedRow:    { flexDirection: 'row', alignItems: 'center', gap: 7 },
  ratedName:   { flex: 1, fontSize: 15, fontWeight: '700' },
  ratedAvg:    { minWidth: 34, textAlign: 'right', fontSize: 17, fontWeight: '800' },
  decadeControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  back:        { flexDirection: 'row', alignItems: 'center', gap: 6 },
  firstValue:  { fontSize: 15, fontWeight: '800', marginTop: 1 },
  artistRow:   { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rank:        { minWidth: 13, fontSize: 16, fontWeight: '800' },
  artistName:  { fontSize: 15, fontWeight: '700' },
  artistBar:   { height: 7, borderRadius: 4 },
  artistValue: { minWidth: 24, textAlign: 'right', fontSize: 18, fontWeight: '800' },
});
