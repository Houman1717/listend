import type { LoggedAlbum } from '@/context/AlbumsContext';

// Which album was the Nth one logged — the 1st, 10th, 25th, then every 50th to
// 1000 and every 100th after, like RateYourMusic's profile milestones. The
// 10th and 25th give a newer library something to show before its 50th.
function milestoneCounts(total: number): number[] {
  const counts = [1, 10, 25];
  for (let n = 50; n <= Math.min(total + 100, 1000); n += 50) counts.push(n);
  for (let n = 1100; n <= total + 100; n += 100) counts.push(n);
  return counts;
}

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

export type Milestone = { count: number; album: LoggedAlbum };

// Albums in the order they were first logged. dateLogged is the first-listen
// date (re-listens and review edits don't move it), so each album counts once.
export function computeMilestones(albums: LoggedAlbum[]) {
  const ordered = [...albums].sort((a, b) =>
    a.dateLogged.localeCompare(b.dateLogged) || a.id.localeCompare(b.id));
  const counts = milestoneCounts(ordered.length);
  const reached: Milestone[] = counts
    .filter(n => n <= ordered.length)
    .map(n => ({ count: n, album: ordered[n - 1] }));
  const next = counts.find(n => n > ordered.length) ?? null;
  return { reached, next, total: ordered.length };
}

