import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { fmtCount, useWriterStats, type WrittenReview } from '@/hooks/useWriterStats';
import { bestStreak, dayNumber } from '@/lib/listeningStreak';
import { blend } from '@/lib/coverColor';
import {
  Cover, CoverRow, MiniStats, PictureCard, SeeAll, StatsHeading, StatsNote, plural, score, useStatCover, type StatsColors,
} from '@/components/stats/StatsKit';

// ─── Best streak ──────────────────────────────────────────────────────────────

const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const GAP = 6;

/** The best run of days, on the calendar month it happened in. */
export function StreakCalendar({ albums, theirs, onAlbumPress, onShowAlbums, colors }: {
  albums: LoggedAlbum[];
  theirs: boolean;
  onAlbumPress: (album: LoggedAlbum) => void;
  /** A day with more than one album. */
  onShowAlbums: (title: string, albums: LoggedAlbum[]) => void;
  colors: StatsColors;
}) {
  const best = useMemo(() => bestStreak(albums.map(a => a.dateLogged)), [albums]);
  const byDay = useMemo(() => {
    const map = new Map<number, LoggedAlbum[]>();
    for (const a of albums) {
      const day = dayNumber(new Date(a.dateLogged));
      const list = map.get(day);
      if (list) list.push(a); else map.set(day, [a]);
    }
    return map;
  }, [albums]);
  // Months back from the one the streak ended in, for a streak across several.
  const [back, setBack] = useState(0);
  if (!best) return <StatsNote text="Log an album to start a listening streak." colors={colors} />;

  const months = (best.end.getFullYear() - best.start.getFullYear()) * 12 + best.end.getMonth() - best.start.getMonth();
  const shift = Math.min(back, months);
  const first = new Date(best.end.getFullYear(), best.end.getMonth() - shift, 1);
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  const cells = [...Array.from({ length: blanks }, () => 0), ...Array.from({ length }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  const from = dayNumber(best.start), to = dayNumber(best.end);
  const month = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  return (
    <View style={{ gap: 14, marginBottom: 8 }}>
      <View>
        <Text style={[s.streak, { color: colors.text }]}>{best.days}</Text>
        <Text style={[s.streakTitle, { color: colors.text }]}>{best.days === 1 ? 'day' : 'days'} in a row is {theirs ? 'their' : 'your'} best streak</Text>
        <View style={s.month}>
          <Text style={[s.sub, { color: colors.subtext, flex: 1 }]}>{month}, one album from each day</Text>
          {months > 0 && ([['chevron-left', shift < months, 1, 'Earlier month'], ['chevron-right', shift > 0, -1, 'Later month']] as const).map(([icon, can, step, label]) => (
            <Pressable key={icon} onPress={() => setBack(shift + step)} disabled={!can} hitSlop={8} accessibilityRole="button" accessibilityLabel={label} style={[s.arrow, { backgroundColor: colors.surface, opacity: can ? 1 : 0.4 }]}>
              <FontAwesome name={icon} size={11} color={colors.text} />
            </Pressable>
          ))}
        </View>
      </View>
      <View style={{ gap: GAP }}>
        <View style={s.week}>
          {DAYS.map((d, i) => <Text key={i} style={[s.weekday, { color: colors.subtext }]}>{d}</Text>)}
        </View>
        {Array.from({ length: cells.length / 7 }, (_, w) => (
          <View key={w} style={s.week}>
            {cells.slice(w * 7, w * 7 + 7).map((day, i) => {
              if (!day) return <View key={i} style={s.day} />;
              const date = new Date(first.getFullYear(), first.getMonth(), day);
              const n = dayNumber(date);
              const list = byDay.get(n);
              const inStreak = n >= from && n <= to;
              if (!list) {
                return (
                  <View key={i} style={[s.day, { backgroundColor: colors.surface }]}>
                    <Text style={[s.dayNumber, { color: colors.subtext }]}>{day}</Text>
                  </View>
                );
              }
              const named = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
              return (
                <Pressable
                  key={i}
                  onPress={() => (list.length > 1 ? onShowAlbums(named, list) : onAlbumPress(list[0]))}
                  accessibilityRole="button"
                  accessibilityLabel={`${named}, ${plural(list.length, 'album')}`}
                  style={({ pressed }) => [s.day, { opacity: pressed ? 0.7 : inStreak ? 1 : 0.4 }]}>
                  <Cover uri={(list.find(a => a.artworkUrl) ?? list[0]).artworkUrl} colors={colors} style={StyleSheet.absoluteFill} />
                  {/* Laid over the cover: a border on the day itself would make it wider than its neighbours. */}
                  {inStreak && <View style={[StyleSheet.absoluteFill, { borderRadius: 11, borderWidth: 3, borderColor: colors.tint }]} />}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
    </View>
  );
}

// ─── Re-listens ───────────────────────────────────────────────────────────────

export type Evolution = { album: LoggedAlbum; firstRating: number; latestRating: number; delta: number };

/** Whether going back changed any scores. */
export function RelistenStats({ total, albums, growers, faders, same, theirs, onAlbumPress, colors }: {
  /** Every re-listen. */
  total: number;
  /** Everything re-listend, rated again or not. */
  albums: LoggedAlbum[];
  /** Biggest change first. */
  growers: Evolution[]; faders: Evolution[];
  /** Rated again within 1 of the first score. */
  same: Evolution[];
  theirs: boolean;
  onAlbumPress: (album: LoggedAlbum) => void;
  colors: StatsColors;
}) {
  if (albums.length === 0) return null;
  const all = [...growers, ...faders, ...same];
  const lead = [growers[0], faders[0]].filter(Boolean).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0]
    ?? [...same].sort((a, b) => b.latestRating - a.latestRating)[0];
  const most = [...albums].sort((a, b) => (b.reListenCount ?? 0) - (a.reListenCount ?? 0))[0];
  const mean = (list: number[]) => list.reduce((n, v) => n + v, 0) / list.length;
  const first = all.length > 0 ? mean(all.map(e => e.firstRating)) : 0;
  const now = all.length > 0 ? mean(all.map(e => e.latestRating)) : 0;
  const change = Math.round((now - first) * 10) / 10;
  const them = theirs ? 'them' : 'you';
  const card = lead?.album ?? most;
  const title = !lead ? card.title
    : lead.delta >= 1 ? `${card.title} grew on ${them}`
    : lead.delta <= -1 ? `${card.title} faded`
    : lead.delta !== 0 ? `${card.title} barely moved`
    : `${card.title} is still ${Math.floor(lead.latestRating) === 8 ? 'an' : 'a'} ${score(lead.latestRating)}`;
  const line = !lead ? `Rate it again to see if ${theirs ? 'their' : 'your'} score changes`
    : lead.delta === 0 ? 'Same score as the first time'
    : `${score(lead.firstRating)} at first, ${score(lead.latestRating)} now`;
  return (
    <>
      <PictureCard uri={card.artworkUrl} label={plural(total, 're-listen')} title={title} colors={colors} onPress={() => onAlbumPress(card)}>
        {c => <Text style={[s.sub, { color: c.subtext }]} numberOfLines={2}>{line}</Text>}
      </PictureCard>
      {all.length > 1 && (
        <MiniStats
          colors={colors}
          items={[
            { value: first.toFixed(1), label: 'first listen' },
            { value: now.toFixed(1), label: 'now' },
            { value: `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(1)}`, label: 'change' },
          ]}
        />
      )}
      {([[growers, `grew on ${them}`], [faders, 'faded']] as const).map(([list, text]) => {
        const rest = list.filter(e => e !== lead);
        if (rest.length === 0) return null;
        return (
          <View key={text} style={{ gap: 12 }}>
            <StatsHeading title={`${plural(list.length, 'album')} ${text}`} colors={colors} />
            <CoverRow
              colors={colors}
              items={rest.map(e => ({
                key: e.album.id, uri: e.album.artworkUrl, title: e.album.title,
                strong: `${score(e.firstRating)} → ${score(e.latestRating)}`, rest: '', onPress: () => onAlbumPress(e.album),
              }))}
            />
          </View>
        );
      })}
    </>
  );
}

// ─── Reviews ──────────────────────────────────────────────────────────────────

const MIN_REVIEWS = 3;

/** The reviews written: the most liked one up big, then the numbers. */
export function ReviewStats({ userId, albums, within, minReviews = MIN_REVIEWS, first = false, onAlbumPress, colors }: {
  /** Whose reviews: null for your own. */
  userId: string | null;
  albums: LoggedAlbum[];
  /** Keep only albums logged in a period. */
  within?: (loggedAt: Date) => boolean;
  minReviews?: number;
  /** Right under a bigger heading. */
  first?: boolean;
  onAlbumPress: (album: LoggedAlbum) => void;
  colors: StatsColors;
}) {
  const { scoped, stats, likeTotal, likesFailed, mostLiked } = useWriterStats({ userId, albums, within });
  if (stats.written.length < minReviews) return null;
  const Your = userId ? 'Their' : 'Your';
  const liked = mostLiked?.review ?? null;
  const longest = stats.longest;
  const both = !!liked && liked.album.id === longest?.album.id;
  return (
    <>
      <StatsHeading first={first} title={plural(stats.written.length, 'review')} sub={`${plural(stats.avgWords, 'word')} each on average`} colors={colors} />
      {liked && (
        <QuoteCard review={liked} label={both ? `${Your} most liked and longest review` : `${Your} most liked review`} likes={mostLiked!.count} onPress={() => onAlbumPress(liked.album)} colors={colors} />
      )}
      <MiniStats
        colors={colors}
        items={[
          { value: likeTotal !== null ? fmtCount(likeTotal) : likesFailed ? '—' : '…', label: likeTotal === 1 ? 'like' : 'likes' },
          { value: fmtCount(stats.totalWords), label: 'words' },
          { value: `${Math.round((stats.written.length / Math.max(scoped.length, 1)) * 100)}%`, label: 'of albums' },
        ]}
      />
      {longest && !both && (
        <QuoteCard small review={longest} label={`${Your} longest review, ${plural(longest.words, 'word')}`} onPress={() => onAlbumPress(longest.album)} colors={colors} />
      )}
    </>
  );
}

function QuoteCard({ review, label, likes, small = false, onPress, colors }: {
  review: WrittenReview; label: string; likes?: number; small?: boolean; onPress: () => void; colors: StatsColors;
}) {
  const c = useStatCover(review.album.artworkUrl, colors);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.quoteCard, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <Text style={[small ? s.quoteSmall : s.quote, { color: c.text }]} numberOfLines={small ? 3 : 5}>“{review.text.replace(/\s+/g, ' ')}”</Text>
      <View style={s.quoteFrom}>
        <Cover uri={review.album.artworkUrl} colors={colors} style={s.quoteCover} />
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[s.quoteTitle, { color: c.text }]} numberOfLines={1}>{review.album.title}</Text>
          <Text style={[s.sub, { color: c.subtext }]} numberOfLines={1}>{label}</Text>
        </View>
        {!!likes && (
          <View style={s.likes}>
            <FontAwesome name="heart" size={15} color={c.text} />
            <Text style={[s.likesText, { color: c.text }]}>{likes}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
}

// ─── Playlists ────────────────────────────────────────────────────────────────

export type PlaylistProgress = { id: string; name: string; done: number; total: number; covers: string[] };
const SHOWN = 4;

/** How far through each of Listend's playlists, furthest first. */
export function PlaylistStats<P extends PlaylistProgress>({ playlists, theirs, onPress, colors }: {
  playlists: P[]; theirs: boolean; onPress: (playlist: P) => void; colors: StatsColors;
}) {
  const [all, setAll] = useState(false);
  const share = (p: P) => (p.total > 0 ? p.done / p.total : -1);
  // Flip a Record leads, as it sits right under its stats; then the furthest along.
  const flip = (p: P) => (p.id === 'flip-a-record' ? 1 : 0);
  const sorted = [...playlists].sort((a, b) => flip(b) - flip(a) || share(b) - share(a));
  const shown = all ? sorted : sorted.slice(0, SHOWN);
  const track = blend(colors.tint, colors.surface, 0.62);
  return (
    <>
      <StatsHeading title={`Playlists ${theirs ? 'they’re' : 'you’re'} working through`} colors={colors} />
      <View style={s.playlists}>
        {shown.map(p => (
          <Pressable key={p.id} onPress={() => onPress(p)} accessibilityRole="button" style={({ pressed }) => [s.playlist, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
            <View style={s.playlistCovers}>
              {[[0, 1], [2, 3]].map(pair => (
                <View key={pair[0]} style={s.coverPair}>
                  {pair.map(i => <Cover key={i} uri={p.covers[i]} colors={colors} style={s.playlistCover} />)}
                </View>
              ))}
            </View>
            <Text style={[s.playlistName, { color: colors.text }]} numberOfLines={1}>{p.name}</Text>
            <View style={[s.track, { backgroundColor: track }]}>
              <View style={[s.fill, { backgroundColor: colors.tint, width: `${p.done > 0 ? Math.max((p.done / p.total) * 100, 3) : 0}%` }]} />
            </View>
            <Text style={[s.sub, { color: colors.subtext }]}>{p.total > 0 ? `${p.done} of ${p.total}` : '—'}</Text>
          </Pressable>
        ))}
      </View>
      {playlists.length > SHOWN && (
        <SeeAll label={all ? 'See less' : `See all ${playlists.length} playlists`} colors={colors} onPress={() => setAll(v => !v)} />
      )}
    </>
  );
}

const s = StyleSheet.create({
  sub:            { fontSize: 13.5, lineHeight: 18, fontWeight: '500' },
  streak:         { fontSize: 84, lineHeight: 86, fontWeight: '800', letterSpacing: -5, marginTop: -6, marginBottom: -6 },
  streakTitle:    { fontSize: 21, lineHeight: 26, fontWeight: '800', letterSpacing: -0.7 },
  month:          { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 22 },
  arrow:          { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  week:           { flexDirection: 'row', gap: GAP },
  weekday:        { flex: 1, textAlign: 'center', fontSize: 13, fontWeight: '800' },
  day:            { flex: 1, aspectRatio: 1, borderRadius: 11, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  dayNumber:      { fontSize: 13.5, fontWeight: '700' },
  quoteCard:      { borderRadius: 22, padding: 16, gap: 14 },
  quote:          { fontSize: 19, lineHeight: 25, fontWeight: '800', letterSpacing: -0.4 },
  quoteSmall:     { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  quoteFrom:      { flexDirection: 'row', alignItems: 'center', gap: 11 },
  quoteCover:     { width: 46, height: 46, borderRadius: 9 },
  quoteTitle:     { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
  likes:          { flexDirection: 'row', alignItems: 'center', gap: 6 },
  likesText:      { fontSize: 16, fontWeight: '800' },
  playlists:      { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10 },
  playlist:       { width: '48.6%', borderRadius: 20, padding: 12, gap: 6 },
  playlistCovers: { gap: 4, marginBottom: 2 },
  coverPair:      { flexDirection: 'row', gap: 4 },
  playlistCover:  { flex: 1, height: 54, borderRadius: 8 },
  playlistName:   { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
  track:          { height: 7, borderRadius: 4, overflow: 'hidden' },
  fill:           { height: 7, borderRadius: 4 },
});
