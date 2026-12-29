const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

export type AlbumTrack = { id: string; title: string; number: number };

// Tracklists per album id, shared for the session.
const cache = new Map<string, Promise<AlbumTrack[] | null>>();

/** An album's songs in order, or null when they can't be loaded. */
export function fetchTracklist(albumId: string): Promise<AlbumTrack[] | null> {
  let p = cache.get(albumId);
  if (!p) {
    p = fetch(`${API_URL}/catalog/album/${encodeURIComponent(albumId)}/tracks`)
      .then(r => r.ok ? r.json() as Promise<AlbumTrack[]> : Promise.reject(r.status))
      .catch(() => { cache.delete(albumId); return null; });
    cache.set(albumId, p);
  }
  return p;
}

/** For a page that has already loaded one, so it isn't asked for twice. */
export function rememberTracklist(albumId: string, tracks: AlbumTrack[]) {
  if (tracks.length > 0) cache.set(albumId, Promise.resolve(tracks));
}
