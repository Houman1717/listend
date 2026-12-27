// The Volume scale: 1–10, one word per level. Any rating can sit on a half (7.5).
// A half belongs to the number below it — its word, its column
// in a chart, its place in a filter.

/** The one list of Volume labels — every screen imports this, never a copy. */
export const RATING_LABELS: Record<number, string> = {
  1: 'Skip', 2: 'Rough', 3: 'Forgettable', 4: 'Lackluster',
  5: 'Average', 6: 'Likable', 7: 'Strong', 8: 'Standout',
  9: 'Excellent', 10: 'Timeless',
};

export const wholeRating = (rating: number) => Math.floor(rating);

export const ratingLabel = (rating: number) => RATING_LABELS[wholeRating(rating)] ?? '';

/** How many ratings land on each of 1–10. Unrated (0) counts nowhere. */
export function countRatings(ratings: number[]): number[] {
  const counts = Array.from({ length: 10 }, () => 0);
  for (const r of ratings) if (r >= 1) counts[Math.min(10, wholeRating(r)) - 1]++;
  return counts;
}

/** An average as something you could actually rate: the nearest half. */
export const nearestHalf = (avg: number) => Math.max(1, Math.min(10, Math.round(avg * 2) / 2));
