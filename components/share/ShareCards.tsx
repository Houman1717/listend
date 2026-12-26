import { useEffect, useState } from 'react';
import { View, Text, Image, type ViewStyle } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { LoggedAlbum, TopAlbum, TopArtist, TopSong } from '@/context/AlbumsContext';
import { readableTierColor } from '@/lib/flipStreak';
import { effectiveRating } from '@/lib/effectiveRating';
import { RATING_LABELS } from '@/components/VolumeRatingPicker';
import VolumeBars from '@/components/VolumeBars';
import { ListendProgress } from '@/components/ListChrome';
import { useCoverColors } from '@/hooks/useCoverColors';
import { cleanSongTitle } from '@/components/TopSongsCredits';
import { accentHero, textOn } from '@/lib/coverColor';

const APP_ICON = require('@/assets/images/icon.png');
import Colors, { PALETTE } from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';

// Shareable image cards (Instagram Story size). Each card is laid out at
// CARD_W x CARD_H points and captured at 1080x1920 by ShareCardSheet, so every
// size here is in "story points" (1pt = 3px in the saved image).
//
// Colours are always passed in (the user's Pro theme, or the default Listend
// palette), never read from the app's light/dark scheme: a card should look
// the same whether it was made at noon or midnight.

export const CARD_W = 360;
export const CARD_H = 640;
/** The number one's cover on chart cards. */
export const HERO_COVER = 120;

export type CardColors = {
  background: string;
  surface: string;
  text: string;
  subtext: string;
  tint: string;
};

/** Free users' cards, and Pro users on the default theme. */
export const DEFAULT_CARD_COLORS: CardColors = {
  background: PALETTE.background,
  surface: PALETTE.surface,
  text: PALETTE.textPrimary,
  subtext: PALETTE.textSecondary,
  tint: PALETTE.accent,
};

/** Your cards look like your app: your Pro theme, else the light or dark Listend look you're using. */
export function useOwnCardColors(): CardColors {
  const { isPro, proTheme } = usePro();
  const scheme = useColorScheme();
  const t = isPro && proTheme && proTheme !== 'default'
    ? themeToColors(getProTheme(proTheme))
    : Colors[scheme ?? 'dark'];
  return { background: t.background, surface: t.surface, text: t.text, subtext: t.subtext, tint: t.tint };
}

/** Apple's CDN serves any {n}x{n}bb; ask for enough pixels for a 3x capture. */
export function coverAt(url: string | undefined, pt: number): string | undefined {
  if (!url) return undefined;
  const n = Math.min(Math.ceil((pt * 3) / 100) * 100, 1200);
  return url
    .replace('{w}', String(n)).replace('{h}', String(n))
    .replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, `/${n}x${n}bb.$1`)
    .replace(/\/front-(250|500)$/, '/front-1200');
}

/** "Abbey Road (Remastered 2009)" → "Abbey Road": edition noise wastes card space. */
export function cardTitle(title: string): string {
  return title
    .replace(/\s*[([][^)\]]*\b(remaster(ed)?|deluxe|expanded|anniversary|edition|bonus|version)\b[^)\]]*[)\]]/gi, '')
    .replace(/\s+-\s+(\d{4}\s+)?remaster(ed)?.*$/i, '')
    .trim() || title;
}

// ─── Shared pieces ────────────────────────────────────────────────────────────

/**
 * With a title: the solid accent block from the top of the Listend page, then
 * the content. Without: one flat colour edge to edge (reviews).
 */
