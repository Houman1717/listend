import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';

export type ThemeAlbum = { id: string; title: string; artist: string; artworkUrl: string };

// The saved theme only holds the album's id and colour. This remembers its
// cover and title too, for an album that was searched for and never logged.
// The app can wear a different album from the profile, so each has its own.
const storageKey = (userId: string, forApp?: boolean) => `album_theme_pick${forApp ? '_app' : ''}:${userId}`;

export function rememberThemeAlbum(userId: string, album: ThemeAlbum, forApp?: boolean) {
  const { id, title, artist, artworkUrl } = album;
  return AsyncStorage.setItem(storageKey(userId, forApp), JSON.stringify({ id, title, artist, artworkUrl })).catch(() => {});
}

/**
 * The album to show on the Album theme card: the one in use, or else a preview
 * (their last pick, or the top of their Top 5). Null when there's nothing to show.
 */
export function useThemeAlbum(activeAlbumId?: string, refresh?: unknown, forApp?: boolean): ThemeAlbum | null {
  const { user } = useAuth();
  const { topAlbums, loggedAlbums, wantToListen } = useAlbums();
  const [picked, setPicked] = useState<ThemeAlbum | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    AsyncStorage.getItem(storageKey(user.id, forApp))
      .then(raw => { if (!cancelled) setPicked(raw ? JSON.parse(raw) : null); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id, refresh, forApp]);

  const top = topAlbums.filter(a => a != null);
  if (activeAlbumId) {
    if (picked?.id === activeAlbumId) return picked;
    const own = [...top, ...loggedAlbums, ...wantToListen].find(a => a.id === activeAlbumId);
    return own?.artworkUrl ? { id: own.id, title: own.title, artist: own.artist, artworkUrl: own.artworkUrl } : null;
  }
  return picked ?? top[0] ?? null;
}
