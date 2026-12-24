import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { parseReviewTargetId } from '@/lib/reviewTargets';
import { StatTile } from '@/components/StatTile';
import { albumReviewText, countReviewWords } from '@/lib/albumReview';
import { textOn } from '@/lib/coverColor';

// What you've written, not what you've heard. Album reviews only — songs have
// their own card, and their likes are folded into the Likes tile because the
// tile is about the writing as a whole.
//
// One review per album, counted the same way the Reviews screen lists them
// (`lastReview ?? review`): a re-listen's review replaces the original there,
// so counting both would show a number the user can't find anywhere else.
//
// With `within` it becomes the Month / Year in Review card. A review has no
// timestamp of its own — editing one deliberately leaves listened_at alone —
// so a period holds the reviews of the albums LOGGED in it, the same scoping
// every other card on those screens uses. Those screens already carry a
// Reviews count tile, so the period card drops its own and leads with what
// they don't say: how much was written, and which ones landed.

// Fewer than this and the card has nothing to say, so it stays hidden.
const MIN_REVIEWS = 3;
const SNIPPET_CHARS = 150;
// Likes received: one row per like, paged. 20 pages is 20k likes on one user's
// reviews — far past anything real, and it fails closed rather than part-way.
const LIKE_PAGES = 20;

type CardColors = { text: string; subtext: string; textMuted: string; tint: string; border: string; surface: string };

type WrittenReview = { album: LoggedAlbum; text: string; words: number };

const fmtCount = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n);