export function Frame({ colors, handle, children, footer, title, eyebrow }: {
  colors: CardColors; handle: string; children: React.ReactNode; footer?: string; title?: string; eyebrow?: string;
}) {
  const hero = accentHero(colors);
  const brand = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Image source={APP_ICON} style={{ width: 26, height: 26, borderRadius: 7 }} />
      <Text style={{ color: title ? hero.text : colors.text, fontSize: 17, fontWeight: '800', letterSpacing: -0.4 }}>Listend</Text>
    </View>
  );
  return (
    <View style={{ width: CARD_W, height: CARD_H, backgroundColor: colors.background }}>
      {title ? (
        <View style={{ backgroundColor: hero.bg, paddingHorizontal: 26, paddingTop: 26, paddingBottom: 18, borderBottomLeftRadius: 26, borderBottomRightRadius: 26 }}>
          {brand}
          {!!eyebrow && <Text style={{ color: hero.subtext, fontSize: 14, fontWeight: '700', marginTop: 12 }}>{eyebrow}</Text>}
          <Text style={{ color: hero.text, fontSize: 29, fontWeight: '800', letterSpacing: -0.9, lineHeight: 35, marginTop: eyebrow ? 0 : 12 }} numberOfLines={1} adjustsFontSizeToFit>
            {title}
          </Text>
        </View>
      ) : <View style={{ paddingHorizontal: 26, paddingTop: 30 }}>{brand}</View>}
      <View style={{ flex: 1, paddingHorizontal: 26, paddingTop: 18, paddingBottom: 24 }}>
        <View style={{ flex: 1 }}>{children}</View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 14 }}>
          <Text style={{ color: colors.subtext, fontSize: 12.5, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
            {handle ? `@${handle}` : ''}
          </Text>
          <Text style={{ color: colors.subtext, fontSize: 12.5, fontWeight: '600' }}>{footer ?? 'listend.uk'}</Text>
        </View>
      </View>
    </View>
  );
}

/** The colours a cover gives a card, else the theme's own surface. */
function useCardCover(url: string | undefined, colors: CardColors) {
  return useCoverColors(url) ?? {
    bg: colors.surface, text: colors.text, subtext: colors.subtext, chip: colors.background, off: colors.subtext + '40', isDark: textOn(colors.background) === '#FFFFFF',
  };
}

/** Chart position, tucked into a cover's corner as it is in the app. */
export function Rank({ n, colors, size = 22, radius = 8, round }: { n: number; colors: CardColors; size?: number; radius?: number; round?: boolean }) {
  return (
    <View style={{
      position: 'absolute', left: 0, bottom: 0, width: size, height: size, backgroundColor: colors.tint,
      alignItems: 'center', justifyContent: 'center',
      ...(round ? { borderRadius: size / 2 } : { borderBottomLeftRadius: radius, borderTopRightRadius: radius }),
    }}>
      <Text style={{ color: textOn(colors.tint), fontSize: size * 0.56, fontWeight: '800' }}>{n}</Text>
    </View>
  );
}

/** Number one: a wide block in the colour of its own cover. */
export function NumberOne({ url, title, sub, rating, round, colors }: {
  url?: string; title: string; sub?: string; rating?: number; round?: boolean; colors: CardColors;
}) {
  const c = useCardCover(coverAt(url, HERO_COVER), colors);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 12, borderRadius: 18, backgroundColor: c.bg }}>
      <View>
        <Cover url={url} size={HERO_COVER} colors={colors} radius={round ? HERO_COVER / 2 : 10} />
        <Rank n={1} colors={colors} size={28} radius={10} round={round} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: c.text, fontSize: 19, lineHeight: 23, fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={3}>{title}</Text>
        {!!sub && <Text style={{ color: c.subtext, fontSize: 13.5, fontWeight: '500', marginTop: 3 }} numberOfLines={1}>{sub}</Text>}
        {!!rating && (
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, marginTop: 9 }}>
            <FontAwesome name="volume-up" size={12} color={c.text} />
            <VolumeBars rating={rating} activeColor={c.text} inactiveColor={c.off} heights={[3, 4, 5, 6, 7, 9, 11, 13, 15, 17]} barWidth={2.5} gap={1.5} />
            <Text style={{ color: c.text, fontSize: 16, fontWeight: '800', lineHeight: 17, marginBottom: -1 }}>{rating}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

