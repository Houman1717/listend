import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { isCreditedTo } from '@/lib/artistCredit';

export type CommunityStats = { avg: number; count: number };

// Same threshold as Discover Top Rated and the album-detail page — an album
// needs at least this many community ratings before its average counts for
// sorting, otherwise a single 9/10 outranks an album with 8 ratings at 8.8.
const MIN_RATINGS = 5;

// Chunk size for the title filter — small enough that the `.in(...)` list stays
// well inside the URL length limit for a big library.
const TITLES_PER_QUERY = 100;
// A single chunk of 100 titles can't realistically exceed 10k community rows.
const MAX_PAGES_PER_CHUNK = 10;

// Strips accents/diacritics (e.g. "Björk" → "Bjork") so matches aren't missed
// when the same artist/title comes back spelled differently across catalog
// sources — different Apple Music search results can return either form.
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

export function communityStatsKey(title: string, artist: string): string {
  return `${fold(title)}::${fold(artist)}`;
}

// Community average rating + popularity (distinct listeners, re-listens
// capped at +1/user) for a set of albums — matched by title+artist rather
// than catalog ID, same as the Discover ranking endpoints, so an album
// logged under multiple catalog IDs (reissues/remasters) isn't undercounted.
export async function fetchCommunityStats(
  items: { title: string; artist: string }[]
): Promise<Map<string, CommunityStats>> {
  const titles = [...new Set(items.map(i => i.title).filter(Boolean))];
  if (titles.length === 0) return new Map();

  // A 900-album library would put every title into one `.in(...)` filter, which
  // overruns the request URL and then caps at the first 1000 matching rows.
  // Ask in chunks, and page each chunk, so the numbers stay whole. Pages need a
  // fixed order, or rows get counted twice or skipped between them.
  const chunks: string[][] = [];
  for (let i = 0; i < titles.length; i += TITLES_PER_QUERY) {
    chunks.push(titles.slice(i, i + TITLES_PER_QUERY));
  }

  const pages = await Promise.all(chunks.flatMap(chunk => [
    fetchAllRows<any>((from, to) => supabase
      .from('user_albums')
      .select('title, artist, rating, user_id, spotify_id')
      .in('title', chunk)
      .not('listened_at', 'is', null)
      .order('id')
      .range(from, to), MAX_PAGES_PER_CHUNK),
    fetchAllRows<any>((from, to) => supabase
      .from('re_listens')
      .select('title, artist, user_id, spotify_id, rating, listened_at')
      .in('title', chunk)
      .not('listened_at', 'is', null)
      .order('id')
      .range(from, to), MAX_PAGES_PER_CHUNK),
  ]));

  const logs: any[] = [];
  const relistens: any[] = [];
  pages.forEach((rows, i) => {
    // flatMap above alternates user_albums, re_listens per chunk.
    const target = i % 2 === 0 ? logs : relistens;
    for (const row of rows ?? []) target.push(row);
  });

  // By title, then by the credit it was logged under.
  type Entry = { sum: number; ratedCount: number; baseUsers: Set<string>; relistenUsers: Set<string> };
  const acc = new Map<string, Map<string, Entry>>();
  const getEntry = (title: string, artist: string) => {
    const byCredit = acc.get(fold(title)) ?? new Map<string, Entry>();
    acc.set(fold(title), byCredit);
    let e = byCredit.get(fold(artist));
    if (!e) { e = { sum: 0, ratedCount: 0, baseUsers: new Set(), relistenUsers: new Set() }; byCredit.set(fold(artist), e); }
    return e;
  };

  // A re-listen's rating stands in for the first one, as on the album page.
  const latest = new Map<string, { rating: number; at: string }>();
  for (const row of relistens) {
    if (!(row.rating > 0)) continue;
    const key = `${row.user_id}_${row.spotify_id}`;
    if (row.listened_at > (latest.get(key)?.at ?? '')) latest.set(key, { rating: row.rating, at: row.listened_at });
  }

  for (const row of (logs ?? []) as any[]) {
    if (!row.title || !row.artist || !row.user_id) continue;
    const e = getEntry(row.title, row.artist);
    e.baseUsers.add(row.user_id);
    const rating = latest.get(`${row.user_id}_${row.spotify_id}`)?.rating ?? row.rating;
    if (rating > 0) { e.sum += rating; e.ratedCount++; }
  }
  for (const row of (relistens ?? []) as any[]) {
    if (!row.title || !row.artist || !row.user_id) continue;
    getEntry(row.title, row.artist).relistenUsers.add(row.user_id);
  }

  // Asked for under one name, a joint album still counts what was logged under
  // the full credit: Watch the Throne on Kanye's page is "JAY-Z & Kanye West".
  const result = new Map<string, CommunityStats>();
  for (const { title, artist } of items) {
    const key = communityStatsKey(title, artist);
    if (result.has(key)) continue;
    let sum = 0, ratedCount = 0;
    const baseUsers = new Set<string>(), relistenUsers = new Set<string>();
    acc.get(fold(title))?.forEach((e, credit) => {
      if (!isCreditedTo(credit, artist)) return;
      sum += e.sum;
      ratedCount += e.ratedCount;
      e.baseUsers.forEach(u => baseUsers.add(u));
      e.relistenUsers.forEach(u => relistenUsers.add(u));
    });
    if (baseUsers.size + relistenUsers.size === 0) continue;
    result.set(key, { avg: ratedCount >= MIN_RATINGS ? sum / ratedCount : 0, count: baseUsers.size + relistenUsers.size });
  }
  return result;
}
