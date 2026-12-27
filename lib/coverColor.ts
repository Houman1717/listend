// Picks one flat colour out of a cover, plus text colours that stay readable on
// it. Pure JS on purpose: the usual colour libraries are native modules, which
// can't ship in an app update. Apple's image CDN will hand back any cover as a
// 24×24 PNG (~2 KB), and this file unpacks that and counts the pixels.

export type CoverColors = {
  /** The flat background. */
  bg: string;
  /** Main text and icons on it. */
  text: string;
  /** Quieter text — still readable at small sizes. */
  subtext: string;
  /** A step off `bg`, for pills and buttons sitting on it. */
  chip: string;
  /** Unlit rating bars on it. */
  off: string;
  /** True when the text is light, i.e. the status bar should be too. */
  isDark: boolean;
};

export type RGB = [number, number, number];
const INK: RGB = [26, 15, 10];
const CREAM: RGB = [251, 243, 228];
const MIN_CONTRAST = 4.5;

const SIZED_FILE = /\/\d+x\d+[^/]*\.(?:jpe?g|png|webp)$/i;

// Covers of albums Listend carries itself: our server shrinks those (tinyCover.js).
const OWN_COVER = /^https:\/\/(?:coverartarchive\.org\/release|i\.scdn\.co\/image\/|listend-production\.up\.railway\.app\/static\/albums\/)/;