/** Solid rounded panel, the app's stat cards. */
export function Panel({ colors, children, style }: { colors: CardColors; children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ backgroundColor: colors.surface, borderRadius: 16, padding: 13 }, style]}>{children}</View>;
}

/** fetchSize: the size whose URL the sheet preloaded, when drawn smaller than that. */
export function Cover({ url, size, colors, radius = 8, fetchSize }: { url?: string; size: number; colors: CardColors; radius?: number; fetchSize?: number }) {
  const src = coverAt(url, fetchSize ?? size);
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surface }}>
      {src ? <ExpoImage source={{ uri: src }} style={{ width: size, height: size }} contentFit="cover" cachePolicy="memory-disk" transition={0} /> : null}
    </View>
  );
}

export function Stat({ value, label, colors, small, flex = 1 }: {
  value: string | number; label: string; colors: CardColors; small?: boolean; flex?: number;
}) {
  return (
    <Panel colors={colors} style={{ flex, minWidth: 0, paddingVertical: 11 }}>
      <Text style={{ color: colors.text, fontSize: small ? 16 : 24, lineHeight: small ? 21 : 29, fontWeight: '800', letterSpacing: -0.5 }} numberOfLines={1}>
        {value}
      </Text>
      <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 1 }} numberOfLines={1}>{label}</Text>
    </Panel>
  );
}

// ─── Month / Year in Review ───────────────────────────────────────────────────

