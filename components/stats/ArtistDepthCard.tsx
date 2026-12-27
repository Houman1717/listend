import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { libraryMatcher } from '@/lib/albumMatch';
import { blend } from '@/lib/coverColor';
import { ArtistPic, CardTitle, StatsCard, plural, type StatsColors } from '@/components/stats/StatsKit';

// How far into an artist you've actually gone: logged studio albums against
// the whole studio discography. "Most Listend Artists" already says who you
// play most — this says whose catalogue you've finished and whose you've
// barely started, which is the number that makes someone go and log more.
//
// Studio albums only (the `albums` bucket the discography endpoint already
// groups and de-duplicates). EPs, live records and compilations are left out
// for the same reason Artist Rating leaves out the last two: a greatest-hits
// package or a tour live album isn't a gap in a catalogue.

// Artists shown, and the floor to be considered at all: one logged album is
// not "depth", it's a toe in the water.
const DEPTH_ARTISTS = 6;
const MIN_LOGGED    = 2;

type CatalogAlbum = { id: string; title: string };
type Depth = { artist: string; logged: number; total: number; imageUrl?: string };

export function ArtistDepthCard({
  userId,
  albums,
  colors,
  onArtistPress,
  artistImages,
}: {
  /** Whose library: null for your own. Only changes the wording. */
  userId: string | null;
  albums: LoggedAlbum[];
  colors: StatsColors;
  onArtistPress: (artist: string, imageUrl?: string) => void;
  /** Photos My Stats has already fetched for its other artist cards. */
  artistImages?: Record<string, string>;
}) {
  // The artists worth asking the catalogue about: most logged first.
  const candidates = useMemo(() => {
    const byArtist = new Map<string, LoggedAlbum[]>();
    for (const album of albums) {
      const name = album.artist?.trim();
      if (!name) continue;
      const list = byArtist.get(name);
      if (list) list.push(album); else byArtist.set(name, [album]);
    }
    return [...byArtist.entries()]
      .filter(([, list]) => list.length >= MIN_LOGGED)
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, DEPTH_ARTISTS);
  }, [albums]);

  const multiCount = useMemo(() => {
    const counts = new Map<string, number>();
    for (const album of albums) {
      const name = album.artist?.trim();
      if (!name) continue;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    return [...counts.values()].filter(n => n >= MIN_LOGGED).length;
  }, [albums]);

  // Discography sizes, keyed by artist name. Each artist costs one search (for
  // the Apple Music id) plus one discography fetch, both cached server-side.
  const [totals, setTotals] = useState<Record<string, { total: number; catalog: CatalogAlbum[]; imageUrl?: string }>>({});
  // Set once the catalogue round-trip has come back, however it went, so the
  // tiles can stop saying "loading" when every lookup failed.
  const [settled, setSettled] = useState(false);
  const requested = useRef(new Set<string>());
  // Unmount only. An in-flight lookup must NOT be dropped when the effect
  // re-runs: `candidates` is a fresh array every time the library changes
  // identity (the re-listen hydration alone does that once per load), and the
  // `requested` guard then refuses to ask again — so a per-run abort flag
  // threw away the one answer the card was ever going to get.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  // Keyed on the names themselves, so a new array holding the same artists
  // doesn't re-enter the effect at all.
  const namesKey = candidates.map(([name]) => name).join('|');

  useEffect(() => {
    const names = (namesKey ? namesKey.split('|') : []).filter(n => !requested.current.has(n));
    if (names.length === 0) return;
    names.forEach(n => requested.current.add(n));
    const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

    Promise.allSettled(names.map(async name => {
      const found: { id?: string; artworkUrl?: string }[] = await fetch(
        `${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`,
      ).then(r => (r.ok ? r.json() : []));
      const artistId = found?.[0]?.id;
      // Real Apple Music artist ids are numeric; anything else can't be asked
      // for a discography, so the artist is simply left out of the card.
      if (!artistId || !/^\d+$/.test(String(artistId))) return null;
      const disc: { albums?: CatalogAlbum[] } = await fetch(
        `${API_URL}/catalog/artist/${artistId}/albums`,
      ).then(r => (r.ok ? r.json() : {}));
      const catalog = Array.isArray(disc?.albums) ? disc.albums : [];
      if (catalog.length === 0) return null;
      return { name, total: catalog.length, catalog, imageUrl: found[0]?.artworkUrl };
    })).then(results => {
      if (!mounted.current) return;
      const next: Record<string, { total: number; catalog: CatalogAlbum[]; imageUrl?: string }> = {};
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          next[r.value.name] = { total: r.value.total, catalog: r.value.catalog, imageUrl: r.value.imageUrl };
        }
      }
      setSettled(true);
      if (Object.keys(next).length > 0) setTotals(prev => ({ ...prev, ...next }));
    });
  }, [namesKey]);

  // Matched through libraryMatcher, not an exact title compare: the library
  // holds whatever edition tag Apple Music returned when the album was logged
  // ("OK Computer OKNOTOK 1997 2017"), which never equals the catalogue title.
  const rows = useMemo<Depth[]>(() => {
    const out: Depth[] = [];
    for (const [artist, logged] of candidates) {
      const entry = totals[artist];
      if (!entry) continue;
      const isLogged = libraryMatcher(logged);
      const done = entry.catalog.filter(a => isLogged({ title: a.title, artist })).length;
      // A capped count: the user can own more editions than the catalogue lists.
      out.push({
        artist,
        logged: Math.min(done, entry.total),
        total: entry.total,
        imageUrl: entry.imageUrl ?? artistImages?.[artist],
      });
    }
    return out.sort((a, b) =>
      b.logged / b.total - a.logged / a.total || b.logged - a.logged || a.artist.localeCompare(b.artist));
  }, [candidates, totals, artistImages]);

  if (candidates.length === 0) return null;

  const have     = userId ? 'They’ve' : 'You’ve';
  const complete = rows.filter(r => r.logged >= r.total).length;
  const lead     = rows[0];
  const title    = !lead ? `How much of ${userId ? 'their' : 'your'} favourites`
    : lead.logged >= lead.total ? `${have} heard every ${lead.artist.replace(/^The /, '')} album`
    : `${have} heard ${lead.logged} of ${lead.total} ${lead.artist} albums`;
  const sub      = rows.length > 0 ? `How much of each artist ${userId ? 'they’ve' : 'you’ve'} logged, studio albums only`
    : settled ? 'Couldn’t reach the catalogue for these artists. Try again later.' : 'Checking these artists’ albums…';

  return (
    <StatsCard colors={colors} style={{ gap: 16 }}>
      <CardTitle title={title} sub={sub} colors={colors} />
      {rows.length > 0 && (
        <View style={st.grid}>
          {rows.map(row => (
            <Pressable
              key={row.artist}
              onPress={() => onArtistPress(row.artist, row.imageUrl)}
              accessibilityRole="button"
              accessibilityLabel={`${row.artist}, ${row.logged} of ${row.total} albums`}
              style={({ pressed }) => [st.item, { opacity: pressed ? 0.7 : 1 }]}>
              <Ring share={row.logged / row.total} size={92} color={colors.tint} track={blend(colors.tint, colors.surface, 0.62)}>
                <ArtistPic name={row.artist} uri={row.imageUrl} size={84} ring={colors.surface} colors={colors} />
              </Ring>
              <Text style={[st.count, { color: colors.text }]}>{row.logged} of {row.total}</Text>
              <Text style={[st.name, { color: colors.subtext }]} numberOfLines={1}>{row.artist}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <Text style={[st.name, { color: colors.subtext }]}>
        {plural(multiCount, 'artist')} with {MIN_LOGGED} or more albums{rows.length > 0 ? `, ${complete} complete` : ''}
      </Text>
    </StatsCard>
  );
}

/** A ring filled clockwise from the top. No SVG in the app, so it's two turning halves. */
function Ring({ share, size, color, track, children }: { share: number; size: number; color: string; track: string; children: ReactNode }) {
  const r = size / 2;
  const deg = Math.min(1, share) * 360;
  const half = { position: 'absolute' as const, top: 0, width: r, height: size, overflow: 'hidden' as const };
  return (
    <View style={{ width: size, height: size, borderRadius: r, backgroundColor: deg >= 360 ? color : track, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      {deg < 360 && (
        <>
          <View style={[half, { left: r }]}>
            <View style={[half, { left: 0, borderTopRightRadius: r, borderBottomRightRadius: r, backgroundColor: color, transform: [{ translateX: -r / 2 }, { rotate: `${Math.min(deg, 180) - 180}deg` }, { translateX: r / 2 }] }]} />
          </View>
          {deg > 180 && (
            <View style={[half, { left: 0 }]}>
              <View style={[half, { left: 0, borderTopLeftRadius: r, borderBottomLeftRadius: r, backgroundColor: color, transform: [{ translateX: r / 2 }, { rotate: `${deg - 360}deg` }, { translateX: -r / 2 }] }]} />
            </View>
          )}
        </>
      )}
      {children}
    </View>
  );
}

const st = StyleSheet.create({
  grid:  { flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 },
  item:  { width: '33.33%', alignItems: 'center', paddingHorizontal: 3 },
  count: { fontSize: 16, fontWeight: '800', marginTop: 7 },
  name:  { fontSize: 13.5, fontWeight: '500' },
});
