const DAY: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };

/** "Dec 26, 2026" — what the activity feeds group their days by. */
export function dayLabel(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', DAY);
}

/** Turns a dayLabel into "Today", "Yesterday", "Wednesday", then the date. */
export function dayHeadings(): (label: string) => string {
  const now = new Date();
  const recent = new Map<string, string>();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    recent.set(d.toLocaleDateString('en-US', DAY), i === 0 ? 'Today' : i === 1 ? 'Yesterday' : d.toLocaleDateString('en-US', { weekday: 'long' }));
  }
  const thisYear = `, ${now.getFullYear()}`;
  return label => !label ? 'Earlier' : recent.get(label) ?? (label.endsWith(thisYear) ? label.slice(0, -thisYear.length) : label);
}

/** Wider groups, for lists with only a few things a month: "Today", "This week", "November". */
export function periodHeading(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (d >= start) return 'Today';
  if (d >= new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6)) return 'This week';
  return d.toLocaleDateString('en-US', d.getFullYear() === now.getFullYear() ? { month: 'long' } : { month: 'long', year: 'numeric' });
}
