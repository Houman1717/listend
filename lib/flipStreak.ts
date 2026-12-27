// Flip a Record streaks — shared by the Flip a Record screen and My Stats so
// the two can never disagree. A streak is consecutive *logged* flips; pending
// flips (still waiting on a verdict) are skipped over, a "didn't listen" ends it.

type StreakRecord = { status: 'pending' | 'logged' | 'didnt_listen' };

export type StreakTier = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;

/** The streak each level starts at. */
export const TIER_START = [0, 1, 4, 7, 14, 30, 50, 100, 200, 350, 500, 750, 1000] as const;
const TOP_TIER = (TIER_START.length - 1) as StreakTier;

export function getStreakTier(n: number): StreakTier {
  let tier = 0;
  while (tier < TOP_TIER && n >= TIER_START[tier + 1]) tier++;
  return tier as StreakTier;
}

type StreakMeta = {
  label: string;
  caption: string;
  /** The level's record: vinyl, paper label, what's printed on it, and its grooves. */
  color: string; paper: string; ink: string; groove: string;
  /** The vinyl's colour when it sits on something too close to its own. */
  shade: string;
  /** More colours, clockwise from the top right: one makes halves, three make quarters. */
  split?: string[];
};
const LIGHT_GROOVE = 'rgba(255,255,255,0.22)', DARK_GROOVE = 'rgba(0,0,0,0.2)';
const BLACK = '#1B1512', CREAM = '#F6E3C5';

export const STREAK_META: Record<StreakTier, StreakMeta> = {
  0:  { label: '',                    caption: '',                            color: '#6B4C35', shade: '#A08570', paper: CREAM,     ink: '#3A2416', groove: LIGHT_GROOVE },
  1:  { label: 'Ember Run',           caption: 'Just getting started',        color: BLACK,     shade: '#524C49', paper: '#E07A2F', ink: BLACK,     groove: LIGHT_GROOVE },
  2:  { label: 'Vinyl Run',           caption: 'The needle is dropping',      color: '#C2452D', shade: '#DC9385', paper: CREAM,     ink: '#5A1C10', groove: LIGHT_GROOVE },
  3:  { label: 'Discovery Streak',    caption: 'Deep in the crates',          color: '#2B6CA3', shade: '#84AACA', paper: CREAM,     ink: '#143A5A', groove: LIGHT_GROOVE },
  4:  { label: 'Collector Run',       caption: 'Serious about the dig',       color: '#2F7D55', shade: '#86B49C', paper: CREAM,     ink: '#143D29', groove: LIGHT_GROOVE },
  5:  { label: 'Digging Streak',      caption: 'Rare finds, daily ritual',    color: '#D4A017', shade: '#F9D65C', paper: BLACK,     ink: CREAM,     groove: DARK_GROOVE },
  6:  { label: 'Crate Master',        caption: 'You know every crate',        color: '#6B4A9E', shade: '#A994C8', paper: CREAM,     ink: '#33205A', groove: LIGHT_GROOVE },
  7:  { label: 'Legendary Collector', caption: 'You are the record store',    color: '#D9D6D0', shade: '#A9A7A2', paper: BLACK,     ink: '#F2EBE0', groove: DARK_GROOVE },
  8:  { label: 'Hall of Fame',        caption: 'Not many get this far',       color: '#E07A2F', shade: '#F0A468', paper: CREAM,     ink: '#5A1C10', groove: LIGHT_GROOVE, split: [BLACK] },
  9:  { label: 'Deep Cut',            caption: 'Way past the hits',           color: '#2A9D94', shade: '#7CC6C0', paper: BLACK,     ink: CREAM,     groove: DARK_GROOVE, split: ['#F2E3C8'] },
  10: { label: 'The Archive',         caption: 'Five hundred and counting',   color: '#D9507F', shade: '#F2A3BE', paper: CREAM,     ink: BLACK,     groove: LIGHT_GROOVE, split: [BLACK, '#D9507F', BLACK] },
  11: { label: 'Living Jukebox',      caption: 'An album for every moment',   color: '#C2452D', shade: '#DC9385', paper: CREAM,     ink: BLACK,     groove: LIGHT_GROOVE, split: ['#D4A017', '#2F7D55', '#2B6CA3'] },
  12: { label: 'The 1,000 Club',      caption: 'A thousand albums in a row',  color: BLACK,     shade: '#524C49', paper: CREAM,     ink: BLACK,     groove: LIGHT_GROOVE },
};

/** The run you're on now. `history` is newest first. */
export function currentFlipStreak(history: StreakRecord[]): number {
  let count = 0;
  for (const r of history) {
    if (r.status === 'pending') continue;
    if (r.status === 'logged') count++;
    else break;
  }
  return count;
}

/** Covers of the last three albums in the run you're on now, newest first. */
export function streakCovers(history: (StreakRecord & { artworkUrl?: string | null })[]): string[] {
  const out: string[] = [];
  for (const r of history) {
    if (r.status === 'pending') continue;
    if (r.status !== 'logged' || out.length === 3) break;
    if (!r.artworkUrl) continue;
    const url = r.artworkUrl.replace(/\/\d+x\d+bb\.(jpg|png|webp)$/i, '/300x300bb.$1');
    if (!out.includes(url)) out.push(url);
  }
  return out;
}

/** The longest run ever, anywhere in the history. */
export function bestFlipStreak(history: StreakRecord[]): number {
  let best = 0, current = 0;
  for (const r of history) {
    if (r.status === 'pending') continue;
    if (r.status === 'logged') { current++; if (current > best) best = current; }
    else current = 0;
  }
  return best;
}

/** The next tier up and how far through the current one you are (0–1). Null at the top tier. */
export function nextTierProgress(streak: number): { next: StreakTier; remaining: number; progress: number } | null {
  const tier = getStreakTier(streak);
  if (tier === TOP_TIER) return null;
  const next = (tier + 1) as StreakTier;
  const from = TIER_START[tier], to = TIER_START[next];
  return { next, remaining: to - streak, progress: (streak - from) / (to - from) };
}

// Relative luminance (0 dark – 1 light) of a #rrggbb colour; anything else
// counts as dark, the app's default.
function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** Near-black or white, whichever reads better on `bg` (a #rrggbb colour). */
export function textOn(bg: string): string {
  const L = luminance(bg);
  return (L + 0.05) / 0.05 >= 1.05 / (L + 0.05) ? '#0F0A07' : '#FFFFFF';
}
