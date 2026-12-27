import type { SongReview } from '@/lib/songReviews';

/** One artist's songs, for My Stats and the page its artists open. */
export type SongGroup = {
  key: string;
  artist: string;
  artworkUrl?: string;
  /** Favourite first, then best rated. */
  songs: SongReview[];
};

export const artistKey = (artist: string) => artist.trim().toLowerCase();

/** Where `name` is one of the people in a shared credit ("Drake & 21 Savage"), or -1. */
function creditIndex(credit: string, name: string): number {
  if (credit.startsWith(`${name} & `) || credit.startsWith(`${name}, `)) return 0;
  const middle = Math.max(credit.indexOf(`, ${name} & `), credit.indexOf(`, ${name}, `));
  if (middle >= 0) return middle;
  return credit.endsWith(` & ${name}`) ? credit.length - name.length : -1;
}

/**
 * Who each credit is filed under. A shared one goes to the first of its artists
 * who's in the list on their own too, or they'd show up twice; otherwise it
 * stays as it's written, so "Tyler, The Creator" is never cut up.
 */
function filedUnder(keys: string[]): Map<string, string> {
  const out = new Map<string, string>();
  const find = (key: string): string => {
    const known = out.get(key);
    if (known) return known;
    let best = '', at = Infinity;
    if (key.includes(' & ') || key.includes(', ')) {
      for (const k of keys) {
        const i = creditIndex(key, k);
        if (i >= 0 && i < at) { best = k; at = i; }
      }
    }
    const to = best ? find(best) : key;
    out.set(key, to);
    return to;
  };
  keys.forEach(find);
  return out;
}

function makeGroup(key: string, members: SongReview[]): SongGroup {
  const songs = [...members].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.rating - a.rating);
  return {
    key: `artist:${key}`,
    artist: (members.find(x => artistKey(x.artist) === key) ?? members[0]).artist,
    songs,
    artworkUrl: members.find(x => x.artworkUrl)?.artworkUrl,
  };
}

/** Songs by artist, in the order each artist first comes up. */
export function groupByArtist(songs: SongReview[]): SongGroup[] {
  const lists = new Map<string, SongReview[]>();
  const under = filedUnder([...new Set(songs.map(x => artistKey(x.artist)))]);
  for (const x of songs) {
    const key = under.get(artistKey(x.artist))!;
    const members = lists.get(key);
    if (members) members.push(x); else lists.set(key, [x]);
  }
  return [...lists].map(([key, members]) => makeGroup(key, members));
}
