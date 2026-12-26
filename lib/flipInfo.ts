import { supabase } from '@/lib/supabase';
import { fetchAllRows, fetchAllRowsIn } from '@/lib/supabaseQuery';
import { libraryMatcher } from '@/lib/albumMatch';
import { handleOrName } from '@/lib/userHandle';
import { albumBlurb } from '@/lib/albumBlurb';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

export type FlipFriend = { id: string; handle: string; avatarUrl: string | null };

/** What the flipped album's page says about it. Anything not found is left out. */
export type FlipInfo = {
  minutes: number | null;
  songs: number | null;
  /** Everyone else's ratings, as the album page counts them. */
  ratings: number[];
  blurb: { text: string; matters: boolean; source: string | null; url: string | null } | null;
  friends: FlipFriend[];
};

export type FlipInfoAlbum = {
  /** Its title, then any others it goes by. */
  names: string[];
  artist: string;
  year: number;
  /** Its catalog id, if it was found. */
  albumId: string;
  /** False when the catalog's version isn't the plain album, so its length would mislead. */
  sameAlbum: boolean;
};

async function getJson(path: string): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${API_URL}${path}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const plainText = (html: string) =>
  html
    .replace(/<a[^>]*>.*?<\/a>/gi, '').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .trim();

async function loadLength(a: FlipInfoAlbum) {
  if (!a.albumId || !a.sameAlbum) return null;
  const tracks = await getJson(`/catalog/album/${encodeURIComponent(a.albumId)}/tracks`);
  const ms = (tracks as { durationMs?: number }[]).reduce((sum, t) => sum + (t.durationMs ?? 0), 0);
  return ms > 0 ? { minutes: Math.round(ms / 60000), songs: tracks.length as number } : null;
}

async function loadRatings(a: FlipInfoAlbum, userId?: string): Promise<number[]> {
  for (const title of a.names) {
    const qs = new URLSearchParams({ title, year: String(a.year) });
    if (a.albumId) qs.set('albumId', a.albumId);
    if (userId) qs.set('userId', userId);
    const data = await getJson(`/api/album-ratings?${qs}`);
    const ratings = (data?.ratings ?? []).map(Number).filter((n: number) => n > 0);
    if (ratings.length > 0) return ratings;
  }
  return [];
}

async function loadBlurb(a: FlipInfoAlbum): Promise<FlipInfo['blurb']> {
  for (const name of a.names) {
    const data = await getJson(`/lastfm/album?artist=${encodeURIComponent(a.artist)}&album=${encodeURIComponent(name)}`);
    const blurb = albumBlurb(plainText(data.description ?? ''));
    if (blurb) return { ...blurb, source: data.source ?? null, url: data.sourceUrl ?? null };
  }
  return null;
}

// Friends follow each other, as on the album page.
async function loadFriends(a: FlipInfoAlbum, userId?: string): Promise<FlipFriend[]> {
  if (!userId) return [];
  const [out, back] = await Promise.all([
    fetchAllRows<any>((from, to) => supabase.from('follows').select('following_id').eq('follower_id', userId).order('following_id').range(from, to), 5),
    fetchAllRows<any>((from, to) => supabase.from('follows').select('follower_id').eq('following_id', userId).order('follower_id').range(from, to), 5),
  ]);
  if (!out || !back) return [];
  const followers = new Set(back.map(r => r.follower_id as string));
  const ids = out.map(r => r.following_id as string).filter(id => followers.has(id) && id !== userId);

  // Editions vary ("Autobahn (Remastered)"), so match on how the title starts.
  const found = await Promise.all(a.names.map(name => fetchAllRowsIn<any>(ids, (chunk, from, to) => supabase
    .from('user_albums').select('user_id, title, artist')
    .in('user_id', chunk).ilike('title', `${name.replace(/[\\%_]/g, '\\$&')}%`).not('listened_at', 'is', null)
    .order('id').range(from, to), 2)));
  const isThis = libraryMatcher(a.names.map(title => ({ title, artist: a.artist })));
  const listened = new Set(found.flatMap(rows => rows ?? []).filter(r => isThis({ title: r.title, artist: r.artist })).map(r => r.user_id as string));
  if (listened.size === 0) return [];

  const { data: profiles } = await supabase
    .from('profiles').select('id, username, display_name, avatar_url').in('id', [...listened].slice(0, 100));
  return (profiles ?? [])
    .map((p: any) => ({ id: p.id, handle: handleOrName(p.username, p.display_name, p.id, 'Someone'), avatarUrl: p.avatar_url ?? null }))
    .sort((x, y) => Number(!!y.avatarUrl) - Number(!!x.avatarUrl));
}

export async function fetchFlipInfo(album: FlipInfoAlbum, userId?: string): Promise<FlipInfo> {
  const [length, ratings, blurb, friends] = await Promise.allSettled([
    loadLength(album), loadRatings(album, userId), loadBlurb(album), loadFriends(album, userId),
  ]);
  const got = <T,>(r: PromiseSettledResult<T>, none: T): T => {
    if (r.status === 'fulfilled') return r.value;
    console.warn('[flipInfo]', r.reason?.message ?? r.reason);
    return none;
  };
  const len = got(length, null);
  return {
    minutes: len?.minutes ?? null,
    songs: len?.songs ?? null,
    ratings: got(ratings, []),
    blurb: got(blurb, null),
    friends: got(friends, []),
  };
}
