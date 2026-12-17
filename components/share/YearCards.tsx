import { View, Text } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';
import { primaryGenre } from '@/lib/genres';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';
import VolumeBars from '@/components/VolumeBars';
import {
  CardColors, Frame, Cover, SectionLabel, PeriodCard, periodCardImages, coverAt, cardTitle, CARD_W,
} from '@/components/share/ShareCards';

// Year in Review as a set of story slides: the year, top albums, top artists,
// the year's sound (genre, decade, busiest month) and how you rate. Every
// slide is free: each post is an advert for Listend. A slide is left out when
// the year has too little behind it to say anything.
//
// Ratings are Volume, 1–10. Never stars.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

const INNER_W = CARD_W - 52;

export type YearSlide = {
  key: 'year' | 'albums' | 'artists' | 'sound' | 'ratings' | 'milestones';
  label: string;
  images: string[];
  render: (handle: string) => React.ReactNode;
  locked?: { title: string; onUnlock: () => void };
};

type ArtistRow = { name: string; count: number; photo?: string; cover?: string };

function uniqueById(albums: LoggedAlbum[]) {
  const seen = new Set<string>();
  return albums.filter(a => { if (seen.has(a.id)) return false; seen.add(a.id); return true; });
}

export function yearSlideData(albums: LoggedAlbum[], year: number, artistPhotos: Record<string, string>) {
  const byRating = (a: LoggedAlbum, b: LoggedAlbum) => effectiveRating(b) - effectiveRating(a)
    || new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime();

  const rated = albums.filter(a => effectiveRating(a) > 0);
  const topAlbums = uniqueById([...rated].sort(byRating)).slice(0, 5);

  // Artists by albums logged; each one's best-rated cover stands in for a photo.
  const artistMap = new Map<string, LoggedAlbum[]>();
  for (const a of albums) {
    if (!a.artist) continue;
    if (!artistMap.has(a.artist)) artistMap.set(a.artist, []);
    artistMap.get(a.artist)!.push(a);
  }
  const artists: ArtistRow[] = [...artistMap.entries()]
    .map(([name, list]) => ({
      name,
      count: uniqueById(list).length,
      photo: artistPhotos[name],
      cover: [...list].sort(byRating).find(a => a.artworkUrl)?.artworkUrl,
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  // Genres
  const genreCounts = new Map<string, number>();
  let tagged = 0;
  for (const a of albums) {
    const g = primaryGenre(a);
    if (!g) continue;
    tagged++;
    genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
  }
  const genres = [...genreCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([genre, count]) => ({ genre, count, pct: tagged ? Math.round(count / tagged * 100) : 0 }));

  // Release decades
  const decadeMap = new Map<number, LoggedAlbum[]>();
  for (const a of albums) {
    if (!a.year || a.year < 1900) continue;
    const d = Math.floor(a.year / 10) * 10;
    if (!decadeMap.has(d)) decadeMap.set(d, []);
    decadeMap.get(d)!.push(a);
  }
  const decadeEntry = [...decadeMap.entries()].sort((a, b) => b[1].length - a[1].length)[0];
  const datedCount = [...decadeMap.values()].reduce((s, l) => s + l.length, 0);
  const decade = decadeEntry ? {
    decade: decadeEntry[0],
    count: decadeEntry[1].length,
    pct: datedCount ? Math.round(decadeEntry[1].length / datedCount * 100) : 0,
    covers: uniqueById([...decadeEntry[1]].sort(byRating)).filter(a => a.artworkUrl).slice(0, 3).map(a => a.artworkUrl!),
  } : null;

  // Busiest month
  const monthly = Array(12).fill(0) as number[];
  for (const a of albums) monthly[new Date(a.dateLogged).getMonth()]++;
  const peakN = Math.max(...monthly);
  // Ties are named together ("July & October"), as the screen's chart does.
  const peakMonths = peakN > 0 ? monthly.map((n, i) => (n === peakN ? i : -1)).filter(i => i >= 0) : [];

  const newReleases = albums.filter(a => a.year === year).length;
  const relistens = albums.filter(a => a.isRelistened).length;

  // Ratings
  const dist = Array.from({ length: 10 }, (_, i) => rated.filter(a => effectiveRating(a) === i + 1).length);
  const goTo = dist.reduce((best, n, i) => (n > dist[best] ? i : best), 0) + 1;
  const avg = rated.length ? rated.reduce((s, a) => s + effectiveRating(a), 0) / rated.length : 0;
  const tens = dist[9];

  // Milestones: the first of the year, the biggest round numbers reached, and the latest.
  const byDate = [...albums].sort((a, b) => new Date(a.dateLogged).getTime() - new Date(b.dateLogged).getTime());
  const reached = [500, 250, 100, 50, 25, 10].filter(n => byDate.length >= n);
  const milestones: { label: string; album: LoggedAlbum }[] = [];
  if (byDate.length) milestones.push({ label: `First of ${year}`, album: byDate[0] });
  for (const n of reached.slice(0, 2).reverse()) milestones.push({ label: `${ordinal(n)} album`, album: byDate[n - 1] });
  if (byDate.length > 1 && !milestones.some(m => m.album === byDate[byDate.length - 1])) {
    milestones.push({ label: 'Latest', album: byDate[byDate.length - 1] });
  }

  return {
    milestones,
    albums, year, rated, topAlbums, artists, genres, decade, peakN, peakMonths,
    newReleases, relistens, dist, goTo, avg, tens,
  };
}

type Data = ReturnType<typeof yearSlideData>;

function ordinal(n: number) {
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${s}`;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; };

function Heading({ eyebrow, children, colors }: { eyebrow: string; children: string; colors: CardColors }) {
  return (
    <View>
      <SectionLabel colors={colors}>{eyebrow}</SectionLabel>
      <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8, lineHeight: 34, marginTop: -2 }}>
        {children}
      </Text>
    </View>
  );
}

function Volume({ rating, colors, big }: { rating: number; colors: CardColors; big?: boolean }) {
  const h = big ? [4, 5, 6.5, 8, 9.5, 11, 12.5, 14, 15.5, 17] : [3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: big ? 7 : 5 }}>
      <FontAwesome name="volume-up" size={big ? 14 : 11} color={colors.tint} />
      <VolumeBars rating={rating} activeColor={colors.tint} inactiveColor={colors.subtext + '40'}
        heights={h} barWidth={big ? 3 : 2.5} gap={big ? 2 : 1.5} />
      <Text style={{ color: colors.tint, fontSize: big ? 17 : 13.5, fontWeight: '800', lineHeight: big ? 18 : 14, marginBottom: -1 }}>{rating}</Text>
      {big && (
        <Text style={{ color: colors.subtext, fontSize: 13.5, lineHeight: 18, marginBottom: -1 }} numberOfLines={1}>
          · {RATING_LABELS[rating] ?? ''}
        </Text>
      )}
    </View>
  );
}

// ─── Top albums ───────────────────────────────────────────────────────────────

const TOP_HERO = 124;
const TOP_ROW = 54;

function TopAlbumsCard({ d, colors, handle }: { d: Data; colors: CardColors; handle: string }) {
  const [first, ...rest] = d.topAlbums;
  return (
    <Frame colors={colors} handle={handle}>
      <Heading eyebrow={`MY ${d.year}`} colors={colors}>{'Top albums\nof the year'}</Heading>
      <View style={{ flexDirection: 'row', gap: 14, marginTop: 20, alignItems: 'center' }}>
        <View>
          <Cover url={first.artworkUrl} size={TOP_HERO} colors={colors} radius={8} />
          <View style={{
            position: 'absolute', top: -8, left: -8, width: 28, height: 28, borderRadius: 14,
            backgroundColor: colors.tint, alignItems: 'center', justifyContent: 'center',
          }}>
            <Text style={{ color: colors.background, fontSize: 15, fontWeight: '900' }}>1</Text>
          </View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: colors.text, fontSize: 19, fontWeight: '800', letterSpacing: -0.4 }} numberOfLines={3}>{cardTitle(first.title)}</Text>
          <Text style={{ color: colors.subtext, fontSize: 13.5, marginTop: 3 }} numberOfLines={1}>{first.artist}</Text>
          <View style={{ marginTop: 10 }}><Volume rating={effectiveRating(first)} colors={colors} big /></View>
        </View>
      </View>
      <View style={{ marginTop: 18, gap: 10 }}>
        {rest.map((a, i) => (
          <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ color: colors.tint, fontSize: 17, fontWeight: '800', width: 14 }}>{i + 2}</Text>
            <Cover url={a.artworkUrl} size={TOP_ROW} colors={colors} radius={5} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>{cardTitle(a.title)}</Text>
              <Text style={{ color: colors.subtext, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>{a.artist}</Text>
            </View>
            <Volume rating={effectiveRating(a)} colors={colors} />
          </View>
        ))}
      </View>
    </Frame>
  );
}

// ─── Top artists ──────────────────────────────────────────────────────────────

function ArtistImage({ a, size, colors }: { a: ArtistRow; size: number; colors: CardColors }) {
  return <Cover url={a.photo ?? a.cover} size={size} colors={colors} radius={size / 2} />;
}

const albumsWord = (n: number) => `${n} ${n === 1 ? 'album' : 'albums'}`;

function TopArtistsCard({ d, colors, handle }: { d: Data; colors: CardColors; handle: string }) {
  const [first, ...rest] = d.artists;
  return (
    <Frame colors={colors} handle={handle}>
      <Heading eyebrow={`MY ${d.year}`} colors={colors}>{'Most logged\nartists'}</Heading>
      <View style={{ alignItems: 'center', marginTop: 20 }}>
        <ArtistImage a={first} size={TOP_HERO} colors={colors} />
        <Text style={{ color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.4, marginTop: 10, textAlign: 'center' }} numberOfLines={1}>
          {first.name}
        </Text>
        <Text style={{ color: colors.tint, fontSize: 13.5, fontWeight: '700', marginTop: 2 }}>{albumsWord(first.count)}</Text>
      </View>
      <View style={{ marginTop: 16, gap: 9 }}>
        {rest.map((a, i) => (
          <View key={a.name} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ color: colors.tint, fontSize: 17, fontWeight: '800', width: 14 }}>{i + 2}</Text>
            <ArtistImage a={a} size={44} colors={colors} />
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700', flex: 1 }} numberOfLines={1}>{a.name}</Text>
            <Text style={{ color: colors.subtext, fontSize: 12.5 }}>{albumsWord(a.count)}</Text>
          </View>
        ))}
      </View>
    </Frame>
  );
}

// ─── Sound ────────────────────────────────────────────────────────────────────

function Fact({ icon, title, sub, colors, right }: {
  icon: string; title: string; sub?: string; colors: CardColors; right?: React.ReactNode;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: colors.tint + '22', alignItems: 'center', justifyContent: 'center' }}>
        <FontAwesome name={icon as any} size={14} color={colors.tint} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 }} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={{ color: colors.subtext, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>{sub}</Text>}
      </View>
      {right}
    </View>
  );
}

function SoundCard({ d, colors, handle }: { d: Data; colors: CardColors; handle: string }) {
  const top = d.genres[0];
  const { peakN, peakMonths } = d;
  const older = d.albums.length - d.newReleases;
  return (
    <Frame colors={colors} handle={handle}>
      <Heading eyebrow={`MY ${d.year}`} colors={colors}>{'What my year\nsounded like'}</Heading>

      {top && (
        <View style={{ marginTop: 22 }}>
          <Text style={{ color: colors.subtext, fontSize: 13 }}>Top genre</Text>
          <Text style={{ color: colors.tint, fontSize: 32, fontWeight: '800', letterSpacing: -0.8, marginTop: 1 }} numberOfLines={1} adjustsFontSizeToFit>
            {top.genre}
          </Text>
          <View style={{ marginTop: 12, gap: 8 }}>
            {d.genres.map((g, i) => (
              <View key={g.genre} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text style={{ color: i === 0 ? colors.text : colors.subtext, fontSize: 12.5, fontWeight: '700', width: 112 }} numberOfLines={1}>{g.genre}</Text>
                <View style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: colors.surface, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.max(g.pct, 3)}%`, height: 8, borderRadius: 4, backgroundColor: i === 0 ? colors.tint : colors.subtext + '88' }} />
                </View>
                <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: '700', width: 32, textAlign: 'right' }}>{g.pct}%</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      <View style={{ marginTop: top ? 24 : 22, gap: 16 }}>
        {d.decade && (
          <Fact icon="history" colors={colors}
            title={`I lived in the ${d.decade.decade}s`}
            sub={`${albumsWord(d.decade.count)} · ${d.decade.pct}% of my year`}
            right={
              <View style={{ flexDirection: 'row' }}>
                {d.decade.covers.map((u, i) => (
                  <View key={i} style={{ marginLeft: i ? -14 : 0, borderRadius: 5, borderWidth: 1.5, borderColor: colors.background }}>
                    <Cover url={u} size={34} colors={colors} radius={4} />
                  </View>
                ))}
              </View>
            } />
        )}
        {peakN > 0 && peakMonths.length <= 2 && (
          <Fact icon="calendar" colors={colors}
            title={peakMonths.length === 1
              ? `Busiest month: ${MONTHS[peakMonths[0]]}`
              : `Busiest: ${MONTHS[peakMonths[0]]} & ${MONTHS[peakMonths[1]]}`}
            sub={`${albumsWord(peakN)} logged${peakMonths.length > 1 ? ' in each' : ''}`} />
        )}
        <Fact icon="star-o" colors={colors}
          title={`${d.newReleases} new ${d.newReleases === 1 ? 'release' : 'releases'}`}
          sub={`from ${d.year}, and ${older} older ${older === 1 ? 'album' : 'albums'}`} />
        {d.relistens > 0 && (
          <Fact icon="repeat" colors={colors}
            title={`${d.relistens} ${d.relistens === 1 ? 're-listen' : 're-listens'}`}
            sub="albums I went back to" />
        )}
      </View>
    </Frame>
  );
}

