import { useMemo } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { accentHero, textOn } from '@/lib/coverColor';
import { useCoverColors } from '@/hooks/useCoverColors';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import type { FlippedRecord } from '@/context/FlipContext';
import { libraryFinder, artistKey } from '@/lib/albumMatch';
import { effectiveRating } from '@/lib/effectiveRating';
import { primaryGenre } from '@/lib/genres';
import { bestFlipStreak, currentFlipStreak } from '@/lib/flipStreak';
import { CoverFan, fanCovers } from '@/components/CoverFan';
import { ReviewHero } from '@/components/ReviewHero';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';
import { StreakRecord } from '@/components/StreakRecord';

// My Stats' Flip a Record card: how often you follow through on a flip, how
// far the flips have pushed your taste, your streaks, and whether the dice
// pick better than you do.
//
// Everything about the album itself (cover, rating, genre, when it was logged)
// comes from the library entry the flip matches — the flip row only knows the
// pool's spelling. Same loose matcher as the pool-progress counts.

const MIN_RATED_TO_COMPARE = 3;   // rated flips before "vs your picks" means anything
const BEST_FINDS = 8;
const MIN_FOR_PACE = 3;           // logged flips before a usual time to log means anything
const MONTHS_SHOWN = 6;
const DAY = 24 * 60 * 60 * 1000;
const COVER = 104;

const decadeOf = (year: number) => (year > 0 ? `${Math.floor(year / 10) * 10}s` : undefined);

type Seen = { id: string; t: number };
const addSeen = (m: Map<string, Seen[]>, key: string | undefined, seen: Seen) => {
  if (!key) return;
  const list = m.get(key);
  if (list) list.push(seen); else m.set(key, [seen]);
};

type Colors = { tint: string; text: string; subtext: string; muted: string; cardBg: string; cardBorder: string };
type Page = { tint: string; background: string; text: string; hero?: string };

