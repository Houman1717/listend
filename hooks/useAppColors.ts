import { useMemo } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { type ColorsShape } from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { accentHero, hex, mix, rgb, textOn } from '@/lib/coverColor';
import { getProTheme, themeToColors, type ProThemeKey } from '@/lib/proThemes';

// The colours of every page that isn't a profile or painted in a cover's colour:
// Listend's own, or the ones a Pro member picked for the app.

export type AppColors = ColorsShape & {
  hero?: string;
  /** Ink or white, on a solid `tint`. */
  onTint: string;
  /** Same, for the small badges that are white on Listend's gold. */
  onBadge: string;
  /** A big block of colour, and the text on it. */
  solid: string;
  onSolid: string;
  /** Where a cover or photo is still missing. */
  placeholder: string;
  /** A sheet sliding up over a page. */
  sheet: string;
  /** Large icons on empty pages. */
  faint: string;
  /** False on Listend's own colours. */
  themed: boolean;
};

function plain(dark: boolean): AppColors {
  const c = dark ? Colors.dark : Colors.light;
  return {
    ...c,
    onTint: '#1A0F0A', onBadge: '#FFFFFF', solid: c.tint, onSolid: '#1A0F0A',
    placeholder: dark ? '#2A1E14' : '#E6DDCF',
    sheet: dark ? '#1A110B' : '#F2EBE0',
    faint: dark ? '#3A2818' : '#DDDDDD',
    themed: false,
  };
}

const PLAIN = { dark: plain(true), light: plain(false) };
// One object per theme, so memoised styles and lists aren't rebuilt.
const themed = new Map<string, AppColors>();

function fromTheme(key: ProThemeKey): AppColors {
  const known = themed.get(key);
  if (known) return known;
  const c = themeToColors(getProTheme(key));
  const block = accentHero(c);
  const made: AppColors = {
    ...c,
    onTint: textOn(c.tint), onBadge: textOn(c.tint), solid: block.bg, onSolid: block.text,
    placeholder: c.elevated,
    sheet: sheetOver(c),
    faint: c.border,
    themed: true,
  };
  themed.set(key, made);
  return made;
}

export function useAppColors(): AppColors {
  const dark = useColorScheme() === 'dark';
  const { appThemeKey } = usePro();
  return appThemeKey ? fromTheme(appThemeKey) : PLAIN[dark ? 'dark' : 'light'];
}

/**
 * Your own pages away from your profile: settings, messages, notifications.
 * They follow the app's colour, or your profile's if you never picked one.
 */
export function useMemberColors(): AppColors {
  const app = useAppColors();
  const { isPro, proTheme, appTheme } = usePro();
  return !appTheme && isPro && proTheme !== 'default' ? fromTheme(getProTheme(proTheme).key) : app;
}

/** Your own profile's colours: what everyone who opens it sees. */
export function useProfileColors(): AppColors {
  const dark = useColorScheme() === 'dark';
  const { isPro, proTheme } = usePro();
  return isPro && proTheme !== 'default' ? fromTheme(getProTheme(proTheme).key) : PLAIN[dark ? 'dark' : 'light'];
}

/** A page of someone else's profile: their Pro theme, passed along by the profile, or the plain colours. */
export function useTheirColors(themeKey?: string): AppColors {
  const dark = useColorScheme() === 'dark';
  return themeKey && themeKey !== 'default' ? fromTheme(getProTheme(themeKey).key) : PLAIN[dark ? 'dark' : 'light'];
}

const GOLD = '#D4A017';
const INK = new Set(['#1A0F0A', '#0F0A07']);
const EMPTY = new Set(['#2A1E14', '#2E2018', '#3A2820']);
const made = new WeakMap<object, Map<AppColors, object>>();

/**
 * A StyleSheet written in Listend's gold, in the app's colours: gold becomes the
 * accent, the ink on it whatever reads there, and empty covers follow too.
 */
export function useAppStyles<T extends object>(styles: T, colors?: AppColors): T {
  const app = useAppColors();
  const c = colors ?? app;
  return useMemo(() => {
    if (!c.themed) return styles;
    let byColors = made.get(styles);
    if (!byColors) made.set(styles, byColors = new Map());
    const known = byColors.get(c);
    if (known) return known as T;
    const swap = (v: unknown) => {
      if (typeof v !== 'string') return v;
      const up = v.toUpperCase();
      return up === GOLD ? c.tint : INK.has(up) ? c.onTint : EMPTY.has(up) ? c.placeholder : v;
    };
    const out = Object.fromEntries(Object.entries(styles).map(([name, style]) =>
      [name, Object.fromEntries(Object.entries(style as object).map(([k, v]) => [k, swap(v)]))])) as T;
    byColors.set(c, out);
    return out;
  }, [styles, c]);
}

/** Flip a Record's vinyl, where the block isn't gold: whatever shows up on it. */
export function vinylOn(c: AppColors) {
  if (!c.themed) return { disc: null, groove: null };
  return { disc: { backgroundColor: c.onSolid }, groove: { borderColor: hex(mix(rgb(c.onSolid), rgb(c.solid), 0.25)) } };
}

/** A sheet over a page in `colors`, just off the page so its edge shows. */
export function sheetOver(c: { background: string; surface: string; isDark: boolean }): string {
  return c.isDark ? hex(mix(rgb(c.background), rgb(c.surface), 0.5)) : c.background;
}