export function periodStats(albums: LoggedAlbum[]) {
  const byArtist = new Map<string, number>();
  for (const a of albums) byArtist.set(a.artist, (byArtist.get(a.artist) ?? 0) + 1);
  const topArtist = [...byArtist.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const rated = albums.filter(a => effectiveRating(a) > 0);
  const avg = rated.length ? rated.reduce((s, a) => s + effectiveRating(a), 0) / rated.length : 0;
  const ms = albums.reduce((s, a) => s + (a.durationMs ?? 0), 0);
  const seen = new Set<string>();
  const best = [...albums]
    .sort((a, b) => effectiveRating(b) - effectiveRating(a)
      || new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime())
    .filter(a => { if (seen.has(a.id)) return false; seen.add(a.id); return true; });
  return {
    count: albums.length,
    artists: byArtist.size,
    topArtist,
    avg: avg ? avg.toFixed(1) : '',
    hours: ms > 0 ? Math.round(ms / 3_600_000) : 0,
    covers: best.filter(a => a.artworkUrl).map(a => a.artworkUrl!),
    topRated: rated.length ? best[0] : null,
  };
}

/**
 * Free users get the teaser (covers, album count, top artist); Pro users get
 * the full card. The free one is still a proper card worth posting: every post
 * is an advert, and the gap between the two is what sells Pro.
 */
export function PeriodCard({ title, albums, full, colors, handle }: {
  /** "My 2026 in music" / "My October". */
  title: string;
  albums: LoggedAlbum[];
  full: boolean;
  colors: CardColors;
  handle: string;
}) {
  const s = periodStats(albums);
  const GAP = 6;
  const cols = 3;
  const tile = (CARD_W - 52 - GAP * (cols - 1)) / cols;
  const covers = s.covers.slice(0, full ? 6 : 9);

  return (
    <Frame colors={colors} handle={handle} title={title}>
      {covers.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}>
          {covers.map((u, i) => <Cover key={i} url={u} size={tile} colors={colors} radius={10} />)}
        </View>
      )}

      {full ? (
        <View style={{ marginTop: 14, gap: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat value={s.count} label={s.count === 1 ? 'album' : 'albums'} colors={colors} />
            <Stat value={s.hours ? `${s.hours}h` : '—'} label="listened" colors={colors} />
            <Stat value={s.avg || '—'} label="avg rating" colors={colors} />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Stat value={s.topArtist || '—'} label="top artist" colors={colors} small flex={2.1} />
            <Stat value={s.artists} label="artists" colors={colors} small />
          </View>
          {s.topRated && (
            <Panel colors={colors} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <FontAwesome name="trophy" size={14} color={colors.tint} />
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700', flex: 1 }} numberOfLines={1}>{cardTitle(s.topRated.title)}</Text>
              <Text style={{ color: colors.subtext, fontSize: 13, fontWeight: '700' }}>{effectiveRating(s.topRated)}/10</Text>
            </Panel>
          )}
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
          <Stat value={s.count} label={s.count === 1 ? 'album' : 'albums'} colors={colors} />
          {!!s.topArtist && <Stat value={s.topArtist} label="top artist" colors={colors} flex={2.1} />}
        </View>
      )}
    </Frame>
  );
}

export function periodCardImages(albums: LoggedAlbum[], full: boolean): string[] {
  const tile = (CARD_W - 52 - 12) / 3;
  return periodStats(albums).covers.slice(0, full ? 6 : 9).map(u => coverAt(u, tile)!).filter(Boolean);
}

// ─── Review ───────────────────────────────────────────────────────────────────

export type ReviewCardAlbum = { title: string; artist: string; year?: number; artworkUrl?: string };

const REVIEW_COVER = 236;

// The whole review always goes on the card, never "…". Short reviews get the
// big cover; as the text grows the card steps down these layouts (smaller
// cover, then cover beside the title, then smaller type) until it fits.
// Album reviews cap at 1000 characters, which fits the last step with room
// to spare; only something past that would still be clipped.
type ReviewLayout = { cover: number; row: boolean; font: number; line: number };
const REVIEW_LAYOUTS: ReviewLayout[] = [
  { cover: REVIEW_COVER, row: false, font: 15, line: 22 },
  { cover: 196, row: false, font: 15, line: 22 },
  { cover: 156, row: false, font: 14, line: 20 },
  { cover: 96, row: true, font: 14, line: 20 },
  { cover: 88, row: true, font: 13, line: 18.5 },
  { cover: 80, row: true, font: 12, line: 17 },
  { cover: 72, row: true, font: 11, line: 15.5 },
];

/** One flat block in the cover's colour, the same as opening the review in the app. */
export function ReviewCard({ album, rating, review, colors: theme, handle }: {
  album: ReviewCardAlbum; rating: number; review?: string; colors: CardColors; handle: string;
}) {
  const c = useCardCover(coverAt(album.artworkUrl, REVIEW_COVER), theme);
  const colors: CardColors = { background: c.bg, surface: c.chip, text: c.text, subtext: c.subtext, tint: c.text };
  const text = (review ?? '').trim();
  const [step, setStep] = useState(0);
  const [space, setSpace] = useState(0);
  const [content, setContent] = useState(0);
  const [textH, setTextH] = useState(0);
  const [clamp, setClamp] = useState<number | undefined>(undefined);
  useEffect(() => { setStep(0); setContent(0); setClamp(undefined); }, [text, rating, album.title]);
  // Measure, and drop a step while the content is taller than the space. On
  // the last step, clip to whole lines rather than cut a line in half.
  useEffect(() => {
    if (!(space > 0 && content > space + 0.5) || clamp !== undefined) return;
    // Forget the old height so the next step waits for its own measurement.
    if (step < REVIEW_LAYOUTS.length - 1) { setContent(0); setStep(step + 1); }
    else setClamp(Math.max(1, Math.floor((space - (content - textH)) / REVIEW_LAYOUTS[step].line)));
  }, [space, content, textH, step, clamp]);
  const L = REVIEW_LAYOUTS[step];

  const titleBlock = (
    <>
      <Text style={{ color: colors.text, fontSize: L.row ? 18 : 22, fontWeight: '800', letterSpacing: -0.5, marginTop: L.row ? 0 : 18 }} numberOfLines={2}>
        {cardTitle(album.title)}
      </Text>
      <Text style={{ color: colors.subtext, fontSize: L.row ? 13 : 14, marginTop: 3 }} numberOfLines={1}>
        {album.artist}{album.year ? ` · ${album.year}` : ''}
      </Text>
      {rating > 0 && (
        // The app's signature volume rating, at the size it has in the app:
        // speaker, ten-bar staircase, score, then the rating's name.
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 7, marginTop: L.row ? 10 : 12 }}>
          <FontAwesome name="volume-up" size={14} color={colors.tint} />
          <VolumeBars
            rating={rating}
            activeColor={colors.tint}
            inactiveColor={c.off}
            heights={[4, 5, 6.5, 8, 9.5, 11, 12.5, 14, 15.5, 17]}
            barWidth={3}
            gap={2}
          />
          <Text style={{ color: colors.tint, fontSize: 17, fontWeight: '800', lineHeight: 18, marginBottom: -1 }}>{rating}</Text>
          <Text style={{ color: colors.subtext, fontSize: 13.5, lineHeight: 18, marginBottom: -1 }} numberOfLines={1}>· {RATING_LABELS[rating] ?? ''}</Text>
        </View>
      )}
    </>
  );

  return (
    <Frame colors={colors} handle={handle}>
      <View style={{ flex: 1, justifyContent: 'center', overflow: 'hidden' }}
        onLayout={e => setSpace(e.nativeEvent.layout.height)}>
      <View onLayout={e => setContent(e.nativeEvent.layout.height)}>
      {L.row ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Cover url={album.artworkUrl} size={L.cover} fetchSize={REVIEW_COVER} colors={colors} radius={10} />
          <View style={{ flex: 1 }}>{titleBlock}</View>
        </View>
      ) : (
        <>
          <View style={{ alignItems: 'center' }}>
            <Cover url={album.artworkUrl} size={L.cover} fetchSize={REVIEW_COVER} colors={colors} radius={12} />
          </View>
          {titleBlock}
        </>
      )}
      {text.length > 0 && (
        <Text style={{ color: colors.text, fontSize: L.font, lineHeight: L.line, marginTop: L.row ? 16 : 12, fontWeight: '500' }}
          onLayout={e => setTextH(e.nativeEvent.layout.height)}
          numberOfLines={clamp}>
          {text}
        </Text>
      )}
      </View>
      </View>
    </Frame>
  );
}

