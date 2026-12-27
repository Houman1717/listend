import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { PillToggle } from '@/components/PillToggle';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { blend } from '@/lib/coverColor';
import { effectiveRating } from '@/lib/effectiveRating';
import { CoverLink } from '@/components/stats/OverviewStats';
import {
  AccentCard, CardTitle, ColumnChart, Cover, CoverRow, PictureCard, ScoreLine, SeeAll, StatsCard, StatsHeading, plural, score, useStatCover, type StatsColors,
} from '@/components/stats/StatsKit';

// The parts only Month and Year in Review have. Everything else on them is a
// My Stats card given that month's or year's albums, so the three match.

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const byRating = (list: LoggedAlbum[]) => [...list].sort((a, b) => effectiveRating(b) - effectiveRating(a));
const aRating = (n: number) => `${Math.floor(n) === 8 ? 'an' : 'a'} ${score(n)}`;

export type ActivityBucket = { label: string; albums: LoggedAlbum[] };

/** Indexes of the bucket(s) with the most albums; empty when all are zero. */
export function peakIndexes(buckets: ActivityBucket[]): number[] {
  const max = Math.max(0, ...buckets.map(b => b.albums.length));
  return max === 0 ? [] : buckets.flatMap((b, i) => (b.albums.length === max ? [i] : []));
}

/** Albums logged per day of the week, or per month. */
export function ActivityCard({ buckets, title, sub, footer, onBar, colors }: {
  buckets: ActivityBucket[]; title: string; sub: string; footer?: string;
  onBar: (index: number) => void; colors: StatsColors;
}) {
  return (
    <StatsCard colors={colors} style={{ gap: 14 }}>
      <CardTitle title={title} sub={sub} colors={colors} />
      <ColumnChart
        columns={buckets.map((b, i) => ({
          key: i, label: b.label, value: b.albums.length, text: b.albums.length > 0 ? String(b.albums.length) : '',
          cover: byRating(b.albums).find(a => a.artworkUrl)?.artworkUrl,
        }))}
        lit={peakIndexes(buckets)}
        max={Math.max(...buckets.map(b => b.albums.length))}
        describe={c => `${c.label}, ${plural(c.value, 'album')}`}
        onPress={i => (buckets[i].albums.length > 0 ? () => onBar(i) : undefined)}
        colors={colors}
      />
      {!!footer && <Text style={[s.sub, { color: colors.subtext }]}>{footer}</Text>}
    </StatsCard>
  );
}