// ─── Ratings ──────────────────────────────────────────────────────────────────

const CHART_H = 150;

function RatingsCard({ d, colors, handle }: { d: Data; colors: CardColors; handle: string }) {
  const max = Math.max(...d.dist, 1);
  const gap = 5;
  const colW = (INNER_W - gap * 9) / 10;
  const goToPct = d.rated.length ? Math.round(d.dist[d.goTo - 1] / d.rated.length * 100) : 0;
  return (
    <Frame colors={colors} handle={handle}>
      <Heading eyebrow={`MY ${d.year}`} colors={colors}>{'How I rated\nmy year'}</Heading>

      <View style={{ marginTop: 20 }}>
        <Text style={{ color: colors.subtext, fontSize: 13 }}>My go-to rating</Text>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 2 }}>
          <Text style={{ color: colors.tint, fontSize: 52, fontWeight: '800', letterSpacing: -1.5, lineHeight: 56 }}>{d.goTo}</Text>
          <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', letterSpacing: -0.4 }}>{RATING_LABELS[d.goTo] ?? ''}</Text>
        </View>
        <Text style={{ color: colors.subtext, fontSize: 12.5 }}>{goToPct}% of my ratings · out of 10</Text>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap, height: CHART_H, marginTop: 20 }}>
        {d.dist.map((n, i) => {
          const peak = i + 1 === d.goTo;
          return (
            <View key={i} style={{ width: colW, alignItems: 'center', justifyContent: 'flex-end', height: CHART_H }}>
              {n > 0 && (
                <Text style={{ color: peak ? colors.tint : colors.subtext, fontSize: 10, fontWeight: '700', marginBottom: 3 }}>{n}</Text>
              )}
              <View style={{
                width: colW, borderRadius: 4,
                height: n > 0 ? Math.max(4, (n / max) * (CHART_H - 18)) : 3,
                backgroundColor: peak ? colors.tint : n > 0 ? colors.subtext + '66' : colors.subtext + '22',
              }} />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap, marginTop: 6 }}>
        {d.dist.map((_, i) => (
          <Text key={i} style={{ width: colW, textAlign: 'center', color: i + 1 === d.goTo ? colors.tint : colors.subtext, fontSize: 11, fontWeight: '700' }}>{i + 1}</Text>
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 12, marginTop: 22 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }}>{d.avg.toFixed(1)}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12 }}>average</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }}>{d.rated.length}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12 }}>albums rated</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5 }}>{d.tens}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12 }}>{d.tens === 1 ? 'Timeless 10' : 'Timeless 10s'}</Text>
        </View>
      </View>
    </Frame>
  );
}

