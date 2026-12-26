import { useEffect, useState } from 'react';
import type { CatalogAlbum } from '@/context/CatalogService';
import { discoverSections } from '@/context/discoverSections';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

/** The cover on Flip a Record: one of the highest rated albums, a new one each day. */
export function dailyCover(topRated: CatalogAlbum[]): string | undefined {
  // Not #1: it already heads the Highest Rated row on Discover.
  const pool = topRated.slice(1, 15).filter(a => a.artworkUrl);
  const now = new Date();
  const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  return pool.length ? pool[day % pool.length].artworkUrl : undefined;
}

/** The same cover for screens that can open before Discover has loaded. */
export function useDailyCover(): string | undefined {
  const [cover, setCover] = useState(() => dailyCover(discoverSections.topRated));
  useEffect(() => {
    if (cover) return;
    let stale = false;
    fetch(`${API_URL}/api/discover/community-top-rated`)
      .then(r => (r.ok ? r.json() : []))
      .then((data: CatalogAlbum[]) => {
        if (!Array.isArray(data) || data.length === 0) return;
        discoverSections.topRated = data;
        if (!stale) setCover(dailyCover(data));
      })
      .catch(() => {});
    return () => { stale = true; };
  }, [cover]);
  return cover;
}