/** The month's first album and, once there's a second, its last. */
export function FirstAndLast({ first, last, onAlbumPress, colors }: {
  first: LoggedAlbum; last: LoggedAlbum | null; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  if (!last) {
    return (
      <PictureCard uri={first.artworkUrl} label={`First album, ${shortDate(first.dateLogged)}`} title={first.title} colors={colors} onPress={() => onAlbumPress(first)}>
        {c => <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{withRating(first)}</Text>}
      </PictureCard>
    );
  }
  return (
    <View style={s.pair}>
      {([['First', first], ['Last', last]] as const).map(([which, a]) => (
        <CoverLink
          key={which}
          label={`${which}, ${shortDate(a.dateLogged)}`}
          title={a.title}
          sub={withRating(a)}
          uri={a.artworkUrl}
          onPress={() => onAlbumPress(a)}
          colors={colors}
        />
      ))}
    </View>
  );
}
const withRating = (a: LoggedAlbum) => `${a.artist}${effectiveRating(a) > 0 ? ` · ${score(effectiveRating(a))}` : ''}`;

export type YearMark = { label: string; short: string; album: LoggedAlbum };

/** The year's milestones: the furthest one in its album's colour, the rest under it. */
export function YearMarks({ marks, onAlbumPress, colors }: {
  /** In the order they happened. */
  marks: YearMark[]; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  // The biggest count reached; "First" and "Latest" only lead when there's no other.
  const lead = [...marks].reverse().find(m => /^\d/.test(m.short)) ?? marks[0];
  const c = useStatCover(lead?.album.artworkUrl, colors);
  if (!lead) return null;
  const rest = marks.filter(m => m !== lead);
  return (
    <View style={[s.marks, { backgroundColor: c.bg }]}>
      <Pressable onPress={() => onAlbumPress(lead.album)} accessibilityRole="button" style={({ pressed }) => [s.lead, { opacity: pressed ? 0.8 : 1 }]}>
        <Cover uri={lead.album.artworkUrl} colors={colors} style={s.leadCover} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{lead.label}, {shortDate(lead.album.dateLogged)}</Text>
          <Text style={[s.leadTitle, { color: c.text }]} numberOfLines={2}>{lead.album.title}</Text>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{withRating(lead.album)}</Text>
        </View>
      </Pressable>
      {rest.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.markRow}>
          {rest.map(m => (
            <Pressable
              key={m.label}
              onPress={() => onAlbumPress(m.album)}
              accessibilityRole="button"
              accessibilityLabel={`${m.label}, ${m.album.title}, ${shortDate(m.album.dateLogged)}`}
              style={({ pressed }) => [s.mark, { opacity: pressed ? 0.7 : 1 }]}>
              <Cover uri={m.album.artworkUrl} colors={colors} style={s.markCover} />
              <Text style={[s.markName, { color: c.text }]}>{m.short}</Text>
              <Text style={[s.markDate, { color: c.subtext }]}>{shortDate(m.album.dateLogged)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

export type Split = { a: number; aLabel: string; b: number; bLabel: string };

/** Two-way splits of the year's albums, a bar each. */
export function YearSplits({ title, splits, colors }: { title: string; splits: Split[]; colors: StatsColors }) {
  const quiet = blend(colors.tint, colors.surface, 0.62);
  return (
    <StatsCard colors={colors} style={{ gap: 16 }}>
      <CardTitle title={title} colors={colors} />
      {splits.map(p => (
        <View key={p.aLabel} style={{ gap: 6 }}>
          <View style={s.splitLine}>
            <Text style={[s.sub, { color: colors.subtext }]}><Text style={[s.splitValue, { color: colors.text }]}>{p.a}</Text> {p.aLabel}</Text>
            <Text style={[s.sub, { color: colors.subtext }]}><Text style={[s.splitValue, { color: colors.text }]}>{p.b}</Text> {p.bLabel}</Text>
          </View>
          <View style={s.splitBar}>
            {p.a > 0 && <View style={{ flex: p.a, minWidth: 6, borderRadius: 5, backgroundColor: colors.tint }} />}
            {p.b > 0 && <View style={{ flex: p.b, minWidth: 6, borderRadius: 5, backgroundColor: quiet }} />}
          </View>
        </View>
      ))}
    </StatsCard>
  );
}

/** The best album up big, then the next ones; new releases or everything older. */
export function HighestRated({ year, released, older, theirs, onAlbumPress, colors }: {
  year: number;
  /** Best first: albums that came out that year, and before it. */
  released: LoggedAlbum[]; older: LoggedAlbum[];
  theirs: boolean; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  const [view, setView] = useState<'released' | 'older'>(released.length > 0 ? 'released' : 'older');
  if (released.length + older.length === 0) return null;
  const list = view === 'released' ? released : older;
  const [best, ...rest] = list;
  const ties = best ? list.filter(a => effectiveRating(a) === effectiveRating(best)).length : 0;
  // The lists stop at 20, so a full list of ties can't be counted.
  const title = !best || ties >= 20 ? 'Highest rated'
    : ties > 1 ? `${ties} albums got ${aRating(effectiveRating(best))}`
    : `${best.title} comes out on top`;
  return (
    <>
      <StatsHeading first title={title} sub={view === 'released' ? `Highest rated from ${year}` : `Highest rated from before ${year}`} colors={colors} />
      <View style={{ alignSelf: 'flex-start' }}>
        <PillToggle
          options={[{ key: 'released', label: String(year) }, { key: 'older', label: 'Previous' }]}
          value={view}
          onChange={setView}
          colors={{ tint: colors.tint, track: colors.surface, subtext: colors.subtext }}
        />
      </View>
      {!best ? (
        <StatsCard colors={colors}>
          <Text style={[s.sub, { color: colors.subtext }]}>
            {view === 'released' ? `No rated albums from ${year} yet.` : `No rated albums from before ${year}.`}
          </Text>
        </StatsCard>
      ) : (
        <PictureCard uri={best.artworkUrl} label={`${best.artist}, ${best.year}`} title={best.title} colors={colors} onPress={() => onAlbumPress(best)}>
          {c => <ScoreLine name={theirs ? 'Rated' : 'You gave'} value={effectiveRating(best)} c={c} />}
        </PictureCard>
      )}
      {rest.length > 0 && (
        <CoverRow
          colors={colors}
          items={rest.map(a => ({
            key: a.id, uri: a.artworkUrl, title: a.title, strong: score(effectiveRating(a)), rest: view === 'older' ? ` · ${a.year}` : '', sub: a.artist, onPress: () => onAlbumPress(a),
          }))}
        />
      )}
    </>
  );
}

/** The most re-listened album in its own colour, then the others. */
export function MostRelistened({ albums, onAlbumPress, colors }: {
  /** Most re-listens first. */
  albums: LoggedAlbum[]; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  const [top, ...rest] = albums;
  if (!top) return null;
  // Just two sit side by side: one lone cover in a row looks unfinished.
  if (rest.length === 1) {
    return (
      <>
        <StatsHeading title="Most re-listend" colors={colors} />
        <View style={s.pair}>
          {albums.map(a => (
            <CoverLink key={a.id} label={plural(a.reListenCount ?? 0, 're-listen')} title={a.title} sub={withRating(a)} uri={a.artworkUrl} onPress={() => onAlbumPress(a)} colors={colors} />
          ))}
        </View>
      </>
    );
  }
  return (
    <>
      <StatsHeading title="Most re-listend" colors={colors} />
      <PictureCard uri={top.artworkUrl} label={plural(top.reListenCount ?? 0, 're-listen')} title={top.title} colors={colors} onPress={() => onAlbumPress(top)}>
        {c => <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{withRating(top)}</Text>}
      </PictureCard>
      {rest.length > 0 && (
        <CoverRow
          colors={colors}
          items={rest.map(a => ({
            key: a.id, uri: a.artworkUrl, title: a.title, strong: `${a.reListenCount}×`, rest: effectiveRating(a) > 0 ? ` · rated ${score(effectiveRating(a))}` : '', sub: a.artist, onPress: () => onAlbumPress(a),
          }))}
        />
      )}
    </>
  );
}

/** The period's average next to the all-time one. */
export function PeriodAverage({ rated, allTime, period, theirs, colors }: {
  /** Rated albums only. */
  rated: LoggedAlbum[]; allTime: number;
  /** "2026" or "July". */
  period: string; theirs: boolean; colors: StatsColors;
}) {
  const average = rated.reduce((n, a) => n + effectiveRating(a), 0) / rated.length;
  // From the rounded numbers, so it always matches the two on screen.
  const gap = Math.round((Number(average.toFixed(1)) - Number(allTime.toFixed(1))) * 10) / 10;
  const your = theirs ? 'their' : 'your';
  return (
    <AccentCard colors={colors} style={s.average}>
      {c => (
        <>
          <Text style={[s.averageValue, { color: c.text }]}>{average.toFixed(1)}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[s.averageTitle, { color: c.text }]}>
              {gap === 0 ? `Same as ${your} usual` : `${Math.abs(gap).toFixed(1)} ${gap > 0 ? 'above' : 'below'} ${your} usual`}
            </Text>
            <Text style={[s.sub, { color: c.subtext }]}>{period} average, {allTime.toFixed(1)} all time</Text>
          </View>
        </>
      )}
    </AccentCard>
  );
}

const LISTED = 8;

/** Every album of the month, newest first. */
export function PeriodAlbums({ albums, onAlbumPress, onSeeAll, colors }: {
  albums: LoggedAlbum[]; onAlbumPress: (album: LoggedAlbum) => void; onSeeAll: () => void; colors: StatsColors;
}) {
  const newest = [...albums].sort((a, b) => b.dateLogged.localeCompare(a.dateLogged));
  return (
    <>
      <StatsHeading title={albums.length > LISTED ? 'Latest albums' : `All ${plural(albums.length, 'album')}`} colors={colors} />
      <StatsCard colors={colors} style={{ gap: 12 }}>
        {newest.slice(0, LISTED).map(a => (
          <Pressable key={a.id + a.dateLogged} onPress={() => onAlbumPress(a)} accessibilityRole="button" style={({ pressed }) => [s.albumRow, { opacity: pressed ? 0.7 : 1 }]}>
            <Cover uri={a.artworkUrl} colors={colors} style={s.albumCover} />
            <View style={{ flex: 1, gap: 1 }}>
              <Text style={[s.albumTitle, { color: colors.text }]} numberOfLines={1}>{a.title}</Text>
              <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{a.artist}</Text>
            </View>
            {effectiveRating(a) > 0 && <Text style={[s.albumScore, { color: colors.text }]}>{score(effectiveRating(a))}</Text>}
          </Pressable>
        ))}
      </StatsCard>
      {albums.length > LISTED && <SeeAll label={`See all ${albums.length} albums`} colors={colors} onPress={onSeeAll} />}
    </>
  );
}

const s = StyleSheet.create({
  sub:          { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  pair:         { flexDirection: 'row', gap: 12 },
  marks:        { borderRadius: 22, padding: 14, gap: 14 },
  lead:         { flexDirection: 'row', alignItems: 'center', gap: 14 },
  leadCover:    { width: 104, height: 104, borderRadius: 13 },
  leadTitle:    { fontSize: 21, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  bleed:        { marginHorizontal: -14 },
  markRow:      { gap: 11, paddingHorizontal: 14 },
  mark:         { alignItems: 'center' },
  markCover:    { width: 62, height: 62, borderRadius: 10, marginBottom: 4 },
  markName:     { fontSize: 13, fontWeight: '800' },
  markDate:     { fontSize: 12.5, fontWeight: '500' },
  splitLine:    { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  splitValue:   { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  splitBar:     { flexDirection: 'row', gap: 4, height: 10 },
  average:      { flexDirection: 'row', alignItems: 'center', gap: 14 },
  averageValue: { fontSize: 58, lineHeight: 63, fontWeight: '800', letterSpacing: -3 },
  averageTitle: { fontSize: 19, lineHeight: 23, fontWeight: '800', letterSpacing: -0.5 },
  albumRow:     { flexDirection: 'row', alignItems: 'center', gap: 12 },
  albumCover:   { width: 52, height: 52, borderRadius: 10 },
  albumTitle:   { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
  albumScore:   { fontSize: 18, fontWeight: '800' },
});
