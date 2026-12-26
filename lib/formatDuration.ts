/** A song's length, the same on every page: "3:41". Empty when it isn't known. */
export function formatDuration(ms?: number | null): string {
  if (!ms) return '';
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${(s % 60).toString().padStart(2, '0')}`;
}
