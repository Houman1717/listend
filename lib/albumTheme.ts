import { contrast, hex, mix, rgb, type RGB } from './coverColor';
import type { ProTheme } from './proThemes';

// A Pro theme made from one album's cover. It's saved in profiles.pro_theme
// like any other key, with the colour inside it: "album:dark:8b2e87:1451901307".
// Everything else is worked out from that colour, so whoever opens the profile
// needs nothing more than the key.

export type AlbumThemeMode = 'dark' | 'light';
export type AlbumThemeKey = `album:${string}`;

// Other people's profiles hold these, so anything malformed is ignored.
const KEY = /^album:(dark|light):([0-9a-f]{6}):([\w.-]{1,64})$/;

export function albumThemeKey(mode: AlbumThemeMode, coverBg: string, albumId: string): AlbumThemeKey {
  return `album:${mode}:${coverBg.replace('#', '').toLowerCase()}:${albumId}`;
}

export function parseAlbumTheme(key?: string | null) {
  const m = key ? KEY.exec(key) : null;
  return m ? { mode: m[1] as AlbumThemeMode, color: `#${m[2]}`, albumId: m[3] } : null;
}

function toHsl(color: string): [number, number, number] {
  const [r, g, b] = rgb(color).map(v => v / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d / (1 - Math.abs(2 * l - 1)), l];
}

function hsl(h: number, s: number, l: number): RGB {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => { const k = (n + h / 30) % 12; return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}

/** Moves `c` towards `end` until it reads on every one of `on`. */
function readable(c: RGB, on: RGB[], min: number, end: RGB): RGB {
  let out = c;
  for (let i = 0; i < 40 && on.some(b => contrast(out, b) < min); i++) out = mix(out, end, 0.06);
  return out;
}

function build(key: AlbumThemeKey, mode: AlbumThemeMode, color: string): ProTheme {
  const isDark = mode === 'dark';
  const [h, rawS] = toHsl(color);
  // Pale colours measure as very saturated; capped, or the page turns neon.
  const s = Math.min(rawS, 0.7);
  const shade = (sat: number, l: number) => hsl(h, s * sat, l);

  const background = isDark ? shade(0.6, 0.045) : shade(0.75, 0.955);
  const surface    = isDark ? shade(0.75, 0.135) : shade(0.8, 0.9);
  const elevated   = isDark ? shade(0.7, 0.18) : shade(0.8, 0.85);
  const text       = isDark ? shade(0.6, 0.93) : shade(0.7, 0.07);
  const on = [background, surface, elevated];
  const subtext = readable(isDark ? shade(0.45, 0.66) : shade(0.5, 0.32), on, 4.5, text);
  // The cover's own colour can be nearly invisible as a small icon, so icons
  // get a stronger version and only the big block uses it as it is.
  const accent = readable(rgb(color), on, 3.2, text);

  return {
    key,
    name: 'Album theme',
    background: hex(background),
    surface: hex(surface),
    elevated: hex(elevated),
    border: hex(isDark ? shade(0.6, 0.24) : shade(0.7, 0.79)),
    accent: hex(accent),
    accentLight: hex(mix(accent, isDark ? [255, 255, 255] : rgb(color), 0.25)),
    hero: color,
    text: hex(text),
    subtext: hex(subtext),
    textMuted: hex(readable(isDark ? shade(0.4, 0.45) : shade(0.4, 0.48), [background], 3, text)),
    isDark,
  };
}

const built = new Map<string, ProTheme>();

/** The theme for an "album:…" key, or null if it isn't one. */
export function getAlbumTheme(key?: string | null): ProTheme | null {
  const parsed = parseAlbumTheme(key);
  if (!parsed || !key) return null;
  let theme = built.get(key);
  if (!theme) {
    theme = build(key as AlbumThemeKey, parsed.mode, parsed.color);
    if (built.size > 100) built.clear();
    built.set(key, theme);
  }
  return theme;
}