export function reviewCardImages(album: ReviewCardAlbum): string[] {
  const u = coverAt(album.artworkUrl, REVIEW_COVER);
  return u ? [u] : [];
}

// ─── Top 5s ───────────────────────────────────────────────────────────────────

export type Top5Mode = 'albums' | 'artists' | 'songs' | 'all';
export const TOP5_MODES: { key: Top5Mode; label: string }[] = [
  { key: 'albums', label: 'Albums' }, { key: 'artists', label: 'Artists' },
  { key: 'songs', label: 'Songs' }, { key: 'all', label: 'All' },
];

type Top5Data = { albums: (TopAlbum | null)[]; artists: (TopArtist | null)[]; songs: (TopSong | null)[] };

const TOP5_COVER = 60;
const ALL_TILE = 56;
const ALL_SONG = 30;
// With five albums the All card matches the Listend page: number 1 big, 2 to 5
// beside it. The rest is drawn a little tighter to fit the fixed card height.
const BIG_GAP = 5;
const BIG_TILE = (CARD_W - 52 - BIG_GAP * 3) / 4;
const BIG_LEAD = BIG_TILE * 2 + BIG_GAP;
const BIG_SONG = 24;

const filled = <T,>(xs: (T | null)[]) => xs.filter((x): x is T => !!x).slice(0, 5);