export function WriterStatsCard({
  userId,
  albums,
  colors,
  onAlbumPress,
  within,
  period,
  compact = false,
  minReviews = MIN_REVIEWS,
  split = false,
}: {
  /** Whose reviews: null for your own, else the profile being viewed. */
  userId: string | null;
  /** That same user's library — the reviews are read off these rows. */
  albums: LoggedAlbum[];
  colors: CardColors;
  onAlbumPress: (album: LoggedAlbum) => void;
  /** Month / Year in Review: keep only albums logged in that period. */
  within?: (loggedAt: Date) => boolean;
  /** How the period reads in a sentence — "this year", "in March". */
  period?: string;
  /** Month: words and the longest review only — a month is a handful of reviews. */
  compact?: boolean;
  /** Month / Year in Review want a lower floor than the all-time card. */
  minReviews?: number;
  /** My Stats: a card for each part under a heading, instead of one long card. */
  split?: boolean;
}) {
  const { user } = useAuth();
  const ownerId = userId ?? user?.id ?? null;

  // null = not answered yet (or the query failed); the tile says so rather
  // than claiming zero likes on a library full of reviews.
  const [likes, setLikes] = useState<{ total: number; byAlbum: Record<string, number> } | null>(null);
  // Kept apart from `likes === null` so a failed query reads as "unknown" (—)
  // rather than sitting on the loading ellipsis for the rest of the session.
  const [likesFailed, setLikesFailed] = useState(false);

  useEffect(() => {
    if (!ownerId) return;
    let cancelled = false;
    setLikes(null);
    setLikesFailed(false);
    fetchAllRows<{ target_id: string }>(
      (from, to) => supabase
        .from('likes')
        .select('target_id')
        .eq('target_type', 'review')
        .eq('target_owner_id', ownerId)
        .range(from, to),
      LIKE_PAGES,
    ).then(rows => {
      if (cancelled) return;
      if (!rows) { setLikesFailed(true); return; }
      const byAlbum: Record<string, number> = {};
      for (const row of rows) {
        // Song review ids (`song_…`) parse to null — they still count toward
        // the total, they just have no album to pin a cover on.
        const parsed = parseReviewTargetId(row.target_id);
        if (parsed) byAlbum[parsed.spotifyId] = (byAlbum[parsed.spotifyId] ?? 0) + 1;
      }
      setLikes({ total: rows.length, byAlbum });
    });
    return () => { cancelled = true; };
  }, [ownerId]);

  // Albums logged in the period (all of them, all-time).
  const scoped = useMemo(
    () => (within ? albums.filter(a => within(new Date(a.dateLogged))) : albums),
    [albums, within],
  );

  const stats = useMemo(() => {
    const written: WrittenReview[] = [];
    for (const album of scoped) {
      const text = albumReviewText(album);
      if (!text) continue;
      written.push({ album, text, words: countReviewWords(text) });
    }
    const totalWords = written.reduce((n, r) => n + r.words, 0);
    const avgWords = written.length > 0 ? Math.round(totalWords / written.length) : 0;
    const longest = written.reduce<WrittenReview | null>(
      (best, r) => (best === null || r.words > best.words ? r : best), null);
    return { written, totalWords, avgWords, longest };
  }, [scoped]);

  // A like carries its own date, but a like arriving this month is usually on
  // a far older review — two different meanings for one number. The period
  // card therefore counts likes ON this period's reviews, never likes
  // received during it. Song-review likes have no album to place in a period,
  // so they only count on the all-time card.
  const likeTotal = useMemo(() => {
    if (!likes) return null;
    if (!within) return likes.total;
    return stats.written.reduce((n, r) => n + (likes.byAlbum[r.album.id] ?? 0), 0);
  }, [likes, within, stats.written]);

  // The review with the most likes on it. Ties go to the longer review, so the
  // same album doesn't jump around between renders.
  const mostLiked = useMemo(() => {
    if (!likes) return null;
    let best: { review: WrittenReview; count: number } | null = null;
    for (const r of stats.written) {
      const count = likes.byAlbum[r.album.id] ?? 0;
      if (count === 0) continue;
      if (!best || count > best.count || (count === best.count && r.words > best.review.words)) {
        best = { review: r, count };
      }
    }
    return best;
  }, [likes, stats.written]);

  if (stats.written.length < minReviews) return null;

  const section = split ? [st.card, { backgroundColor: colors.surface, gap: 12 }] : st.section;
  const heading = [split ? st.title : st.sectionTitle, { color: colors.text }];
  const theirs = userId ? 'Their' : 'Your';
  const them   = userId ? 'They’ve' : 'You’ve';
  const tileProps = { tint: colors.tint, textColor: colors.text, subtextColor: colors.subtext, bg: colors.surface, border: colors.border };
  const rate = scoped.length > 0 ? Math.round((stats.written.length / scoped.length) * 100) : 0;
  // Month / Year already carry a Reviews count tile of their own.
  const isPeriod = !!within;
  const suffix   = period ? ` ${period}` : '';

  return (
    <View style={split ? { gap: 14 } : [st.card, { backgroundColor: colors.surface }]}>
      <View style={[st.titleRow, split && { marginTop: 6, marginBottom: -4 }]}>
        <Text style={[st.title, { color: colors.text }]}>{split ? 'Reviews' : 'Writing'}</Text>
        {/* The Reviews tile right below says it in My Stats */}
        {!split && (
          <Text style={[st.titleValue, { color: colors.text }]}>
            {stats.written.length} review{stats.written.length !== 1 ? 's' : ''}
          </Text>
        )}
      </View>

      <View style={{ gap: 8 }}>
        <View style={st.tileRow}>
          {!isPeriod && (
            <StatTile icon="pencil" value={stats.written.length} label="Reviews" {...tileProps} />
          )}
          <StatTile
            icon="font"
            value={fmtCount(stats.totalWords)}
            /* Three tiles across leaves no room for the long label. */
            label={isPeriod && !compact ? 'Words' : 'Words written'}
            {...tileProps} />
          {isPeriod && (
            <StatTile icon="align-left" value={stats.avgWords} unit=" words" label="Average" {...tileProps} />
          )}
          {isPeriod && !compact && (
            <StatTile
              icon="heart"
              value={likeTotal !== null ? fmtCount(likeTotal) : likesFailed ? '—' : '…'}
              label="Likes"
              {...tileProps} />
          )}
        </View>
        {!isPeriod && (
          <View style={st.tileRow}>
            <StatTile icon="align-left" value={stats.avgWords} unit=" words" label="Average review" {...tileProps} />
            <StatTile
              icon="heart"
              value={likeTotal !== null ? fmtCount(likeTotal) : likesFailed ? '—' : '…'}
              label="Likes received"
              {...tileProps} />
          </View>
        )}
      </View>

      {/* How much of the library gets written about */}
      <View style={section}>
        <View>
          <Text style={heading}>
            {theirs} reviews{suffix} run {stats.avgWords} word{stats.avgWords !== 1 ? 's' : ''}
          </Text>
          <Text style={[st.sub, { color: colors.subtext, marginTop: 2 }]}>
            {them} written about {stats.written.length} of {scoped.length} album{scoped.length !== 1 ? 's' : ''} logged{suffix}, or {rate}%.
          </Text>
        </View>
        <View style={[st.track, { backgroundColor: colors.border }]}>
          <View style={[st.fill, { backgroundColor: colors.tint, width: `${Math.max(rate, 2)}%` }]} />
        </View>
      </View>

      {/* Longest review */}
      {stats.longest && (
        <View style={section}>
          <View style={st.sectionHeader}>
            <FontAwesome name="quote-left" size={12} color={colors.tint} />
            <Text style={heading}>Longest review</Text>
          </View>
          <Pressable
            onPress={() => onAlbumPress(stats.longest!.album)}
            style={({ pressed }) => [st.row, { opacity: pressed ? 0.7 : 1 }]}>
            <Thumb uri={stats.longest.album.artworkUrl} bg={colors.border} />
            <View style={{ flex: 1 }}>
              <Text style={[st.rowTitle, { color: colors.text }]} numberOfLines={1}>{stats.longest.album.title}</Text>
              <Text style={[st.rowSub, { color: colors.subtext }]} numberOfLines={1}>{stats.longest.album.artist}</Text>
            </View>
            <View style={[st.chip, { backgroundColor: colors.border }]}>
              <Text style={[st.chipText, { color: colors.text }]}>{stats.longest.words}w</Text>
            </View>
          </Pressable>
          <Text style={[st.quote, { color: colors.subtext, borderColor: colors.border }]} numberOfLines={3}>
            {stats.longest.text.length > SNIPPET_CHARS
              ? `${stats.longest.text.slice(0, SNIPPET_CHARS).trimEnd()}…`
              : stats.longest.text}
          </Text>
        </View>
      )}

      {/* Most liked review */}
      {mostLiked && !compact && (
        <View style={section}>
          <View style={st.sectionHeader}>
            <FontAwesome name="heart" size={12} color={colors.tint} />
            <Text style={heading}>Most liked review</Text>
          </View>
          <Pressable
            onPress={() => onAlbumPress(mostLiked.review.album)}
            style={({ pressed }) => [st.row, { opacity: pressed ? 0.7 : 1 }]}>
            <Thumb uri={mostLiked.review.album.artworkUrl} bg={colors.border} />
            <View style={{ flex: 1 }}>
              <Text style={[st.rowTitle, { color: colors.text }]} numberOfLines={1}>{mostLiked.review.album.title}</Text>
              <Text style={[st.rowSub, { color: colors.subtext }]} numberOfLines={1}>{mostLiked.review.album.artist}</Text>
            </View>
            <View style={[st.chip, { backgroundColor: colors.tint }]}>
              <Text style={[st.chipText, { color: textOn(colors.tint) }]}>
                {mostLiked.count} like{mostLiked.count !== 1 ? 's' : ''}
              </Text>
            </View>
          </Pressable>
        </View>
      )}
    </View>
  );
}

