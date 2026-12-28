import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { EmptyList, FilterTabs, ListendProgress } from '@/components/ListChrome';
import { AlbumGridCard, cardWidth, COLS, GAP, PADDING } from '@/components/AlbumGridCard';
import { EmptyCard } from '@/components/EmptyCard';
import { StreakRecord } from '@/components/StreakRecord';
import { TrophyRoom } from '@/components/TrophyRoom';
import { FLIP_POOL } from '@/constants/FlipPool';
import { useAlbums } from '@/context/AlbumsContext';
import { usePro } from '@/context/ProContext';
import { useAuth } from '@/context/AuthContext';
import { fetchTheirFlips, poolLoggedIds, useFlip, type FlippedRecord, type TheirAlbum } from '@/context/FlipContext';
import { useProfileColors, useTheirColors, type AppColors } from '@/hooks/useAppColors';
import { useLoggedPage } from '@/hooks/useLoggedPage';
import { accentHero, hex, mix, rgb } from '@/lib/coverColor';
import { bestFlipStreak, currentFlipStreak, getStreakTier, nextTierProgress, STREAK_META } from '@/lib/flipStreak';
import { libraryFinder } from '@/lib/albumMatch';
import { poolCache, requestPoolArtwork } from '@/lib/flipArtwork';

/** How far a flipped album's record comes out of its sleeve. */
const PEEK = 17;

type Tab = 'flipped' | 'unheard' | 'heard';
const TABS: { key: Tab; label: string }[] = [
  { key: 'flipped', label: 'Flipped' },
  { key: 'unheard', label: 'Not Listend' },
  { key: 'heard',   label: 'Listend' },
];
const EMPTY: Record<Tab, { title: string; sub: string }> = {
  flipped: { title: 'No flips yet', sub: 'Every record you flip is kept here.' },
  unheard: { title: 'Nothing waiting', sub: 'Flips you haven\'t listend to yet show up here.' },
  heard:   { title: 'Nothing listend to yet', sub: 'Log any of the albums and it shows up here, flipped or not.' },
};
const THEIR_EMPTY: Record<Tab, { title: string; sub: string }> = {
  flipped: { title: 'No flips yet', sub: 'Every record they flip shows up here.' },
  unheard: { title: 'Nothing waiting', sub: 'Flips they haven\'t listend to yet show up here.' },
  heard:   { title: 'Nothing listend to yet', sub: 'Albums from the list they\'ve logged show up here, flipped or not.' },
};

type Item = {
  /** Its place in the pool. */
  id: string;
  /** The library's own copy, once it's logged. */
  albumId?: string;
  title: string;
  artist: string;
  year: number;
  artworkUrl?: string;
  heard: boolean;
  flipped?: boolean;
  loggedAt: number;
};

type Row = { key: string; items: Item[] };
const NO_ROWS: Row[] = [];
const NO_ALBUMS: TheirAlbum[] = [];
const NO_HISTORY: FlippedRecord[] = [];
const POOL = new Map(FLIP_POOL.map(a => [a.id, a]));

function gridRows(items: Item[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < items.length; i += COLS) rows.push({ key: items[i].id, items: items.slice(i, i + COLS) });
  return rows;
}

/** The top of a record, showing over the sleeve of an album that came from a flip. */
function PeekingRecord({ width, colors: c }: { width: number; colors: AppColors }) {
  const isDark = c.isDark;
  const size = width * 0.86;
  const ring = (inset: number) => (
    <View style={[s.groove, isDark && s.grooveDark, c.themed && { borderColor: hex(mix(rgb(c.text), rgb(c.background), 0.25)) }, { top: inset, left: inset, right: inset, bottom: inset, borderRadius: size }]} />
  );
  return (
    <View pointerEvents="none" style={[s.peek, { left: (width - size) / 2, width: size }]}>
      <View style={[s.disc, isDark && s.discDark, c.themed && { backgroundColor: c.text }, { width: size, height: size, borderRadius: size / 2 }]}>
        {ring(5)}{ring(10)}
      </View>
    </View>
  );
}

function FlipTile({ item, width, colors, ticked, onPress }: {
  item: Item; width: number; colors: AppColors; ticked: boolean; onPress: (artworkUrl: string) => void;
}) {
  const [found, setFound] = useState(poolCache[item.id] ?? '');
  const cover = item.artworkUrl || found;
  useEffect(() => {
    if (cover) return;
    let live = true;
    requestPoolArtwork(item.id, item.title, item.artist, url => { if (live && url) setFound(url); });
    return () => { live = false; };
  }, [item.id, cover]);
  return (
    <View accessibilityHint={item.flipped ? 'From a flip' : undefined}>
    {item.flipped && <PeekingRecord width={width} colors={colors} />}
    <AlbumGridCard
      album={{ id: item.id, title: item.title, artist: item.artist, artworkUrl: cover }}
      width={width}
      isDark={colors.isDark}
      isLogged={ticked}
      textColor={colors.text}
      subColor={colors.subtext}
      onPress={() => onPress(cover)}
    />
    </View>
  );
}