/** Which modes have something in them ('all' needs at least two kinds). */
export function top5ModesFor(d: Top5Data): Top5Mode[] {
  const has = { albums: filled(d.albums).length > 0, artists: filled(d.artists).length > 0, songs: filled(d.songs).length > 0 };
  const modes = TOP5_MODES.map(m => m.key).filter(k => k === 'all'
    ? [has.albums, has.artists, has.songs].filter(Boolean).length >= 2
    : has[k as 'albums' | 'artists' | 'songs']);
  return modes;
}

function RankRow({ n, url, round, title, sub, colors }: {
  n: number; url?: string; round?: boolean; title: string; sub?: string; colors: CardColors;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View>
        <Cover url={url} size={TOP5_COVER} colors={colors} radius={round ? TOP5_COVER / 2 : 8} />
        <Rank n={n} colors={colors} round={round} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '700', letterSpacing: -0.2 }} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 2 }} numberOfLines={1}>{sub}</Text>}
      </View>
    </View>
  );
}

export function SectionLabel({ children, colors }: { children: string; colors: CardColors }) {
  return <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: -0.4, marginBottom: 8 }}>{children}</Text>;
}

export function Top5Card({ mode, data, colors, handle }: {
  mode: Top5Mode; data: Top5Data; colors: CardColors; handle: string;
}) {
  const albums = filled(data.albums);
  const artists = filled(data.artists);
  const songs = filled(data.songs);
  const list = mode === 'albums' ? albums.map(a => ({ id: a.id, url: a.artworkUrl, title: cardTitle(a.title), sub: a.artist }))
    : mode === 'artists' ? artists.map(a => ({ id: a.id, url: a.artworkUrl, title: a.name, sub: undefined }))
    : mode === 'songs' ? songs.map(a => ({ id: a.id, url: a.artworkUrl, title: cleanSongTitle(a.title), sub: a.artist }))
    : [];
  const round = mode === 'artists';
  const big = albums.length === 5;

  return (
    <Frame colors={colors} handle={handle} title={mode === 'all' ? 'My Top 5s' : `My Top 5 ${mode.charAt(0).toUpperCase()}${mode.slice(1)}`}>
      {list.length > 0 && (
        <View style={{ gap: 10 }}>
          <NumberOne url={list[0].url} title={list[0].title} sub={list[0].sub} round={round} colors={colors} />
          {list.slice(1).map((x, i) => <RankRow key={x.id} n={i + 2} url={x.url} round={round} title={x.title} sub={x.sub} colors={colors} />)}
        </View>
      )}

      {mode === 'all' && (
        <View style={{ gap: big ? 13 : 18 }}>
          {albums.length > 0 && (
            <View>
              <SectionLabel colors={colors}>Albums</SectionLabel>
              {big ? (
                <View style={{ flexDirection: 'row', gap: BIG_GAP }}>
                  <Cover url={albums[0].artworkUrl} size={BIG_LEAD} colors={colors} radius={10} />
                  <View style={{ gap: BIG_GAP }}>
                    {[albums.slice(1, 3), albums.slice(3)].map((pair, i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: BIG_GAP }}>
                        {pair.map(a => <Cover key={a.id} url={a.artworkUrl} size={BIG_TILE} colors={colors} radius={8} />)}
                      </View>
                    ))}
                  </View>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: 7 }}>
                  {albums.map(a => <Cover key={a.id} url={a.artworkUrl} size={ALL_TILE} colors={colors} radius={8} />)}
                </View>
              )}
            </View>
          )}
          {artists.length > 0 && (
            <View>
              <SectionLabel colors={colors}>Artists</SectionLabel>
              <View style={{ flexDirection: 'row', gap: 7 }}>
                {artists.map(a => (
                  <View key={a.id} style={{ width: ALL_TILE, alignItems: 'center' }}>
                    <Cover url={a.artworkUrl} size={ALL_TILE} colors={colors} radius={ALL_TILE / 2} />
                    {!big && <Text style={{ color: colors.subtext, fontSize: 9.5, marginTop: 4, textAlign: 'center' }} numberOfLines={1}>{a.name}</Text>}
                  </View>
                ))}
              </View>
            </View>
          )}
          {songs.length > 0 && (
            <View>
              <SectionLabel colors={colors}>Songs</SectionLabel>
              <View style={{ gap: big ? 5 : 7 }}>
                {songs.map(a => (
                  <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <Cover url={a.artworkUrl} size={big ? BIG_SONG : ALL_SONG} colors={colors} radius={big ? 5 : 6} />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flex: 1 }} numberOfLines={1}>
                      {cleanSongTitle(a.title)}<Text style={{ color: colors.subtext, fontWeight: '500' }}>{`  ${a.artist}`}</Text>
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>
      )}
    </Frame>
  );
}