function Thumb({ uri, bg }: { uri?: string; bg: string }) {
  return uri
    ? <ExpoImage source={{ uri }} style={st.thumb} contentFit="cover" cachePolicy="disk" />
    : <View style={[st.thumb, { backgroundColor: bg }]} />;
}

const st = StyleSheet.create({
  card:         { borderRadius: 18, padding: 18 },
  titleRow:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title:        { fontSize: 17, fontWeight: '800', letterSpacing: -0.4 },
  titleValue:   { fontSize: 15, fontWeight: '700' },
  tileRow:      { flexDirection: 'row', gap: 8 },
  section:      { paddingTop: 22, gap: 10 },
  sectionHeader:{ flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  sub:          { fontSize: 12, fontWeight: '500', lineHeight: 17 },
  track:        { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill:         { height: 6, borderRadius: 3 },
  row:          { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb:        { width: 42, height: 42, borderRadius: 4 },
  rowTitle:     { fontSize: 14, fontWeight: '600' },
  rowSub:       { fontSize: 12, marginTop: 2 },
  chip:         { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7, alignItems: 'center' },
  chipText:     { fontSize: 12, fontWeight: '800' },
  quote:        { fontSize: 13, lineHeight: 19, borderLeftWidth: 2, paddingLeft: 10 },
});