export function FlipStatsCard({
  history, albums, isOwn, onAlbumPress, onShowAlbums, onShowArtists, onStartFlipping, onOpenTrophies, colors, page,
}: {
  history: FlippedRecord[];        // newest first
  albums: LoggedAlbum[];           // the whole library
  isOwn: boolean;                  // "you" vs "they" in the copy
  onAlbumPress: (album: LoggedAlbum) => void;
  onShowAlbums: (title: string, albums: LoggedAlbum[]) => void;
  /** The artists a flip introduced, each with the flipped album that did it. */
  onShowArtists: (artists: LoggedAlbum[]) => void;
  /** Own stats with no flips yet: the button to go and flip one. */
  onStartFlipping?: () => void;
  /** The flips page, with every streak level. */
  onOpenTrophies: () => void;
  colors: Colors;
  /** The page's own colours, for the solid blocks. */
  page: Page;
}) {
  const hero = accentHero(page);
  const stats = useMemo(() => {
    const logged  = history.filter(r => r.status === 'logged');
    const skipped = history.filter(r => r.status === 'didnt_listen').length;
    const waiting = history.filter(r => r.status === 'pending').length;
    const decided = logged.length + skipped;

    // Flip → the library entry it became (oldest flip first, so "first ever"
    // genres/decades are credited to the flip that actually opened them).
    const find = libraryFinder(albums);
    const flipped: { flip: FlippedRecord; album: LoggedAlbum }[] = [];
    for (const flip of [...logged].reverse()) {
      const album = find({ title: flip.title, artist: flip.artist });
      if (album && !flipped.some(f => f.album.id === album.id)) flipped.push({ flip, album });
    }
    const flippedIds = new Set(flipped.map(f => f.album.id));

    // Did you have anything like this before the flip? Only albums logged
    // before the flip count — the flipped album itself never does. Each map
    // holds every album's log time per artist/genre/decade, oldest first, so
    // the check reads at most two entries instead of scanning the library.
    const byArtist = new Map<string, Seen[]>(), byGenre = new Map<string, Seen[]>(), byDecade = new Map<string, Seen[]>();
    for (const a of albums) {
      const seen = { id: a.id, t: new Date(a.dateLogged).getTime() };
      addSeen(byArtist, artistKey(a.artist), seen);
      addSeen(byGenre, primaryGenre(a), seen);
      addSeen(byDecade, decadeOf(a.year), seen);
    }
    for (const m of [byArtist, byGenre, byDecade]) for (const list of m.values()) list.sort((x, y) => x.t - y.t);
    const hadBefore = (m: Map<string, Seen[]>, key: string, flip: FlippedRecord, self: LoggedAlbum) => {
      const first = (m.get(key) ?? []).find(e => e.id !== self.id);
      return !!first && first.t < flip.flippedAt;
    };

    const newArtists: LoggedAlbum[] = [];
    const newGenres = new Map<string, LoggedAlbum>();
    const newDecades = new Map<string, LoggedAlbum>();
    for (const { flip, album } of flipped) {
      const key = artistKey(album.artist);
      if (key && !hadBefore(byArtist, key, flip, album)) newArtists.push(album);
      const genre = primaryGenre(album);
      if (genre && !newGenres.has(genre) && !hadBefore(byGenre, genre, flip, album)) newGenres.set(genre, album);
      const decade = decadeOf(album.year || flip.year);
      if (decade && !newDecades.has(decade) && !hadBefore(byDecade, decade, flip, album)) newDecades.set(decade, album);
    }

    // Flips vs everything you picked yourself.
    const avg = (rs: number[]) => (rs.length ? rs.reduce((s, r) => s + r, 0) / rs.length : 0);
    const flipRatings  = flipped.map(f => effectiveRating(f.album)).filter(r => r > 0);
    const otherRatings = albums.filter(a => !flippedIds.has(a.id)).map(effectiveRating).filter(r => r > 0);
    const flipAvg  = avg(flipRatings);
    const otherAvg = avg(otherRatings);

    const bestFinds = flipped
      .map(f => f.album)
      .filter(a => effectiveRating(a) > 0)
      .sort((a, b) => effectiveRating(b) - effectiveRating(a))
      .slice(0, BEST_FINDS);

    // How long a flip usually waits before it's logged, in whole days. A listen
    // dated before the flip says nothing about that, so it's left out.
    const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
    const waits = flipped
      .map(f => Math.round((midnight(Date.parse(f.album.dateLogged)) - midnight(f.flip.flippedAt)) / DAY))
      .filter(d => d >= 0)
      .sort((a, b) => a - b);
    const usualWait = waits.length >= MIN_FOR_PACE ? waits[Math.floor((waits.length - 1) / 2)] : null;

    // Flips a month, and how many of them were logged.
    const now = new Date();
    const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (MONTHS_SHOWN - 1 - i), 1);
      return { key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleString('en', { month: 'short' }), month: d.getMonth(), flips: 0 };
    });
    const byMonth = new Map(months.map(m => [m.key, m]));
    for (const r of history) {
      const d = new Date(r.flippedAt);
      const m = byMonth.get(`${d.getFullYear()}-${d.getMonth()}`);
      if (m) m.flips++;
    }

    // The decade their flips rate highest in.
    const decades = new Map<string, number[]>();
    for (const { flip, album } of flipped) {
      const decade = decadeOf(album.year || flip.year), rating = effectiveRating(album);
      if (decade && rating > 0) decades.set(decade, [...(decades.get(decade) ?? []), rating]);
    }
    const topDecade = [...decades.entries()]
      .filter(([, rs]) => rs.length >= MIN_RATED_TO_COMPARE)
      .map(([label, rs]) => ({ label, avg: avg(rs), count: rs.length }))
      .sort((a, b) => b.avg - a.avg)[0];

    return {
      usualWait, topDecade,
      months, monthsUsed: months.filter(m => m.flips > 0).length,
      share: albums.length > 0 ? Math.round((flipped.length / albums.length) * 100) : 0,
      logged: logged.length, skipped, waiting, decided,
      followPct: decided > 0 ? Math.round((logged.length / decided) * 100) : 0,
      flippedAlbums: flipped.map(f => f.album).reverse(),   // newest first for lists
      newArtists: newArtists.reverse(),
      newGenres: [...newGenres.entries()],
      newDecades: [...newDecades.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      flipAvg, otherAvg, ratedFlips: flipRatings.length, hasOthers: otherRatings.length > 0,
      bestFinds,
      best: bestFlipStreak(history),
      current: currentFlipStreak(history),
    };
  }, [history, albums]);

  const you = isOwn ? 'You' : 'They';
  const your = isOwn ? 'your' : 'their';

  if (history.length === 0) {
    if (!isOwn) return null;
    return (
      <View style={[s.card, { backgroundColor: colors.cardBg }]}>
        <Text style={[s.title, { color: colors.text }]}>Flip a Record</Text>
        <Text style={[s.headline, { color: colors.text }]}>No flips yet</Text>
        <Text style={[s.sub, { color: colors.subtext }]}>
          Flip a record and log it to see how far it takes your taste.
        </Text>
        {onStartFlipping && (
          <Pressable onPress={onStartFlipping} style={({ pressed }) => [s.cta, { backgroundColor: colors.tint, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name="random" size={13} color={textOn(colors.tint)} />
            <Text style={[s.ctaText, { color: textOn(colors.tint) }]}>Flip a record</Text>
          </Pressable>
        )}
      </View>
    );
  }

  const diff = stats.flipAvg - stats.otherAvg;
  const showCompare = stats.ratedFlips >= MIN_RATED_TO_COMPARE && stats.hasOthers;
  const [bestFind, ...moreFinds] = stats.bestFinds;
  const busiest = stats.months.reduce((a, b) => (b.flips > a.flips ? b : a));
  const firsts = [...stats.newGenres, ...stats.newDecades];
  const oneIn = stats.share >= 40 ? `${stats.share}%` : `1 in ${Math.max(2, Math.round(100 / Math.max(stats.share, 1)))}`;
  const card = [s.card, { backgroundColor: colors.cardBg }];

  return (
    <View style={s.stack}>
      <Text style={[s.heading, { color: colors.text }]} accessibilityRole="header">Flip a Record</Text>

      {/* Everything flipping has given them, in covers */}
      <ReviewHero
        label="Flip a Record"
        albums={stats.flippedAlbums}
        value={stats.logged}
        caption={stats.logged === 1 ? 'album found by flipping' : 'albums found by flipping'}
        note={stats.decided > 0 ? `${stats.followPct}% logged, ${stats.skipped} skipped` : `${stats.waiting} waiting to be logged`}
        onPress={stats.flippedAlbums.length > 0 ? () => onShowAlbums('Flipped & logged', stats.flippedAlbums) : undefined}
        colors={page}
      />

      {bestFind && <BestFind album={bestFind} label={isOwn ? 'Your best find' : 'Their best find'} fallback={page} onPress={() => onAlbumPress(bestFind)} />}

      {moreFinds.length > 0 && (
        <View style={card}>
          <Text style={[s.title, { color: colors.text }]}>More good flips</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.findsBleed} contentContainerStyle={s.finds}>
            {moreFinds.map(album => (
              <Pressable key={album.id} onPress={() => onAlbumPress(album)} style={({ pressed }) => ({ width: COVER, opacity: pressed ? 0.7 : 1 })}>
                {album.artworkUrl
                  ? <ExpoImage source={{ uri: album.artworkUrl }} style={s.cover} contentFit="cover" cachePolicy="disk" />
                  : <View style={[s.cover, { backgroundColor: album.coverColor || colors.cardBorder }]} />}
                <View style={[s.rating, { backgroundColor: colors.tint }]}>
                  <Text style={[s.ratingText, { color: textOn(colors.tint) }]}>{effectiveRating(album)}</Text>
                </View>
                <Text style={[s.findTitle, { color: colors.text }]} numberOfLines={1}>{album.title}</Text>
                <Text style={[s.findArtist, { color: colors.subtext }]} numberOfLines={1}>{album.artist}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}

      {/* What they'd never logged anything from until a flip */}
      {stats.newArtists.length > 0 && (
        <Pressable onPress={() => onShowArtists(stats.newArtists)} accessibilityRole="button" style={({ pressed }) => [...card, s.artists, { opacity: pressed ? 0.75 : 1 }]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.huge, { color: colors.text }]}>{stats.newArtists.length}</Text>
            <Text style={[s.title, { color: colors.text }]}>{stats.newArtists.length === 1 ? 'new artist' : 'new artists'}</Text>
            <Text style={[s.sub, { color: colors.subtext }]}>{you} first heard {stats.newArtists.length === 1 ? 'them' : 'them all'} on a flip</Text>
          </View>
          <CoverFan covers={fanCovers(stats.newArtists)} size={74} ring={colors.cardBg} />
        </Pressable>
      )}
      {firsts.length > 0 && (
        <View style={card}>
          <Text style={[s.title, { color: colors.text }]}>{isOwn ? 'Your first taste of' : 'Their first taste of'}</Text>
          <View style={s.chips}>
            {firsts.map(([label, album]) => (
              <Pressable key={label} onPress={() => onAlbumPress(album)} accessibilityRole="button" style={({ pressed }) => [s.chip, { backgroundColor: colors.cardBorder, opacity: pressed ? 0.7 : 1 }]}>
                {album.artworkUrl ? <ExpoImage source={{ uri: album.artworkUrl }} style={s.chipCover} contentFit="cover" cachePolicy="disk" /> : null}
                <Text style={[s.chipText, { color: colors.text }]} numberOfLines={1}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}

      {/* Flips against what they picked themselves: the winner gets the colour */}
      {showCompare && (
        <View style={card}>
          <Text style={[s.title, { color: colors.text }]}>
            {diff >= 0.3 ? 'The flips pick better than ' + (isOwn ? 'you' : 'they do')
              : diff <= -0.3 ? (isOwn ? 'You pick better than the flips' : 'They pick better than the flips')
              : 'Flips are as good as ' + your + ' own picks'}
          </Text>
          <View style={s.pair}>
            <Side value={stats.flipAvg} label="Flips" wins={diff >= 0.3} colors={colors} hero={hero} />
            <Side value={stats.otherAvg} label={isOwn ? 'Your picks' : 'Their picks'} wins={diff <= -0.3} colors={colors} hero={hero} />
          </View>
          <Text style={[s.sub, { color: colors.subtext, textAlign: 'center' }]}>Average rating out of 10</Text>
        </View>
      )}

      <Pressable onPress={onOpenTrophies} accessibilityRole="button" style={({ pressed }) => [...card, s.streak, { opacity: pressed ? 0.75 : 1 }]}>
        <StreakRecord streak={stats.best} size={78} behind={colors.cardBg} />
        <View style={{ flex: 1 }}>
          <Text style={[s.title, { color: colors.text }]}>{stats.best > 0 ? `Best streak: ${stats.best} in a row` : 'No streak yet'}</Text>
          <Text style={[s.sub, { color: colors.subtext }]}>
            {stats.best === 0 ? 'Log a flip to start one' : stats.current === stats.best ? 'Still going' : stats.current > 0 ? `On ${stats.current} right now` : 'Not on one right now'}
          </Text>
          <Text style={[s.linkText, { color: colors.text }]}>See the trophy room</Text>
        </View>
        <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
      </Pressable>

      {stats.flippedAlbums.length > 0 && (
        <View style={s.tiles}>
          {stats.usualWait != null && (
            <Tile value={stats.usualWait === 0 ? 'Same day' : stats.usualWait === 1 ? '1 day' : `${stats.usualWait} days`} label={stats.usualWait === 0 ? `is when ${isOwn ? 'you' : 'they'} usually log a flip` : 'is the usual wait from flip to log'} colors={colors} />
          )}
          <Tile value={oneIn} label={`of the albums ${isOwn ? 'you’ve' : 'they’ve'} logged came from a flip`} colors={colors} />
          {stats.topDecade && <Tile value={stats.topDecade.label} label={`is ${your} best flip decade, rated ${stats.topDecade.avg.toFixed(1)} on average`} colors={colors} />}
        </View>
      )}

      {stats.monthsUsed > 1 && (
        <View style={card}>
          <Text style={[s.title, { color: colors.text }]}>{MONTH_NAMES[busiest.month]} was {your} biggest month</Text>
          <MonthBars months={stats.months} busiest={busiest.key} colors={colors} />
        </View>
      )}
    </View>
  );
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// The flip they rated highest, in its cover's colour.
function BestFind({ album, label, fallback, onPress }: { album: LoggedAlbum; label: string; fallback: Page; onPress: () => void }) {
  const c = useCoverColors(album.artworkUrl) ?? accentHero(fallback);
  const rating = effectiveRating(album);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.best, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      {album.artworkUrl
        ? <ExpoImage source={{ uri: album.artworkUrl }} style={s.bestCover} contentFit="cover" cachePolicy="disk" />
        : <View style={[s.bestCover, { backgroundColor: album.coverColor }]} />}
      <View style={{ flex: 1 }}>
        <Text style={[s.bestLabel, { color: c.subtext }]}>{label}</Text>
        <Text style={[s.bestTitle, { color: c.text }]} numberOfLines={2}>{album.title}</Text>
        <Text style={[s.bestArtist, { color: c.subtext }]} numberOfLines={1}>{album.artist}</Text>
        <View style={s.bestScore}>
          <Text style={[s.bestNumber, { color: c.text }]}>{rating}</Text>
          <Text style={[s.bestWord, { color: c.text }]}>{RATING_LABELS[rating]}</Text>
        </View>
      </View>
    </Pressable>
  );
}

function Side({ value, label, wins, colors, hero }: { value: number; label: string; wins: boolean; colors: Colors; hero: { bg: string; text: string } }) {
  const ink = wins ? hero.text : colors.text;
  return (
    <View style={[s.side, { backgroundColor: wins ? hero.bg : colors.cardBorder }]}>
      <Text style={[s.huge, { color: ink }]}>{value.toFixed(1)}</Text>
      <Text style={[s.sideLabel, { color: ink }]}>{label}</Text>
    </View>
  );
}

function Tile({ value, label, colors }: { value: string; label: string; colors: Colors }) {
  return (
    <View style={[s.tile, { backgroundColor: colors.cardBg }]}>
      <Text style={[s.tileValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Text>
      <Text style={[s.sub, { color: colors.subtext }]}>{label}</Text>
    </View>
  );
}

const BAR_MAX = 96;

// Flips a month, the biggest one picked out.
function MonthBars({ months, busiest, colors }: { months: { key: string; label: string; flips: number }[]; busiest: string; colors: Colors }) {
  const most = Math.max(...months.map(m => m.flips), 1);
  return (
    <View style={s.months}>
      {months.map(m => (
        <View key={m.key} style={s.month} accessible accessibilityLabel={`${m.label}: ${m.flips} flipped`}>
          <Text style={[s.monthCount, { color: colors.text }]}>{m.flips > 0 ? m.flips : ' '}</Text>
          <View style={[s.monthBar, { height: m.flips > 0 ? Math.max(10, (m.flips / most) * BAR_MAX) : 4, backgroundColor: m.key === busiest ? colors.tint : colors.cardBorder }]} />
          <Text style={[s.monthLabel, { color: colors.subtext }]}>{m.label}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  stack:      { gap: 14 },
  heading:    { fontSize: 24, fontWeight: '800', letterSpacing: -0.8, marginTop: 14 },
  card:       { borderRadius: 18, padding: 18, gap: 14 },
  title:      { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },
  headline:   { fontSize: 17, fontWeight: '700' },
  sub:        { fontSize: 13.5, lineHeight: 18 },
  huge:       { fontSize: 46, lineHeight: 52, fontWeight: '800', letterSpacing: -2 },

  best:       { flexDirection: 'row', alignItems: 'center', gap: 16, borderRadius: 24, padding: 16 },
  bestCover:  { width: 132, height: 132, borderRadius: 14 },
  bestLabel:  { fontSize: 13.5, fontWeight: '700' },
  bestTitle:  { fontSize: 20, lineHeight: 23, fontWeight: '800', letterSpacing: -0.6, marginTop: 3 },
  bestArtist: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  bestScore:  { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 6 },
  bestNumber: { fontSize: 34, fontWeight: '800', letterSpacing: -1.5 },
  bestWord:   { fontSize: 15, fontWeight: '800' },

  // Covers run to the card's edge instead of stopping short of it.
  findsBleed: { marginHorizontal: -18 },
  finds:      { gap: 12, paddingHorizontal: 18 },
  cover:      { width: COVER, height: COVER, borderRadius: 10 },
  rating:     { position: 'absolute', top: 5, right: 5, minWidth: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  ratingText: { fontSize: 13, fontWeight: '800' },
  findTitle:  { fontSize: 13.5, fontWeight: '700', marginTop: 6 },
  findArtist: { fontSize: 13 },

  artists:    { flexDirection: 'row', alignItems: 'center', gap: 10 },
  chips:      { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip:       { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 12, padding: 5, paddingRight: 12, maxWidth: '100%' },
  chipCover:  { width: 32, height: 32, borderRadius: 8 },
  chipText:   { fontSize: 14, fontWeight: '700', flexShrink: 1 },

  pair:       { flexDirection: 'row', gap: 10 },
  side:       { flex: 1, borderRadius: 16, paddingVertical: 14, alignItems: 'center' },
  sideLabel:  { fontSize: 14.5, fontWeight: '700' },

  streak:     { flexDirection: 'row', alignItems: 'center', gap: 16 },
  linkText:   { fontSize: 14, fontWeight: '800', letterSpacing: -0.2, marginTop: 8 },

  tiles:      { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile:       { flexGrow: 1, flexBasis: '45%', borderRadius: 18, padding: 16, gap: 3 },
  tileValue:  { fontSize: 26, fontWeight: '800', letterSpacing: -1 },

  months:     { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  month:      { flex: 1, alignItems: 'center', gap: 5 },
  monthCount: { fontSize: 14, fontWeight: '800' },
  monthBar:   { alignSelf: 'stretch', borderRadius: 8 },
  monthLabel: { fontSize: 13, fontWeight: '600' },

  cta:        { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 22, paddingVertical: 13 },
  ctaText:    { fontSize: 15, fontWeight: '800' },
});
