import AsyncStorage from '@react-native-async-storage/async-storage';
import { libraryMatcher } from '@/lib/albumMatch';

// Finds a Flip a Record album in the catalog, and keeps its cover on the phone.

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

// ─── Shared fetch helper ──────────────────────────────────────────────────────

export type AlbumData = {
  spotifyId: string;
  artworkUrl: string;
  /** The catalog's own version is the plain album, not a live, deluxe or other record. */
  sameAlbum?: boolean;
};

const OTHER_EDITION = /\b(deluxe|expanded|anniversary|super|collector|complete|bonus|legacy|box set|single|EP)\b/i;

// Loose match so punctuation/case/spacing differences between the pool entry
// and the catalog don't count as a mismatch ("Blood, Sweat & Tears" vs
// "Blood Sweat & Tears").
const searchKey = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function fetchAlbumDataOnce(title: string, artist: string, names: string[]): Promise<AlbumData> {
  // Starred-out words find nothing: "KE*A*H** (Psalm 69)".
  const plain = title.replace(/\S*\*\S*/g, '').trim() || title;
  const q   = encodeURIComponent(`${plain} ${artist}`);
  const res = await fetch(`${API_URL}/search?q=${q}&type=album`);
  if (!res.ok) return { spotifyId: '', artworkUrl: '' };
  const data: { id: string; artist?: string; title?: string; artworkUrl: string }[] = await res.json();

  // Album titles are not unique — "Blood, Sweat & Tears" is a 1969 record by
  // Blood, Sweat & Tears and a 2011 one by Ace Hood, and Apple's ranking can
  // put either first. Taking data[0] blindly pinned the wrong album's ID and
  // artwork onto the flip. Trust the artist, and only fall back to the top hit
  // when nothing in the results is by them.
  const ak = searchKey(artist);
  const tk = searchKey(title);
  const byArtist = data.filter(r => searchKey(r.artist ?? '') === ak);
  const hit =
    byArtist.find(r => searchKey(r.title ?? '') === tk) ??
    byArtist.find(r => searchKey(r.title ?? '').startsWith(tk)) ??
    byArtist[0] ??
    data[0];

  // Bracketed extras are what the matcher ignores: "(Deluxe Edition)", "[Live]".
  const found = hit?.title ?? '';
  const extra = found.match(/[([].*$/)?.[0] ?? '';
  const isOther = OTHER_EDITION.test(extra) || (/\blive\b/i.test(extra) && !/\blive\b/i.test(title));
  return {
    spotifyId:  hit?.id ?? '',
    artworkUrl: hit?.artworkUrl ?? '',
    sameAlbum:  !!hit && !isOther && names.some(n => libraryMatcher([{ title: found, artist: hit.artist }])({ title: n, artist })),
  };
}

// A transient network blip here previously meant a permanent fake `flip-XXXX`
// ID + no artwork got written to the log with no way to recover — retry once
// before giving up.
export async function fetchAlbumData(title: string, artist: string, names: string[] = [title]): Promise<AlbumData> {
  // The second go drops the dots: "E.V.O.L." is listed as Evol.
  for (const wanted of [title, title.replace(/\b(?:\w\.){3,}/g, m => m.replace(/\./g, ''))]) {
    try {
      const result = await fetchAlbumDataOnce(wanted, artist, names);
      if (result.spotifyId) return result;
    } catch {
      // fall through to retry
    }
  }
  return { spotifyId: '', artworkUrl: '' };
}

// ─── Pool artwork cache + loader ─────────────────────────────────────────────

const POOL_ARTWORK_KEY = '@listend:poolArtworks';
export const poolCache: Record<string, string> = {};
const poolInFlight = new Set<string>();
const poolListeners: Record<string, Array<(u: string) => void>> = {};
let poolCacheLoad: Promise<void> | null = null;
let poolFlushTimer: ReturnType<typeof setTimeout> | null = null;

export function scheduleStorageFlush() {
  if (poolFlushTimer) return;
  poolFlushTimer = setTimeout(() => {
    poolFlushTimer = null;
    AsyncStorage.setItem(POOL_ARTWORK_KEY, JSON.stringify(poolCache)).catch(() => {});
  }, 1500);
}

export function ensurePoolCacheLoaded(): Promise<void> {
  return (poolCacheLoad ??= AsyncStorage.getItem(POOL_ARTWORK_KEY)
    .then(raw => { if (raw) Object.assign(poolCache, { ...JSON.parse(raw), ...poolCache }); })
    .catch(() => {}));
}

export async function requestPoolArtwork(id: string, title: string, artist: string, onReady: (url: string) => void) {
  await ensurePoolCacheLoaded();
  if (poolCache[id]) { onReady(poolCache[id]); return; }
  if (poolInFlight.has(id)) { (poolListeners[id] ??= []).push(onReady); return; }
  poolInFlight.add(id);
  (poolListeners[id] ??= []).push(onReady);
  fetchAlbumData(title, artist)
    .then(({ artworkUrl }) => {
      poolInFlight.delete(id);
      if (artworkUrl) { poolCache[id] = artworkUrl; scheduleStorageFlush(); }
      const url = artworkUrl || '';
      (poolListeners[id] ?? []).forEach(fn => fn(url));
      delete poolListeners[id];
    })
    .catch(() => { poolInFlight.delete(id); delete poolListeners[id]; });
}