/** A cover at 24×24, or null for images nobody shrinks for us. */
export function tinyCoverUrl(url?: string | null): string | null {
  if (!url) return null;
  if (OWN_COVER.test(url)) return `${process.env.EXPO_PUBLIC_API_URL}/tiny-cover?url=${encodeURIComponent(url)}`;
  if (!/^https:\/\/[^/]*mzstatic\.com\//.test(url) || !SIZED_FILE.test(url)) return null;
  return url.replace(SIZED_FILE, '/24x24bb.png');
}

// ─── PNG ──────────────────────────────────────────────────────────────────────

// Smallest useful inflate (RFC 1951), after Mark Adler's puff.c.
const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_BITS = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_BITS = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

type Huffman = { count: number[]; symbol: number[] };

function huffman(lengths: number[]): Huffman {
  const count = new Array(16).fill(0);
  for (const l of lengths) count[l]++;
  const offs = new Array(16).fill(0);
  for (let i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
  const symbol: number[] = [];
  lengths.forEach((l, i) => { if (l) symbol[offs[l]++] = i; });
  count[0] = 0;
  return { count, symbol };
}

function inflate(src: Uint8Array, start: number): number[] {
  const out: number[] = [];
  let pos = start, bitBuf = 0, bitCnt = 0;

  const bits = (need: number) => {
    let val = bitBuf;
    while (bitCnt < need) {
      if (pos >= src.length) throw new Error('png: out of data');
      val |= src[pos++] << bitCnt;
      bitCnt += 8;
    }
    bitBuf = val >> need;
    bitCnt -= need;
    return val & ((1 << need) - 1);
  };
  const decode = (h: Huffman) => {
    let code = 0, first = 0, index = 0;
    for (let len = 1; len <= 15; len++) {
      code |= bits(1);
      const n = h.count[len];
      if (code - n < first) return h.symbol[index + (code - first)];
      index += n;
      first = (first + n) << 1;
      code <<= 1;
    }
    throw new Error('png: bad code');
  };

  let last = 0;
  while (!last) {
    last = bits(1);
    const type = bits(2);
    if (type === 0) {
      bitBuf = 0; bitCnt = 0;
      const len = src[pos] | (src[pos + 1] << 8);
      pos += 4;
      for (let i = 0; i < len; i++) out.push(src[pos++]);
      continue;
    }
    if (type === 3) throw new Error('png: bad block');
    let lit: Huffman, dist: Huffman;
    if (type === 1) {
      lit = huffman(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      dist = huffman(new Array(30).fill(5));
    } else {
      const nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
      const cl = new Array(19).fill(0);
      for (let i = 0; i < ncode; i++) cl[CODE_ORDER[i]] = bits(3);
      const ch = huffman(cl);
      const lengths: number[] = [];
      while (lengths.length < nlen + ndist) {
        const sym = decode(ch);
        if (sym < 16) { lengths.push(sym); continue; }
        const val = sym === 16 ? lengths[lengths.length - 1] : 0;
        let rep = sym === 16 ? 3 + bits(2) : sym === 17 ? 3 + bits(3) : 11 + bits(7);
        while (rep--) lengths.push(val);
      }
      lit = huffman(lengths.slice(0, nlen));
      dist = huffman(lengths.slice(nlen));
    }
    for (;;) {
      const sym = decode(lit);
      if (sym < 256) { out.push(sym); continue; }
      if (sym === 256) break;
      const len = LEN_BASE[sym - 257] + bits(LEN_BITS[sym - 257]);
      const ds = decode(dist);
      const back = DIST_BASE[ds] + bits(DIST_BITS[ds]);
      for (let i = 0; i < len; i++) out.push(out[out.length - back]);
    }
  }
  return out;
}

/** Pixels of an 8-bit, non-interlaced PNG — the only kind the CDN sends. */
export function decodePng(png: Uint8Array): RGB[] {
  const u32 = (o: number) => ((png[o] << 24) | (png[o + 1] << 16) | (png[o + 2] << 8) | png[o + 3]) >>> 0;
  if (u32(0) !== 0x89504e47) throw new Error('png: not a png');
  let width = 0, height = 0, channels = 0, indexed = false;
  let palette: Uint8Array | null = null;
  const idat: number[] = [];
  for (let o = 8; o + 8 <= png.length;) {
    const len = u32(o);
    const type = String.fromCharCode(png[o + 4], png[o + 5], png[o + 6], png[o + 7]);
    const d = o + 8;
    if (type === 'IHDR') {
      width = u32(d); height = u32(d + 4);
      const colorType = png[d + 9];
      channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colorType] ?? 0;
      indexed = colorType === 3;
      if (png[d + 8] !== 8 || !channels || png[d + 12] !== 0) throw new Error('png: unsupported');
    } else if (type === 'PLTE') palette = png.subarray(d, d + len);
    else if (type === 'IDAT') for (let i = 0; i < len; i++) idat.push(png[d + i]);
    else if (type === 'IEND') break;
    o = d + len + 4;
  }
  const raw = inflate(Uint8Array.from(idat), 2); // 2 = past the zlib header
  const stride = width * channels;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const i = y * stride + x;
      const a = x >= channels ? px[i - channels] : 0;
      const b = y ? px[i - stride] : 0;
      const c = y && x >= channels ? px[i - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[i] = raw[y * (stride + 1) + 1 + x] + add;
    }
  }
  const pixels: RGB[] = [];
  for (let i = 0; i < px.length; i += channels) {
    if (indexed && palette) pixels.push([palette[px[i] * 3], palette[px[i] * 3 + 1], palette[px[i] * 3 + 2]]);
    else if (channels < 3) pixels.push([px[i], px[i], px[i]]);
    else pixels.push([px[i], px[i + 1], px[i + 2]]);
  }
  return pixels;
}

// ─── Colour ───────────────────────────────────────────────────────────────────

export const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map(i => a[i] + (b[i] - a[i]) * t) as RGB;
export const hex = (c: RGB) => '#' + c.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

function luminance(c: RGB) {
  const [r, g, b] = c.map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: RGB, b: RGB) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const chroma = (c: RGB) => (Math.max(...c) - Math.min(...c)) / 255;

export function pickCoverColors(pixels: RGB[]): CoverColors {
  // Group similar pixels, then prefer big groups with some colour in them: a
  // black border shouldn't beat the red the cover is known for, but one bright
  // sticker shouldn't beat everything else either.
  const groups = new Map<number, { n: number; sum: RGB }>();
  for (const p of pixels) {
    const key = ((p[0] >> 5) << 10) | ((p[1] >> 5) << 5) | (p[2] >> 5);
    const g = groups.get(key) ?? { n: 0, sum: [0, 0, 0] as RGB };
    g.n++;
    for (let i = 0; i < 3; i++) g.sum[i] += p[i];
    groups.set(key, g);
  }
  const list = [...groups.values()].map(g => ({ n: g.n, c: g.sum.map(v => v / g.n) as RGB }));
  let best = list[0], bestScore = -1;
  let accent: { c: RGB; weight: number } | null = null, accentScore = 0;
  for (const a of list) {
    // Neighbouring groups count towards each other, so a soft gradient split
    // over several groups isn't beaten by a small solid patch.
    let weight = 0;
    for (const b of list) {
      const d = Math.hypot(a.c[0] - b.c[0], a.c[1] - b.c[1], a.c[2] - b.c[2]);
      if (d < 60) weight += b.n * (1 - d / 60);
    }
    const score = (weight / pixels.length) * (0.12 + Math.min(chroma(a.c), 0.5));
    if (score > bestScore) { bestScore = score; best = a; }
    const strength = weight * chroma(a.c);
    if (chroma(a.c) > 0.3 && strength > accentScore) { accentScore = strength; accent = { c: a.c, weight: weight / pixels.length }; }
  }

  let bg = best.c;
  // Mostly black with a real splash of colour (a logo, neon type): a deep shade
  // of that colour says more about the cover than another near-black page.
  if (luminance(bg) < 0.03 && chroma(bg) < 0.12 && accent && accent.weight > 0.035) bg = mix(accent.c, [0, 0, 0], 0.55);
  // Take the edge off neon so a full-width block of it isn't harsh.
  const grey = (bg[0] + bg[1] + bg[2]) / 3;
  if (chroma(bg) > 0.55) bg = mix(bg, [grey, grey, grey], 0.22);
  // Near-black covers would vanish into the dark theme's background.
  if (luminance(bg) < 0.018) bg = mix(bg, [120, 100, 84], 0.26);
  // And pure white is a glare next to it.
  if (luminance(bg) > 0.8) bg = mix(bg, [214, 200, 176], 0.7);

  // Mid-tones suit neither text colour: push them whichever way is closer.
  const useCream = contrast(bg, CREAM) >= contrast(bg, INK) * 0.62;
  const text = useCream ? CREAM : INK;
  for (let i = 0; i < 40 && contrast(bg, text) < MIN_CONTRAST + 1.3; i++) {
    bg = mix(bg, useCream ? [0, 0, 0] : [255, 255, 255], 0.05);
  }
  let subtext = mix(text, bg, 0.28);
  for (let i = 0; i < 10 && contrast(subtext, bg) < MIN_CONTRAST; i++) subtext = mix(subtext, text, 0.25);

  return {
    bg: hex(bg),
    text: hex(text),
    subtext: hex(subtext),
    // Dark enough / light enough that `text` keeps its contrast on top of it.
    chip: hex(useCream ? mix(bg, [0, 0, 0], 0.22) : mix(bg, [255, 255, 255], 0.35)),
    off: hex(mix(bg, text, 0.24)),
    isDark: useCream,
  };
}

/**
 * A whole page painted in a cover's colour: the background plus `card`, the
 * shade its cards sit on it in. Pale covers are deepened in dark mode, where a
 * full bright page would glare.
 */
export function coverPage(cover: CoverColors, darkMode: boolean): CoverColors & { card: string } {
  let page = cover;
  if (darkMode && !cover.isDark) {
    const pale = rgb(cover.bg);
    const grey = (pale[0] + pale[1] + pale[2]) / 3;
    // Darker, but with its tint kept, or cream comes out as plain grey.
    let bg = pale.map(v => Math.max(0, Math.min(255, grey * 0.4 + (v - grey) * 1.1))) as RGB;
    for (let i = 0; i < 40 && contrast(bg, CREAM) < MIN_CONTRAST + 1.3; i++) bg = mix(bg, [0, 0, 0], 0.05);
    let subtext = mix(CREAM, bg, 0.28);
    for (let i = 0; i < 10 && contrast(subtext, bg) < MIN_CONTRAST; i++) subtext = mix(subtext, CREAM, 0.25);
    page = { bg: hex(bg), text: hex(CREAM), subtext: hex(subtext), chip: hex(mix(bg, [0, 0, 0], 0.22)), off: hex(mix(bg, CREAM, 0.24)), isDark: true };
  }
  return { ...page, card: hex(page.isDark ? mix(rgb(page.bg), [0, 0, 0], 0.18) : mix(rgb(page.bg), [255, 255, 255], 0.4)) };
}

export const rgb = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;

/**
 * The solid accent block at the top of a profile — gold, or the owner's Pro
 * theme colour — with whichever of the theme's own ends reads best on it.
 * `hero` is for themes whose block isn't the colour of their small icons.
 */
export function accentHero(colors: { tint: string; background: string; text: string; hero?: string }) {
  let bg = rgb(colors.hero ?? colors.tint);
  const ends = [rgb(colors.background), rgb(colors.text)];
  const text = contrast(bg, ends[0]) >= contrast(bg, ends[1]) ? ends[0] : ends[1];
  const light = luminance(text) > 0.4;
  for (let i = 0; i < 20 && contrast(bg, text) < 5; i++) bg = mix(bg, light ? [0, 0, 0] : [255, 255, 255], 0.04);
  let subtext = mix(text, bg, 0.18);
  for (let i = 0; i < 10 && contrast(subtext, bg) < MIN_CONTRAST; i++) subtext = mix(subtext, text, 0.3);
  return { bg: hex(bg), text: hex(text), subtext: hex(subtext), isDark: light };
}

/** A cover's colour as a bar standing on `page`, nudged until its edges show, and the number on it. */
export function coverBar(cover: CoverColors, page: string): { bg: string; text: string } {
  const behind = rgb(page);
  let bg = rgb(cover.bg);
  const away: RGB = luminance(behind) > 0.4 ? [0, 0, 0] : [255, 255, 255];
  for (let i = 0; i < 12 && contrast(bg, behind) < 1.5; i++) bg = mix(bg, away, 0.05);
  return { bg: hex(bg), text: textOn(hex(bg)) };
}

/** Red for a delete button on `bg`, or `text` where red wouldn't show up. */
export function dangerOn(bg: string, isDark: boolean, text: string): string {
  const red = isDark ? '#E07A6E' : '#8B1A1A';
  return contrast(rgb(bg), rgb(red)) < 3 ? text : red;
}

/** Readable text for a solid `bg` (a gold or Pro-tinted chip): ink or white. */
export function textOn(bg: string): string {
  const c = rgb(bg);
  return contrast(c, INK) >= contrast(c, [255, 255, 255]) ? '#1A0F0A' : '#FFFFFF';
}

/** `a` moved towards `b` by `t` (0–1), for lighter steps of a theme's colour. */
export const blend = (a: string, b: string, t: number): string => hex(mix(rgb(a), rgb(b), t));
