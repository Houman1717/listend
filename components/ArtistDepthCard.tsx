import { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { libraryMatcher } from '@/lib/albumMatch';
import { StatTile } from '@/components/StatTile';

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

type CardColors = { text: string; subtext: string; textMuted: string; tint: string; border: string; surface: string };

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
  colors: CardColors;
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

  const deepest = candidates[0]?.[1].length ?? 0;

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

  const theirs    = userId ? 'their' : 'your';
  const them      = userId ? 'They’ve' : 'You’ve';
  const tileProps = { tint: colors.tint, textColor: colors.text, subtextColor: colors.subtext, bg: colors.surface, border: colors.border };
  const complete  = rows.filter(r => r.logged >= r.total).length;
  const lead      = rows[0];

  return (
    <View style={[st.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={st.titleRow}>
        <Text style={[st.title, { color: colors.textMuted }]}>ARTIST DEPTH</Text>
        <Text style={[st.titleValue, { color: colors.text }]}>{multiCount} artist{multiCount !== 1 ? 's' : ''}</Text>
      </View>

      <View style={st.tileRow}>
        <StatTile icon="users" value={multiCount} label={`${MIN_LOGGED}+ albums`} {...tileProps} />
        <StatTile icon="trophy" value={deepest || '—'} unit=" albums" label="Deepest" {...tileProps} />
        <StatTile icon="check" value={rows.length === 0 ? (settled ? '—' : '…') : complete} label="Complete" {...tileProps} />
      </View>

      <View style={st.section}>
        <View>
          <Text style={[st.sectionTitle, { color: colors.text }]}>
            {lead
              ? `${them} heard ${lead.logged} of ${lead.total} ${lead.artist} album${lead.total !== 1 ? 's' : ''}`
              : `How deep ${theirs} favourites go`}
          </Text>
          <Text style={[st.sub, { color: colors.subtext, marginTop: 2 }]}>
            {rows.length === 0
              ? (settled
                  ? 'Couldn’t reach the catalogue for these artists — try again later.'
                  : 'Checking these artists’ discographies…')
              : 'Studio albums only — EPs, live records and compilations don’t count.'}
          </Text>
        </View>

        {rows.map(row => {
          const pct  = Math.round((row.logged / row.total) * 100);
          const done = row.logged >= row.total;
          return (
            <Pressable
              key={row.artist}
              onPress={() => onArtistPress(row.artist, row.imageUrl)}
              style={({ pressed }) => [st.row, { opacity: pressed ? 0.7 : 1 }]}>
              {row.imageUrl ? (
                <ExpoImage source={{ uri: row.imageUrl }} style={st.photo} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[st.photo, { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }]}>
                  <Text style={[st.initial, { color: colors.subtext }]}>{row.artist.charAt(0).toUpperCase()}</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 5 }}>
                <View style={st.nameRow}>
                  <Text style={[st.name, { color: colors.text }]} numberOfLines={1}>{row.artist}</Text>
                  {done ? (
                    <View style={[st.chip, { backgroundColor: colors.tint }]}>
                      <FontAwesome name="check" size={9} color={colors.surface} />
                      <Text style={[st.chipText, { color: colors.surface }]}>Complete</Text>
                    </View>
                  ) : (
                    <Text style={[st.count, { color: colors.subtext }]}>{row.logged} / {row.total}</Text>
                  )}
                </View>
                <View style={[st.track, { backgroundColor: colors.border }]}>
                  <View style={[st.fill, { backgroundColor: colors.tint, width: `${Math.max(pct, 2)}%` }]} />
                </View>
                <Text style={[st.pct, { color: colors.subtext }]}>
                  {done ? `All ${row.total} album${row.total !== 1 ? 's' : ''} logged` : `${pct}% of the discography`}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  card:         { borderRadius: 14, padding: 18, borderWidth: StyleSheet.hairlineWidth },
  titleRow:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  title:        { fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  titleValue:   { fontSize: 15, fontWeight: '700' },
  tileRow:      { flexDirection: 'row', gap: 8 },
  section:      { paddingTop: 22, gap: 14 },
  sectionTitle: { fontSize: 15, fontWeight: '700' },
  sub:          { fontSize: 12, fontWeight: '500', lineHeight: 17 },
  row:          { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photo:        { width: 52, height: 52, borderRadius: 26 },
  initial:      { fontSize: 18, fontWeight: '700' },
  nameRow:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name:         { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  count:        { fontSize: 13, fontWeight: '700' },
  chip:         { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 7, paddingVertical: 3, borderRadius: 7 },
  chipText:     { fontSize: 11, fontWeight: '800' },
  track:        { height: 6, borderRadius: 3, overflow: 'hidden' },
  fill:         { height: 6, borderRadius: 3 },
  pct:          { fontSize: 11, fontWeight: '500' },
});
