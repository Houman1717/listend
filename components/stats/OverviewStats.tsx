import { CoverFan, fanCovers } from '@/components/CoverFan';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import VolumeBars from '@/components/VolumeBars';
import { computeMilestones, ordinal } from '@/lib/milestones';
import { nearestHalf } from '@/lib/volume';
import { ArtistPic, Cover, StatsCard, plural, useStatCover, type StatsColors } from '@/components/stats/StatsKit';

const BARS = [6, 8, 10, 12, 14, 16, 18, 21, 24, 27];

/** 175 hours → "Over a week, non-stop". */
function nonStop(hours: number): string {
  const days = hours / 24;
  if (days >= 14) return `${Math.floor(days / 7)} weeks, non-stop`;
  if (days >= 7) return 'Over a week, non-stop';
  if (days >= 2) return `${Math.floor(days)} days, non-stop`;
  return days >= 1 ? 'Over a day, non-stop' : 'Listening time';
}

/** Hours, average rating (or reviews) and artists, under the hero. */
export function OverviewNumbers({ hours, average, reviews, artistCount, topArtists, tied = false, artistImages, onArtists, colors }: {
  /** "…" while the lengths load, "—" when none are known. */
  hours: number | string;
  /** "—" when nothing's rated. */
  average?: string;
  /** Month and Year in Review show these where the average would be. */
  reviews?: { count: number; sub: string; onPress?: () => void };
  artistCount: number;
  /** The first artist shares the top spot. */
  tied?: boolean;
  /** Most albums first. */
  topArtists: string[];
  artistImages: Record<string, string>;
  onArtists?: () => void;
  colors: StatsColors;
}) {
  return (
    <>
      <View style={s.pair}>
        <StatsCard colors={colors} style={s.half}>
          <Text style={[s.big, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{hours}</Text>
          <Text style={[s.what, { color: colors.text }]}>{hours === 1 ? 'hour of music' : 'hours of music'}</Text>
          <Text style={[s.sub, { color: colors.subtext }]}>{typeof hours === 'number' ? nonStop(hours) : 'Listening time'}</Text>
        </StatsCard>
        {reviews ? (
          <Pressable
            onPress={reviews.onPress}
            disabled={!reviews.onPress}
            accessibilityRole={reviews.onPress ? 'button' : undefined}
            style={({ pressed }) => [s.halfCard, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={[s.big, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{reviews.count}</Text>
            <Text style={[s.what, { color: colors.text }]}>{reviews.count === 1 ? 'review' : 'reviews'}</Text>
            <Text style={[s.sub, { color: colors.subtext }]}>{reviews.sub}</Text>
          </Pressable>
        ) : average != null && <StatsCard colors={colors} style={s.half}>
          <View style={s.average}>
            <Text style={[s.big, { color: colors.text }]}>{average}</Text>
            {average !== '—' && (
              <VolumeBars rating={nearestHalf(Number(average))} activeColor={colors.tint} inactiveColor={colors.border} heights={BARS} barWidth={4} gap={2} />
            )}
          </View>
          <Text style={[s.what, { color: colors.text }]}>average rating</Text>
          <Text style={[s.sub, { color: colors.subtext }]}>Out of 10</Text>
        </StatsCard>}
      </View>

      {artistCount > 0 && (
        <Pressable
          onPress={onArtists}
          disabled={!onArtists}
          accessibilityRole={onArtists ? 'button' : undefined}
          accessibilityLabel={`${plural(artistCount, 'artist')}${onArtists ? ', see them all' : ''}`}
          style={({ pressed }) => [s.artists, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
          <View style={{ flex: 1 }}>
            <Text style={[s.title, { color: colors.text }]}>{plural(artistCount, 'artist')}</Text>
            {!!topArtists[0] && <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>{tied ? 'A tie at the top' : `${topArtists[0]} the most`}</Text>}
          </View>
          <View style={s.faces}>
            {topArtists.slice(0, 4).map((name, i) => (
              <View key={name} style={i > 0 && { marginLeft: -12 }}>
                <ArtistPic name={name} uri={artistImages[name]} size={50} ring={colors.surface} colors={colors} />
              </View>
            ))}
          </View>
        </Pressable>
      )}
    </>
  );
}

/** Year in Review and Monthly Stats: the date in big type under three of its covers. */
export function ReviewLinks({ albums, onYear, onMonth, colors }: {
  albums: LoggedAlbum[]; onYear: () => void; onMonth: () => void; colors: StatsColors;
}) {
  const p = useMemo(() => {
    // The latest year and month with albums, which is where both pages open.
    const now = new Date();
    const last = albums.length > 0 ? new Date(albums.reduce((m, a) => (a.dateLogged > m ? a.dateLogged : m), '')) : now;
    const inYear = albums.filter(a => new Date(a.dateLogged).getFullYear() === last.getFullYear());
    const inMonth = inYear.filter(a => new Date(a.dateLogged).getMonth() === last.getMonth());
    const yearCovers = fanCovers(inYear);
    // The two cards shouldn't share a front cover, and so a colour, if it can be helped.
    const monthCovers = fanCovers(inMonth);
    const front = monthCovers.findIndex(c => c !== yearCovers[0]);
    if (front > 0) monthCovers.unshift(...monthCovers.splice(front, 1));
    const thisYear = last.getFullYear() === now.getFullYear();
    return {
      year: String(last.getFullYear()),
      yearSub: `${plural(inYear.length, 'album')}${thisYear ? ' so far' : ''}`,
      yearCovers,
      month: last.toLocaleDateString('en-US', { month: 'short' }),
      monthSub: `${plural(inMonth.length, 'album')}${thisYear && last.getMonth() === now.getMonth() ? ' so far' : ''}`,
      monthCovers,
    };
  }, [albums]);
  return (
    <View style={s.pair}>
      <DateLink word={p.year} title="Year in Review" sub={p.yearSub} covers={p.yearCovers} onPress={onYear} colors={colors} />
      <DateLink word={p.month} title="Monthly Stats" sub={p.monthSub} covers={p.monthCovers} onPress={onMonth} colors={colors} />
    </View>
  );
}

function DateLink({ word, title, sub, covers, onPress, colors }: {
  word: string; title: string; sub: string; covers: string[]; onPress: () => void; colors: StatsColors;
}) {
  const c = useStatCover(covers[0], colors);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${word}, ${sub}`}
      style={({ pressed }) => [s.dateLink, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <CoverFan covers={covers} size={FAN} ring={c.bg} style={s.fan} />
      <Text style={[s.date, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>{word}</Text>
      <Text style={[s.what, { color: c.text }]} numberOfLines={1}>{title}</Text>
      <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{sub}</Text>
    </Pressable>
  );
}
// Three of them just fit half of the narrowest phone.
const FAN = 66;

/** A small card in its cover's colour, two to a row. */
export function CoverLink({ label, title, sub, uri, onPress, colors }: {
  /** A line above the title. */
  label?: string;
  title: string; sub: string; uri?: string; onPress: () => void; colors: StatsColors;
}) {
  const c = useStatCover(uri, colors);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [s.link, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <Cover uri={uri} colors={colors} style={s.linkCover} />
      {!!label && <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{label}</Text>}
      <Text style={[s.what, { color: c.text }]} numberOfLines={1}>{title}</Text>
      <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{sub}</Text>
    </Pressable>
  );
}

/** The latest Nth album in its own colour, the ones before it, and the next. */
export function MilestonesCard({ albums, theirs, onAlbumPress, colors }: {
  albums: LoggedAlbum[]; theirs: boolean; onAlbumPress: (album: LoggedAlbum) => void; colors: StatsColors;
}) {
  const { reached, next, total } = useMemo(() => computeMilestones(albums), [albums]);
  const latest = reached[reached.length - 1];
  const c = useStatCover(latest?.album.artworkUrl, colors);
  if (!latest) return null;
  const before = reached.slice(0, -1).reverse();
  const from = latest.count;
  const progress = next ? Math.max(0.03, Math.min(1, (total - from) / (next - from))) : 1;
  const your = theirs ? 'their' : 'your';

  return (
    <View style={[s.milestones, { backgroundColor: c.bg }]}>
      <Pressable onPress={() => onAlbumPress(latest.album)} accessibilityRole="button" style={({ pressed }) => [s.latest, { opacity: pressed ? 0.8 : 1 }]}>
        <Cover uri={latest.album.artworkUrl} colors={colors} style={s.latestCover} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[s.sub, { color: c.subtext }]}>{theirs ? 'Their' : 'Your'} {ordinal(latest.count)} album</Text>
          <Text style={[s.latestTitle, { color: c.text }]} numberOfLines={2}>{latest.album.title}</Text>
          <Text style={[s.sub, { color: c.subtext }]}>
            {new Date(latest.album.dateLogged).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
          </Text>
        </View>
      </Pressable>

      {before.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.bleed} contentContainerStyle={s.before}>
          {before.map(m => (
            <Pressable key={m.count} onPress={() => onAlbumPress(m.album)} accessibilityLabel={`${ordinal(m.count)} album, ${m.album.title}`} style={({ pressed }) => [s.earlier, { opacity: pressed ? 0.7 : 1 }]}>
              <Cover uri={m.album.artworkUrl} colors={colors} style={s.earlierCover} />
              <Text style={[s.earlierText, { color: c.text }]}>{ordinal(m.count)}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}

      {next !== null && (
        <View style={{ gap: 7 }}>
          <View style={[s.track, { backgroundColor: c.off }]}>
            <View style={[s.fill, { backgroundColor: c.text, width: `${progress * 100}%` }]} />
          </View>
          <Text style={[s.next, { color: c.text }]}>{next - total} more to {your} {ordinal(next)}</Text>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  pair:         { flexDirection: 'row', gap: 12 },
  half:         { flex: 1, gap: 1 },
  // `half` and the card's own padding on one view, so the two stay equal.
  halfCard:     { flex: 1, gap: 1, borderRadius: 22, padding: 16 },
  average:      { flexDirection: 'row', alignItems: 'center', gap: 9 },
  big:          { fontSize: 38, lineHeight: 44, fontWeight: '800', letterSpacing: -1.8 },
  what:         { fontSize: 16, fontWeight: '800', letterSpacing: -0.4 },
  title:        { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  sub:          { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  artists:      { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 22, paddingVertical: 13, paddingLeft: 16, paddingRight: 13 },
  faces:        { flexDirection: 'row' },
  link:         { flex: 1, borderRadius: 22, padding: 11 },
  dateLink:     { flex: 1, borderRadius: 22, padding: 12, justifyContent: 'flex-end' },
  fan:          { alignSelf: 'center', marginTop: 2 },
  date:         { fontSize: 56, lineHeight: 62, fontWeight: '800', letterSpacing: -3, marginBottom: 4 },
  linkCover:    { width: '100%', aspectRatio: 1.25, borderRadius: 13, marginBottom: 9 },
  milestones:   { borderRadius: 22, padding: 14, gap: 14 },
  latest:       { flexDirection: 'row', alignItems: 'center', gap: 14 },
  latestCover:  { width: 104, height: 104, borderRadius: 13 },
  latestTitle:  { fontSize: 21, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  bleed:        { marginHorizontal: -14 },
  before:       { gap: 11, paddingHorizontal: 14 },
  earlier:      { alignItems: 'center', gap: 4 },
  earlierCover: { width: 57, height: 57, borderRadius: 9 },
  earlierText:  { fontSize: 12.5, fontWeight: '800' },
  track:        { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill:         { height: 8, borderRadius: 4 },
  next:         { fontSize: 13.5, fontWeight: '800' },
});
