// A re-issue carries its own year, but people first heard the album years
// before it: "(2025 Remaster)", "15th Anniversary", "Deluxe".
const REISSUE = /remaster|re-?issue|deluxe|edition|anniversary|expanded|extended|bonus|complete|platinum/i;

/**
 * The earliest day an album can be logged on: 1 January of the year it came
 * out, which is all we know for most albums. Undefined (no limit) for
 * re-issues, unknown years and albums that aren't out yet.
 */
export function earliestListen(title: string, year?: number | null): Date | undefined {
  if (!year || year < 1900 || year > new Date().getFullYear() || REISSUE.test(title)) return undefined;
  return new Date(year, 0, 1);
}

/** Compares two releases, oldest first: by year, then by day where it's known. */
export function byRelease(
  a: { year: number; releaseDate?: string },
  b: { year: number; releaseDate?: string },
): number {
  return a.year - b.year || (a.releaseDate ?? '').localeCompare(b.releaseDate ?? '');
}

/**
 * How an album's release shows: "26 September 1969" in the phone's own style,
 * or only the year when that's all we can stand behind — no day known, 1
 * January (what labels put when they don't know it), or a date from another
 * year than the album's (a re-issue's).
 */
export function releaseLabel(year: number, releaseDate?: string | null): string {
  const plain = year > 0 ? String(year) : '';
  const m = releaseDate?.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m || (m[2] === '01' && m[3] === '01') || (year > 0 && Number(m[1]) !== year)) return plain;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
    .toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}
