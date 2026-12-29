import React, { useRef } from 'react';
import {
  Modal,
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { textOn } from '@/lib/coverColor';
import { useAppColors, sheetOver } from '@/hooks/useAppColors';
import { byRelease } from '@/lib/releaseDate';

// ─── Types ────────────────────────────────────────────────────────────────────

export type SortKey =
  | 'date_new'        | 'date_old'
  | 'artist_az'       | 'artist_za'
  | 'title_az'        | 'title_za'
  | 'avg_rating_high' | 'avg_rating_low'
  | 'my_rating_high'  | 'my_rating_low'
  | 'release_new'     | 'release_old'
  | 'num_ratings_high'| 'num_ratings_low'
  | 'duration_long'   | 'duration_short'
  | 'shuffle';

// Which sorts need data the library screens don't otherwise load. Nothing on a
// card shows a community stat or a duration — they only ever decide the order —
// so the screens fetch them the first time a sort asks, not on open.
export const COMMUNITY_SORTS = new Set<SortKey>([
  'avg_rating_high', 'avg_rating_low', 'num_ratings_high', 'num_ratings_low',
]);
export const DURATION_SORTS = new Set<SortKey>(['duration_long', 'duration_short']);

type SortGroup = {
  label: string;
  a: { key: SortKey; label: string };
  b: { key: SortKey; label: string };
};

// ─── Sort group definitions ───────────────────────────────────────────────────

const SORT_GROUPS: SortGroup[] = [
  { label: 'Date Added',     a: { key: 'date_new',          label: 'Newest'   }, b: { key: 'date_old',         label: 'Oldest'   } },
  { label: 'Artist',         a: { key: 'artist_az',         label: 'A → Z'    }, b: { key: 'artist_za',        label: 'Z → A'    } },
  { label: 'Title',          a: { key: 'title_az',          label: 'A → Z'    }, b: { key: 'title_za',         label: 'Z → A'    } },
  { label: 'Average Rating', a: { key: 'avg_rating_high',   label: 'High'     }, b: { key: 'avg_rating_low',   label: 'Low'      } },
  { label: 'My Rating',      a: { key: 'my_rating_high',    label: 'High'     }, b: { key: 'my_rating_low',    label: 'Low'      } },
  { label: 'Release Date',   a: { key: 'release_new',       label: 'Newest'   }, b: { key: 'release_old',      label: 'Oldest'   } },
  { label: 'Popularity',     a: { key: 'num_ratings_high',  label: 'Most'     }, b: { key: 'num_ratings_low',  label: 'Least'    } },
  { label: 'Duration',       a: { key: 'duration_long',     label: 'Longest'  }, b: { key: 'duration_short',   label: 'Shortest' } },
];

function orderGroups(groups: SortGroup[], leadKeys: SortKey[]): SortGroup[] {
  if (leadKeys.length === 0) return groups;
  const rank = (g: SortGroup) => {
    const i = leadKeys.findIndex(k => k === g.a.key || k === g.b.key);
    return i === -1 ? leadKeys.length : i;
  };
  // Array sort is stable, so groups outside leadKeys keep their order.
  return [...groups].sort((x, y) => rank(x) - rank(y));
}

// ─── Sort label helper ────────────────────────────────────────────────────────

export function sortLabel(key: SortKey): string {
  if (key === 'shuffle') return 'Shuffled';
  for (const g of SORT_GROUPS) {
    if (g.a.key === key) return `${g.label} · ${g.a.label}`;
    if (g.b.key === key) return `${g.label} · ${g.b.label}`;
  }
  return 'Sort';
}

// ─── Generic sort function ────────────────────────────────────────────────────

export function applySort<T extends {
  title: string;
  artist: string;
  year: number;
  /** Puts albums from the same year in order, where it's known. */
  releaseDate?: string;
  rating?: number;
  dateLogged?: string;
  lastListenedAt?: string;
  dateAdded?: string;
  durationMs?: number;
  communityAvgRating?: number;
  /** Orders by this instead, where the average alone would be unfair. */
  communityRank?: number;
  communityRatingCount?: number;
}>(arr: T[], key: SortKey): T[] {
  const a = [...arr];
  const dateOf   = (x: T) => x.lastListenedAt ?? x.dateLogged ?? x.dateAdded ?? '';
  const myRating = (x: T) => (x as any).lastRating ?? x.rating ?? 0;
  const avgOf    = (x: T) => x.communityRank ?? x.communityAvgRating ?? 0;
  // Duration: treat 0 (no tracklist data) same as undefined — sort to end
  const durationOf = (x: T) => (x.durationMs && x.durationMs > 0) ? x.durationMs : null;

  switch (key) {
    case 'date_new':        return a.sort((x, y) => dateOf(y).localeCompare(dateOf(x)));
    case 'date_old':        return a.sort((x, y) => dateOf(x).localeCompare(dateOf(y)));
    case 'artist_az':       return a.sort((x, y) => x.artist.localeCompare(y.artist));
    case 'artist_za':       return a.sort((x, y) => y.artist.localeCompare(x.artist));
    case 'title_az':        return a.sort((x, y) => x.title.localeCompare(y.title));
    case 'title_za':        return a.sort((x, y) => y.title.localeCompare(x.title));
    case 'release_new':     return a.sort((x, y) => byRelease(y, x));
    case 'release_old':     return a.sort(byRelease);

    // Community average rating — falls back to 0 if not yet fetched, or if
    // the album hasn't hit the minimum-ratings threshold. Either way, 0 means
    // "no reliable rating" and should sort to the end, not read as "lowest rated".
    case 'avg_rating_high': return a.sort((x, y) => avgOf(y) - avgOf(x));
    case 'avg_rating_low':  return a.sort((x, y) => {
      const rx = avgOf(x), ry = avgOf(y);
      if (rx === 0 && ry === 0) return 0;
      if (rx === 0) return 1;
      if (ry === 0) return -1;
      return rx - ry;
    });

    // My rating — unrated albums (0) always sort to the end
    case 'my_rating_high':  return a.sort((x, y) => myRating(y) - myRating(x));
    case 'my_rating_low':   return a.sort((x, y) => {
      const rx = myRating(x), ry = myRating(y);
      if (rx === 0 && ry === 0) return 0;
      if (rx === 0) return 1;  // x unrated → goes after y
      if (ry === 0) return -1; // y unrated → goes after x
      return rx - ry;
    });

    // Popularity — real distinct-listener count, so 0 is a legitimate value
    // (e.g. a Want to Listen album nobody's logged yet) and sorts normally
    // rather than being treated as "missing data".
    case 'num_ratings_high': return a.sort((x, y) => (y.communityRatingCount ?? 0) - (x.communityRatingCount ?? 0));
    case 'num_ratings_low':  return a.sort((x, y) => (x.communityRatingCount ?? 0) - (y.communityRatingCount ?? 0));

    // Duration — albums with no tracklist data sort to the end
    case 'duration_long':  return a.sort((x, y) => {
      const dx = durationOf(x), dy = durationOf(y);
      if (dx === null && dy === null) return 0;
      if (dx === null) return 1;
      if (dy === null) return -1;
      return dy - dx;
    });
    case 'duration_short': return a.sort((x, y) => {
      const dx = durationOf(x), dy = durationOf(y);
      if (dx === null && dy === null) return 0;
      if (dx === null) return 1;
      if (dy === null) return -1;
      return dx - dy;
    });

    default: return a;
  }
}

// ─── Sort bar (trigger button) ────────────────────────────────────────────────

export function SortBar({
  sortKey,
  count,
  noun,
  isDark,
  onPress,
  onSearchPress,
  searchActive,
  filterActive,
  filters = [],
  tint: tintProp,
  bg,
  surface: surfaceProp,
  subtext: subtextProp,
  labelColor: labelColorProp,
}: {
  sortKey: SortKey;
  count: number;
  noun: string;
  isDark: boolean;
  onPress: () => void;
  onSearchPress?: () => void;
  searchActive?: boolean;
  filterActive?: boolean;
  /** The same ones the sheet gets: what's picked shows under the count, each with a cross to drop it. */
  filters?: FilterSection[];
  tint?: string;
  bg?: string;
  surface?: string;
  subtext?: string;
  labelColor?: string;
}) {
  const app = useAppColors();
  const tint = tintProp ?? app.tint;
  const subtext    = subtextProp  ?? app.subtext;
  const surface    = surfaceProp  ?? app.surface;
  const barBg      = bg           ?? app.background;
  const labelColor = labelColorProp ?? app.text;
  const picked = filters.filter(f => f.active !== null);
  return (
    <View style={{ backgroundColor: barBg }}>
    <View style={sb.bar}>
      <Text style={[sb.count, { color: labelColor }]} numberOfLines={1}>{count} {noun}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {onSearchPress && (
          <Pressable
            onPress={onSearchPress}
            hitSlop={8}
            style={({ pressed }) => [sb.btn, { backgroundColor: searchActive ? tint : surface, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name="search" size={14} color={searchActive ? textOn(tint) : tint} />
          </Pressable>
        )}
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [sb.btn, { backgroundColor: surface, opacity: pressed ? 0.7 : 1 }]}>
          <Ionicons name={filterActive ? 'funnel' : 'funnel-outline'} size={13} color={tint} />
          <Text style={[sb.btnText, { color: labelColor }]} numberOfLines={1}>
            {sortLabel(sortKey)}
          </Text>
          <Ionicons name="chevron-down" size={11} color={subtext} />
        </Pressable>
      </View>
    </View>
    {picked.length > 0 && (
      <View style={sb.picked}>
        {picked.map(f => (
          <Pressable
            key={f.title}
            onPress={() => f.onSelect(null)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${f.active} filter`}
            style={({ pressed }) => [sb.chip, { backgroundColor: tint, opacity: pressed ? 0.7 : 1 }]}>
            <Text style={[sb.chipText, { color: textOn(tint) }]} numberOfLines={1}>{f.active}</Text>
            <Ionicons name="close" size={14} color={textOn(tint)} />
          </Pressable>
        ))}
      </View>
    )}
    </View>
  );
}

// ─── Sort sheet (bottom modal) ────────────────────────────────────────────────

// A row of filter chips above the sorts — see useLibraryFilters. `options` are
// [label, count] pairs; a null `active` means All.
export type FilterSection = {
  title: string;
  options: [string, number][];
  active: string | null;
  onSelect: (option: string | null) => void;
};

// One filter as a sideways-scrolling row of chips. Taps leave the sheet open,
// so a genre and a decade can be picked together.
function FilterRow({ section, tint, surface, text, subtext }: {
  section: FilterSection;
  tint: string;
  surface: string;
  text: string;
  subtext: string;
}) {
  // The sheet's Modal unmounts its content while closed, so this runs fresh on
  // every open: bring the chip that was picked last time into view, once —
  // never again while the user taps around in the open sheet.
  const scrollRef = useRef<ScrollView>(null);
  const openedOn  = useRef(section.active).current;
  const scrolled  = useRef(false);

  const chip = (label: string, count: number | null, option: string | null) => {
    const active = section.active === option;
    return (
      <Pressable
        key={label}
        onPress={() => section.onSelect(active ? null : option)}
        onLayout={option !== null && option === openedOn ? (e) => {
          if (scrolled.current) return;
          scrolled.current = true;
          // A little of the previous chip stays visible, so the row still reads as scrollable.
          scrollRef.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - 48), animated: false });
        } : undefined}
        style={[
          ss.optBtn,
          ss.filterBtn,
          active
            ? { backgroundColor: tint }
            : { backgroundColor: surface },
        ]}>
        <Text style={[ss.optText, { color: active ? textOn(tint) : text }]}>{label}</Text>
        {count !== null && (
          <Text style={[ss.filterCount, { color: active ? textOn(tint) : subtext }]}>{count}</Text>
        )}
      </Pressable>
    );
  };

  return (
    <View style={ss.row}>
      <Text style={[ss.groupLabel, ss.filterLabel, { color: subtext }]}>{section.title}</Text>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={ss.filterScroll}
        contentContainerStyle={ss.filterChips}>
        {chip('All', null, null)}
        {section.options.map(([option, count]) => chip(option, count, option))}
      </ScrollView>
    </View>
  );
}

export function SortSheet({
  visible,
  activeKey,
  onSelect,
  onClose,
  isDark,
  tint: tintProp,
  colors,
  excludeKeys = [],
  filters = [],
  showShuffle = true,
  leadKeys = [],
}: {
  visible: boolean;
  activeKey: SortKey;
  onSelect: (key: SortKey) => void;
  onClose: () => void;
  isDark: boolean;
  tint?: string;
  /** The page it opens over, when that isn't in the app's own colours. */
  colors?: { background: string; surface: string; text: string; subtext: string; border: string; isDark: boolean };
  excludeKeys?: SortKey[];
  filters?: FilterSection[];
  showShuffle?: boolean;
  // Sort groups to show first, in this order (by either key of the pair);
  // the rest keep their usual order below.
  leadKeys?: SortKey[];
}) {
  const app = useAppColors();
  const tint = tintProp ?? app.tint;
  const c       = colors ?? app;
  const bg      = sheetOver(c);
  const text    = c.text;
  const subtext = c.subtext;
  const surface = c.surface;

  const listRef = useRef<ScrollView>(null);

  function handleSelect(key: SortKey) {
    onSelect(key);
    onClose();
  }

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={StyleSheet.absoluteFill}>
      <Pressable style={ss.overlay} onPress={onClose} />
      <View style={[ss.sheet, { backgroundColor: bg }]}>
        {/* Handle */}
        <View style={[ss.handle, { backgroundColor: c.border }]} />

        <Text style={[ss.title, { color: text }]}>{filters.length > 0 ? 'Sort & Filter' : 'Sort By'}</Text>

        {/* The scroll bar flashes on open, so a list that runs past the bottom
            on a smaller phone visibly scrolls. */}
        <ScrollView
          ref={listRef}
          onLayout={() => listRef.current?.flashScrollIndicators()}
          contentContainerStyle={ss.content}>
          {/* One row per filter, like the sort rows: label left, chips scrolling right. */}
          {filters.map((section) => (
            <FilterRow
              key={section.title}
              section={section}
              tint={tint}
              surface={surface}
              text={text}
              subtext={subtext}
            />
          ))}
          {filters.length > 0 && (
            <Text style={[ss.sectionLabel, { color: text }]}>Sort By</Text>
          )}
          {orderGroups(SORT_GROUPS, leadKeys).filter(g => !excludeKeys.includes(g.a.key) && !excludeKeys.includes(g.b.key)).map((group) => (
            <View key={group.label} style={ss.row}>
              <Text style={[ss.groupLabel, { color: subtext }]}>{group.label}</Text>
              <View style={ss.btnPair}>
                {([group.a, group.b] as const).map((opt) => {
                  const active = activeKey === opt.key;
                  return (
                    <Pressable
                      key={opt.key}
                      onPress={() => handleSelect(opt.key)}
                      style={[
                        ss.optBtn,
                        active
                          ? { backgroundColor: tint }
                          : { backgroundColor: surface },
                      ]}>
                      <Text style={[ss.optText, { color: active ? textOn(tint) : text }]}>
                        {opt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>

        {/* Shuffle — pinned below the list so it's never cut off at the bottom. */}
        {showShuffle && (
        <View style={ss.footer}>
          <Pressable
            onPress={() => handleSelect('shuffle')}
            style={[
              ss.shuffleBtn,
              activeKey === 'shuffle'
                ? { backgroundColor: tint }
                : { backgroundColor: surface },
            ]}>
            <Ionicons
              name="shuffle"
              size={16}
              color={activeKey === 'shuffle' ? textOn(tint) : text}
            />
            <Text style={[ss.shuffleText, { color: activeKey === 'shuffle' ? textOn(tint) : text }]}>
              Shuffle
            </Text>
          </Pressable>
        </View>
        )}
      </View>
      </View>
    </Modal>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const sb = StyleSheet.create({
  bar:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  count:   { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, flexShrink: 1, marginRight: 8 },
  btn:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 36, minWidth: 36, paddingHorizontal: 11, borderRadius: 18 },
  btnText: { fontSize: 13, fontWeight: '700', maxWidth: 180 },
  picked:  { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  chip:    { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingLeft: 13, paddingRight: 10, borderRadius: 16, maxWidth: '100%' },
  chipText:{ flexShrink: 1, fontSize: 13, fontWeight: '700' },
});

const ss = StyleSheet.create({
  overlay:  { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet:    { borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 34, maxHeight: '85%' },
  handle:   { width: 40, height: 4, borderRadius: 2, alignSelf: 'center', marginTop: 10, marginBottom: 4 },
  title:    { fontSize: 20, fontWeight: '800', letterSpacing: -0.5, paddingHorizontal: 20, paddingVertical: 14 },
  content:  { paddingHorizontal: 20, paddingBottom: 4 },
  footer:   { paddingHorizontal: 20, paddingTop: 12 },

  row:        { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  groupLabel: { fontSize: 13, fontWeight: '600', flex: 1, marginRight: 12 },
  btnPair:    { flexDirection: 'row', gap: 8 },
  optBtn:     { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 17 },
  optText:    { fontSize: 13, fontWeight: '700' },

  sectionLabel: { fontSize: 17, fontWeight: '800', marginTop: 18, marginBottom: 2 },
  filterLabel:  { flex: 0, width: 64, marginRight: 8 },
  filterScroll: { flex: 1, marginRight: -20 },
  filterChips:  { gap: 8, paddingRight: 20 },
  filterBtn:    { flexDirection: 'row', alignItems: 'center', gap: 6 },
  filterCount:  { fontSize: 12 },

  shuffleBtn:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12, borderRadius: 18 },
  shuffleText:      { fontSize: 15, fontWeight: '700' },
});
