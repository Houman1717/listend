import type { LoggedAlbum } from '@/context/AlbumsContext';
import { effectiveRating } from '@/lib/effectiveRating';

// Albums grouped by when they came out.

export type YearBucket = {
  key: number;
  label: string;
  albums: LoggedAlbum[];
  count: number;
  avgRating: number;
};

function avgOf(albums: LoggedAlbum[]): number {
  const rated = albums.filter(a => effectiveRating(a) > 0);
  return rated.length > 0 ? rated.reduce((s, a) => s + effectiveRating(a), 0) / rated.length : 0;
}

export function buildDecadeBuckets(albums: LoggedAlbum[]): YearBucket[] {
  const byDecade = new Map<number, LoggedAlbum[]>();
  for (const album of albums) {
    if (!album.year || album.year < 1900 || album.year > 2030) continue;
    const decade = Math.floor(album.year / 10) * 10;
    if (!byDecade.has(decade)) byDecade.set(decade, []);
    byDecade.get(decade)!.push(album);
  }
  return [...byDecade.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([decade, list]) => ({ key: decade, label: `${decade}s`, albums: list, count: list.length, avgRating: avgOf(list) }));
}

export function buildYearBuckets(albums: LoggedAlbum[], decade: number): YearBucket[] {
  return Array.from({ length: 10 }, (_, i) => {
    const year = decade + i;
    const list = albums.filter(a => a.year === year);
    return { key: year, label: String(year), albums: list, count: list.length, avgRating: avgOf(list) };
  });
}