export function top5CardImages(mode: Top5Mode, d: Top5Data): string[] {
  const covers = (xs: ({ artworkUrl?: string } | null)[], pt: number, first = pt) =>
    filled(xs).map((x, i) => coverAt(x.artworkUrl, i === 0 ? first : pt));
  const big = filled(d.albums).length === 5;
  const urls = mode === 'all'
    ? [
        ...(big ? covers(d.albums, BIG_TILE, BIG_LEAD) : covers(d.albums, ALL_TILE)),
        ...covers(d.artists, ALL_TILE),
        ...covers(d.songs, big ? BIG_SONG : ALL_SONG),
      ]
    : covers(d[mode], TOP5_COVER, HERO_COVER);
  return urls.filter((u): u is string => !!u);
}

// ─── Flip a Record streak ─────────────────────────────────────────────────────

const DISC = 216;

export function StreakCard({ streak, tierLabel, caption, tierColor, icon, listened, poolSize, colors, handle }: {
  streak: number;
  tierLabel: string;
  caption: string;
  tierColor: string;
  icon: string;
  /** Albums from the Flip pool the user has logged. */
  listened: number;
  poolSize: number;
  colors: CardColors;
  handle: string;
}) {
  // The bright golds vanish on a light card.
  const onDark = textOn(colors.background) === '#FFFFFF';
  const ink = readableTierColor(tierColor, !onDark);
  return (
    <Frame colors={colors} handle={handle} title="Flip a Record">
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: DISC, height: DISC, borderRadius: DISC / 2, backgroundColor: onDark ? '#38281D' : '#1A0F0A', alignItems: 'center', justifyContent: 'center' }}>
          {[0.9, 0.78, 0.66].map(r => (
            <View key={r} style={{ position: 'absolute', width: DISC * r, height: DISC * r, borderRadius: DISC, borderWidth: 1, borderColor: onDark ? '#54402F' : '#3A2820' }} />
          ))}
          <View style={{ width: DISC * 0.5, height: DISC * 0.5, borderRadius: DISC, backgroundColor: tierColor, alignItems: 'center', justifyContent: 'center' }}>
            <FontAwesome name={icon as any} size={20} color={textOn(tierColor)} />
            <Text style={{ color: textOn(tierColor), fontSize: 44, fontWeight: '800', letterSpacing: -1.5, lineHeight: 48 }}>{streak}</Text>
          </View>
        </View>
        <Text style={{ color: ink, fontSize: 26, fontWeight: '800', letterSpacing: -0.7, marginTop: 18 }}>{tierLabel}</Text>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600', marginTop: 3 }}>
          {streak} {streak === 1 ? 'flip' : 'flips'} in a row
        </Text>
        <Text style={{ color: colors.subtext, fontSize: 13.5, marginTop: 3, textAlign: 'center' }}>{caption}</Text>
      </View>
      {poolSize > 0 && (
        <Panel colors={colors} style={{ marginTop: 14 }}>
          <ListendProgress done={listened} total={poolSize} text={colors.text} subtext={colors.subtext} fill={colors.tint} track={colors.background} />
        </Panel>
      )}
    </Frame>
  );
}