// ─── Milestones (Pro) ─────────────────────────────────────────────────────────

const MILE_COVER = 130;

function MilestonesCard({ d, colors, handle }: { d: Data; colors: CardColors; handle: string }) {
  return (
    <Frame colors={colors} handle={handle}>
      <Heading eyebrow={`MY ${d.year}`} colors={colors}>{'Milestones\nof my year'}</Heading>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 16, marginTop: 20 }}>
        {d.milestones.map(m => (
          <View key={m.label} style={{ width: (INNER_W - 14) / 2 }}>
            <Cover url={m.album.artworkUrl} size={MILE_COVER} colors={colors} radius={7} />
            <Text style={{ color: colors.tint, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginTop: 8 }} numberOfLines={1}>
              {m.label.toUpperCase()}
            </Text>
            <Text style={{ color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 2 }} numberOfLines={1}>{cardTitle(m.album.title)}</Text>
            <Text style={{ color: colors.subtext, fontSize: 12 }} numberOfLines={1}>{m.album.artist} · {shortDate(m.album.dateLogged)}</Text>
          </View>
        ))}
      </View>
    </Frame>
  );
}

// ─── The set ──────────────────────────────────────────────────────────────────

const urls = (xs: (string | undefined)[], pt: number) =>
  xs.map(u => coverAt(u, pt)).filter((u): u is string => !!u);

