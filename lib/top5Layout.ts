import { Dimensions } from 'react-native';

// Top 5 Albums: number 1 big on the left, 2 to 5 in a block beside it of the
// same height.
const GAP = 4;
const REST = (Dimensions.get('window').width - 40 - GAP * 3) / 4;
export const TOP5_LEAD = REST * 2 + GAP;

export const top5Size = (index: number) => (index === 0 ? TOP5_LEAD : REST);

/** Where each album sits inside a box TOP5_LEAD tall. */
export function top5Frame(index: number) {
  if (index === 0) return { position: 'absolute', left: 0, top: 0 } as const;
  const col = (index - 1) % 2;
  const row = Math.floor((index - 1) / 2);
  return { position: 'absolute', left: TOP5_LEAD + GAP + col * (REST + GAP), top: row * (REST + GAP) } as const;
}

/** The spot nearest a point in that box. */
export function top5SlotAt(x: number, y: number) {
  let best = 0;
  let bestDistance = Infinity;
  for (let i = 0; i < 5; i++) {
    const { left, top } = top5Frame(i);
    const size = top5Size(i);
    const distance = Math.hypot(Math.max(left - x, 0, x - left - size), Math.max(top - y, 0, y - top - size));
    if (distance < bestDistance) { best = i; bestDistance = distance; }
  }
  return best;
}