/**
 * Your streak, trophies and everything you've flipped. Anyone else's page is the
 * same, from their flips and library.
 */
export default function MyFlipsScreen() {
  const { width } = useWindowDimensions();
  const cw = cardWidth(width);
  const router = useRouter();
  const { user } = useAuth();
  const { history, libraryLoggedIds, isLoaded } = useFlip();
  const { loggedAlbums } = useAlbums();
  // With a userId it's that person's page, in their profile's theme.
  const { tab: openTab, userId, name, proTheme } = useLocalSearchParams<{ tab?: string; userId?: string; name?: string; proTheme?: string }>();
  const isOwn = !userId || userId === user?.id;
  const ownColors = useProfileColors();
  const theirColors = useTheirColors(proTheme);
  const colors = isOwn ? ownColors : theirColors;
  const hero = accentHero(colors);

  // undefined while loading, null if it failed.
  const [theirs, setTheirs] = useState<Awaited<ReturnType<typeof fetchTheirFlips>> | undefined>(undefined);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (isOwn || !userId) return;
    let live = true;
    setTheirs(undefined);
    fetchTheirFlips(userId).catch(() => null).then(r => { if (live) setTheirs(r); });
    return () => { live = false; };
  }, [isOwn, userId, attempt]);
  // A logged one opens their page for it, the rating and review, like a Top 5 album does.
  const logged = useLoggedPage(isOwn ? undefined : userId, colors);
  const opening = useRef(false);
  const openAlbum = async (item: Item, artworkUrl: string) => {
    if (opening.current) return;
    opening.current = true;
    const known = POOL.get(item.id);
    const opened = item.heard && await logged.open({
      titles: [item.title, ...(known?.matchTitles ?? [])],
      artists: [item.artist, ...(known?.matchArtists ?? [])],
    }).catch(() => false);
    opening.current = false;
    if (opened) return;
    router.push({
      pathname: '/album-detail',
      params: { id: item.albumId ?? item.id, title: item.title, artist: item.artist, year: String(item.year), artworkUrl },
    } as any);
  };
  const failed = !isOwn && theirs === null;
  const shownHistory = isOwn ? history : theirs?.history ?? NO_HISTORY;
  const [tab, setTab] = useState<Tab>(TABS.find(t => t.key === openTab)?.key ?? 'flipped');
  const [view, setView] = useState<'trophies' | 'albums'>(openTab ? 'albums' : 'trophies');
  const { prepare } = logged;
  useEffect(() => { if (view === 'albums') prepare(); }, [view, prepare]);

  // Whose page it is decides whose library says what's been listened to.
  const library: TheirAlbum[] = isOwn ? loggedAlbums : theirs?.albums ?? NO_ALBUMS;
  const heardIds = useMemo(() => isOwn ? libraryLoggedIds : poolLoggedIds(library), [isOwn, libraryLoggedIds, library]);

  const lists = useMemo(() => {
    const find = libraryFinder(library);
    const toItem = (r: { id: string; title: string; artist: string; year: number }, loggedFlip: boolean): Item => {
      const known = POOL.get(r.id);
      const titles  = [r.title, ...(known?.matchTitles ?? [])];
      const artists = [r.artist, ...(known?.matchArtists ?? [])];
      let own: ReturnType<typeof find>;
      for (const title of titles) for (const artist of artists) own ??= find({ title, artist });
      return {
        id: r.id, title: r.title, artist: r.artist, year: r.year,
        albumId: own?.id, artworkUrl: own?.artworkUrl,
        heard: loggedFlip || !!own,
        loggedAt: own?.dateLogged ? Date.parse(own.dateLogged) || 0 : 0,
      };
    };
    // One entry per album, its latest flip.
    const flips = new Map<string, Item>();
    for (const r of shownHistory) if (!flips.has(r.id)) flips.set(r.id, toItem(r, r.status === 'logged'));
    const flipped = [...flips.values()];
    const latestFirst = (a: Item, b: Item) => b.loggedAt - a.loggedAt;
    const others  = FLIP_POOL.filter(a => heardIds.has(a.id) && !flips.has(a.id)).map(a => toItem(a, true));
    return {
      flipped: gridRows(flipped),
      unheard: gridRows(flipped.filter(i => !i.heard)),
      // The ones that came from a flip lead, whenever they were logged.
      heard:   gridRows([
        ...flipped.filter(i => i.heard).map(i => ({ ...i, flipped: true })).sort(latestFirst),
        ...others.sort(latestFirst),
      ]),
      heardFromFlip: flipped.filter(i => i.heard).length,
    };
  }, [shownHistory, heardIds, library]);

  const streak = currentFlipStreak(shownHistory);
  const best = Math.max(streak, bestFlipStreak(shownHistory));
  const newest = shownHistory.find(r => r.status === 'logged');
  const art = theirs?.art ?? (newest && poolCache[newest.id]);
  const next = nextTierProgress(streak);
  const rows = lists[tab];
  const withRecords = tab === 'heard';
  const empty = (isOwn ? EMPTY : THEIR_EMPTY)[tab];
  const who = isOwn ? 'My Flips' : name ? `${name}’s flips` : 'Flips';

  // Their stats only show if they're Pro, which is when a theme gets passed along.
  const { isPro } = usePro();
  const seesStats = shownHistory.length > 0 && (isOwn || !!proTheme);
  const openStats = () => router.push({
    pathname: '/my-stats',
    params: isOwn ? { focus: 'flips' } : { focus: 'flips', userId, displayName: name ?? '', viewedIsPro: '1', proTheme },
  } as any);
  const openFlip = () => router.dismissTo('/flip-a-record' as any);

  const started = shownHistory.length > 0;
  const flipButton = (
    <Pressable onPress={openFlip} accessibilityRole="button" style={({ pressed }) => [s.flipBtn, { backgroundColor: hero.bg, opacity: pressed ? 0.85 : 1 }]}>
      <Text style={[s.flipBtnText, { color: hero.text }]}>Flip a Record</Text>
    </Pressable>
  );

  const top = (
    <View>
      <View style={[s.overscroll, { backgroundColor: hero.bg }]} />
      <View style={[s.hero, { backgroundColor: hero.bg }]}>
        <View style={s.heroRow}>
        <StreakRecord streak={streak} size={108} behind={hero.bg} art={art} />
        <View style={{ flex: 1 }}>
          <Text style={[s.level, { color: hero.text }]} numberOfLines={2}>{streak > 0 ? STREAK_META[getStreakTier(streak)].label : shownHistory.length > 0 ? 'No streak right now' : 'No flips yet'}</Text>
          <Text style={[s.heroLine, { color: hero.subtext }]}>
            {streak > 0 ? `${streak} ${streak === 1 ? 'flip' : 'flips'} in a row` : isOwn ? 'Log a flip to start a streak' : shownHistory.length > 0 ? 'Between streaks' : 'They haven’t flipped a record'}
          </Text>
          {isOwn && streak > 0 && next ? <Text style={[s.heroLine, { color: hero.subtext }]}>{next.remaining} more to {STREAK_META[next.next].label}</Text> : null}
          {best > streak
            ? <Text style={[s.heroLine, { color: hero.subtext }]}>Best ever: {best} in a row</Text>
            : !isOwn && streak > 1 ? <Text style={[s.heroLine, { color: hero.subtext }]}>Their best ever</Text> : null}
        </View>
        </View>
        <View style={[s.switch, { backgroundColor: hex(mix(rgb(hero.text), rgb(hero.bg), 0.86)) }]}>
          {(['trophies', 'albums'] as const).map(v => {
            const on = v === view;
            return (
              <Pressable key={v} onPress={() => setView(v)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.switchTab, on && { backgroundColor: hero.text }]}>
                <Text style={[s.switchText, { color: on ? hero.bg : hero.text }]}>{v === 'trophies' ? 'Trophies' : 'Albums'}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {view === 'trophies' ? (
        <>
          {seesStats && (
            <Pressable onPress={openStats} accessibilityRole="button" accessibilityLabel={isOwn ? 'Your flip stats' : `${name || 'Their'} flip stats`} style={({ pressed }) => [s.stats, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
              <View style={[s.statsIcon, { backgroundColor: hero.bg }]}>
                <FontAwesome name={isOwn && !isPro ? 'lock' : 'bar-chart'} size={15} color={hero.text} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.statsTitle, { color: colors.text }]} numberOfLines={1}>{isOwn ? 'Your flip stats' : `${name || 'Their'}${name ? '’s' : ''} flip stats`}</Text>
                <Text style={[s.statsSub, { color: colors.subtext }]} numberOfLines={2}>{isOwn && !isPro ? 'See where flipping has taken you, with Pro' : 'Best finds, new artists and how flips rate'}</Text>
              </View>
              <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
            </Pressable>
          )}
          {/* With nothing won yet, up here rather than under twelve grey records. */}
          {isOwn && !started && flipButton}
          <TrophyRoom best={best} art={art} colors={colors} />
        </>
      ) : (
        <View>
          <View style={s.progress}>
            <ListendProgress done={heardIds.size} total={FLIP_POOL.length} text={colors.text} subtext={colors.subtext} fill={colors.tint} track={colors.surface} />
          </View>
          <FilterTabs tabs={TABS} active={tab} onChange={setTab} colors={colors} />
          {tab === 'heard' && lists.heardFromFlip > 0 && (
            <Text style={[s.fromFlip, { color: colors.subtext }]}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{lists.heardFromFlip}</Text> came from a flip
            </Text>
          )}
        </View>
      )}
    </View>
  );

  const ready = isOwn ? isLoaded : theirs !== undefined;
  const barColors = ready && !failed ? { bg: hero.bg, text: hero.text } : { bg: colors.background, text: colors.text };

  return (
    <>
      <Stack.Screen options={{ title: who, headerStyle: { backgroundColor: barColors.bg }, headerTintColor: barColors.text, headerShadowVisible: false }} />
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {!ready ? (
          <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
        ) : failed ? (
          <EmptyList icon="exclamation-circle" title="Couldn’t load these flips" sub="Check your connection and try again." action="Try again" onAction={() => setAttempt(n => n + 1)} colors={colors} />
        ) : (
        <FlatList
          data={view === 'albums' ? rows : NO_ROWS}
          keyExtractor={row => row.key}
          contentContainerStyle={s.list}
          ListHeaderComponent={top}
          showsVerticalScrollIndicator={false}
          initialNumToRender={6}
          maxToRenderPerBatch={4}
          windowSize={7}
          ListEmptyComponent={view === 'trophies' ? null : (
            <EmptyCard
              art="flip"
              title={!isOwn && name && tab === 'flipped' ? `${name} hasn’t flipped yet` : empty.title}
              sub={empty.sub}
              action={isOwn && tab === 'flipped' ? 'Flip a Record' : undefined}
              onAction={openFlip}
              colors={colors}
            />
          )}
          ListFooterComponent={isOwn && (view === 'trophies' ? started : rows.length > 0) ? flipButton : null}
          renderItem={({ item: row }) => (
            <View style={[s.row, { marginTop: withRecords ? PEEK + 14 : GAP + 4 }]}>
              {row.items.map(item => (
                <FlipTile
                  key={item.id}
                  item={item}
                  width={cw}
                  colors={colors}
                  // On someone else's page the tick is still yours, as on every cover.
                  ticked={isOwn ? tab !== 'heard' && item.heard : libraryLoggedIds.has(item.id)}
                  onPress={artworkUrl => openAlbum(item, artworkUrl)}
                />
              ))}
            </View>
          )}
        />
        )}
      </View>
      {logged.page}
    </>
  );
}

const s = StyleSheet.create({
  progress: { paddingHorizontal: PADDING, paddingTop: 26, paddingBottom: 8 },
  list:       { paddingBottom: 48 },
  row:        { flexDirection: 'row', gap: GAP, paddingHorizontal: PADDING },
  fromFlip:   { fontSize: 14, paddingHorizontal: PADDING, marginTop: 6 },
  overscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },
  heroRow:    { flexDirection: 'row', alignItems: 'center', gap: 18 },
  switch:     { flexDirection: 'row', borderRadius: 22, padding: 4, marginTop: 18 },
  switchTab:  { flex: 1, borderRadius: 18, paddingVertical: 9, alignItems: 'center' },
  switchText: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  stats:      { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: PADDING, marginTop: 16, borderRadius: 18, padding: 14 },
  statsIcon:  { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  statsTitle: { fontSize: 15.5, fontWeight: '800', letterSpacing: -0.3 },
  statsSub:   { fontSize: 13, lineHeight: 17, marginTop: 1 },
  hero:       { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  level:      { fontSize: 23, fontWeight: '800', letterSpacing: -0.7 },
  heroLine:   { fontSize: 14, lineHeight: 20, fontWeight: '600', marginTop: 1 },
  flipBtn:    { marginHorizontal: PADDING, marginTop: 26, borderRadius: 26, paddingVertical: 16, alignItems: 'center' },
  flipBtnText: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  // Only the part above the sleeve is drawn, so nothing shows through a cover.
  peek:       { position: 'absolute', top: -PEEK, height: PEEK + 12, overflow: 'hidden' },
  disc:       { backgroundColor: '#1A0F0A' },
  discDark:   { backgroundColor: '#F5ECD8' },
  groove:     { position: 'absolute', borderWidth: 1, borderColor: 'rgba(245,236,216,0.22)' },
  grooveDark: { borderColor: 'rgba(26,15,10,0.16)' },
});