/**
 * The slides this year has enough data for, in story order. The last one,
 * Milestones, is Pro's: free users see it locked, with an unlock button.
 */
export function yearSlides(
  albums: LoggedAlbum[], year: number, colors: CardColors, artistPhotos: Record<string, string>,
  pro: { isPro: boolean; onUnlock: () => void },
): YearSlide[] {
  const d = yearSlideData(albums, year, artistPhotos);
  const slides: YearSlide[] = [{
    key: 'year', label: 'Your year',
    images: periodCardImages(albums, true),
    render: handle => <PeriodCard title={`My ${year}\nin music`} albums={albums} full colors={colors} handle={handle} />,
  }];
  if (d.topAlbums.length >= 3) slides.push({
    key: 'albums', label: 'Top albums',
    images: [...urls([d.topAlbums[0]?.artworkUrl], TOP_HERO), ...urls(d.topAlbums.slice(1).map(a => a.artworkUrl), TOP_ROW)],
    render: handle => <TopAlbumsCard d={d} colors={colors} handle={handle} />,
  });
  // "Most logged" means nothing when every artist has one album.
  if (d.artists.length >= 3 && d.artists[0].count >= 2) slides.push({
    key: 'artists', label: 'Top artists',
    images: [...urls([d.artists[0].photo ?? d.artists[0].cover], TOP_HERO), ...urls(d.artists.slice(1).map(a => a.photo ?? a.cover), 44)],
    render: handle => <TopArtistsCard d={d} colors={colors} handle={handle} />,
  });
  if (d.albums.length >= 5 && (d.genres.length > 0 || d.decade)) slides.push({
    key: 'sound', label: 'Your sound',
    images: urls(d.decade?.covers ?? [], 34),
    render: handle => <SoundCard d={d} colors={colors} handle={handle} />,
  });
  if (d.rated.length >= 5) slides.push({
    key: 'ratings', label: 'Your ratings',
    images: [],
    render: handle => <RatingsCard d={d} colors={colors} handle={handle} />,
  });
  if (d.milestones.length >= 3) slides.push({
    key: 'milestones', label: pro.isPro ? 'Milestones · Pro' : 'Milestones · Pro bonus',
    images: urls(d.milestones.map(m => m.album.artworkUrl), MILE_COVER),
    render: handle => <MilestonesCard d={d} colors={colors} handle={handle} />,
    locked: pro.isPro ? undefined : { title: 'Your milestones', onUnlock: pro.onUnlock },
  });
  return slides;
}
