/** Days since 1970 on the phone's own calendar, so a clock change can't break a run. */
export const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;

const fromDay = (n: number) => {
  const d = new Date(n * 86_400_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

/** The longest run of days in a row with something logged; the latest one if two tie. */
export function bestStreak(dates: string[]): { days: number; start: Date; end: Date } | null {
  const days = [...new Set(dates.map(d => dayNumber(new Date(d))))].filter(Number.isFinite).sort((a, b) => a - b);
  if (days.length === 0) return null;
  let best = { from: days[0], to: days[0] };
  let from = days[0];
  days.forEach((day, i) => {
    if (i > 0 && day !== days[i - 1] + 1) from = day;
    if (day - from >= best.to - best.from) best = { from, to: day };
  });
  return { days: best.to - best.from + 1, start: fromDay(best.from), end: fromDay(best.to) };
}
