import { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import { EmptyList, FilterTabs, ListendProgress } from '@/components/ListChrome';
import { AlbumGridCard, cardWidth, COLS, GAP, PADDING } from '@/components/AlbumGridCard';
import { FLIP_POOL } from '@/constants/FlipPool';
import { useAlbums } from '@/context/AlbumsContext';
import { useFlip } from '@/context/FlipContext';
import { useAppColors } from '@/hooks/useAppColors';
import { hex, mix, rgb } from '@/lib/coverColor';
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

function gridRows(items: Item[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < items.length; i += COLS) rows.push({ key: items[i].id, items: items.slice(i, i + COLS) });
  return rows;
}

/** The top of a record, showing over the sleeve of an album that came from a flip. */
function PeekingRecord({ width }: { width: number }) {
  const c = useAppColors();
  const isDark = useColorScheme() === 'dark';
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

function FlipTile({ item, width, isDark, showMark, onPress }: {
  item: Item; width: number; isDark: boolean; showMark: boolean; onPress: (artworkUrl: string) => void;
}) {
  const colors = useAppColors();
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
    {item.flipped && <PeekingRecord width={width} />}
    <AlbumGridCard
      album={{ id: item.id, title: item.title, artist: item.artist, artworkUrl: cover }}
      width={width}
      isDark={isDark}
      isLogged={showMark && item.heard}
      textColor={colors.text}
      subColor={colors.subtext}
      onPress={() => onPress(cover)}
    />
    </View>
  );
}

/** Everything flipped, what's still to hear, and how much of the pool is done. */
export default function MyFlipsScreen() {
  const { width } = useWindowDimensions();
  const cw = cardWidth(width);
  const colors = useAppColors();
  const isDark = useColorScheme() === 'dark';
  const router = useRouter();
  const { history, libraryLoggedIds, isLoaded } = useFlip();
  const { loggedAlbums } = useAlbums();
  const { tab: openTab } = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(TABS.find(t => t.key === openTab)?.key ?? 'flipped');

  const lists = useMemo(() => {
    const find = libraryFinder(loggedAlbums);
    const pool = new Map(FLIP_POOL.map(a => [a.id, a]));
    const toItem = (r: { id: string; title: string; artist: string; year: number }, loggedFlip: boolean): Item => {
      const known = pool.get(r.id);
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
    for (const r of history) if (!flips.has(r.id)) flips.set(r.id, toItem(r, r.status === 'logged'));
    const flipped = [...flips.values()];
    const others  = FLIP_POOL.filter(a => libraryLoggedIds.has(a.id) && !flips.has(a.id)).map(a => toItem(a, true));
    return {
      flipped: gridRows(flipped),
      unheard: gridRows(flipped.filter(i => !i.heard)),
      heard:   gridRows([...flipped.filter(i => i.heard).map(i => ({ ...i, flipped: true })), ...others].sort((a, b) => b.loggedAt - a.loggedAt)),
      heardFromFlip: flipped.filter(i => i.heard).length,
    };
  }, [history, libraryLoggedIds, loggedAlbums]);

  return (
    <>
      <Stack.Screen options={{ title: 'Your Flips', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        <View style={s.progress}>
          <ListendProgress done={libraryLoggedIds.size} total={FLIP_POOL.length} text={colors.text} subtext={colors.subtext} fill={colors.tint} track={colors.surface} />
        </View>
        <FilterTabs tabs={TABS} active={tab} onChange={setTab} colors={colors} />
        <FlatList
          key={tab}
          data={lists[tab]}
          keyExtractor={row => row.key}
          contentContainerStyle={[s.grid, tab === 'heard' && s.gridWithRecords]}
          ListHeaderComponent={tab === 'heard' && lists.heardFromFlip > 0 ? (
            <Text style={[s.fromFlip, { color: colors.subtext }]}>
              <Text style={{ color: colors.text, fontWeight: '800' }}>{lists.heardFromFlip}</Text> came from a flip
            </Text>
          ) : null}
          showsVerticalScrollIndicator={false}
          initialNumToRender={6}
          maxToRenderPerBatch={4}
          windowSize={7}
          ListEmptyComponent={isLoaded ? (
            <EmptyList
              icon="random"
              title={EMPTY[tab].title}
              sub={EMPTY[tab].sub}
              action={tab === 'flipped' ? 'Flip a Record' : undefined}
              onAction={() => (router.canGoBack() ? router.back() : router.replace('/flip-a-record' as any))}
              colors={colors}
            />
          ) : null}
          renderItem={({ item: row }) => (
            <View style={s.row}>
              {row.items.map(item => (
                <FlipTile
                  key={item.id}
                  item={item}
                  width={cw}
                  isDark={isDark}
                  showMark={tab !== 'heard'}
                  onPress={artworkUrl => router.push({
                    pathname: '/album-detail',
                    params: { id: item.albumId ?? item.id, title: item.title, artist: item.artist, year: String(item.year), artworkUrl },
                  } as any)}
                />
              ))}
            </View>
          )}
        />
      </View>
    </>
  );
}

const s = StyleSheet.create({
  progress: { paddingHorizontal: PADDING, paddingTop: 8, paddingBottom: 8 },
  grid:     { padding: PADDING, paddingTop: 6, paddingBottom: 48, rowGap: GAP + 4 },
  row:        { flexDirection: 'row', gap: GAP },
  gridWithRecords: { rowGap: PEEK + 14 },
  fromFlip:   { fontSize: 14 },
  // Only the part above the sleeve is drawn, so nothing shows through a cover.
  peek:       { position: 'absolute', top: -PEEK, height: PEEK + 12, overflow: 'hidden' },
  disc:       { backgroundColor: '#1A0F0A' },
  discDark:   { backgroundColor: '#F5ECD8' },
  groove:     { position: 'absolute', borderWidth: 1, borderColor: 'rgba(245,236,216,0.22)' },
  grooveDark: { borderColor: 'rgba(26,15,10,0.16)' },
});
