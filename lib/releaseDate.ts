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
