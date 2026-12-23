import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { type CoverColors, decodePng, pickCoverColors, tinyCoverUrl } from '@/lib/coverColor';

// Colours never change for a given cover, so they're kept in memory and on the
// phone: a page you've opened before paints in its colour on the first frame.
// Bump the version when pickCoverColors changes, so old picks are dropped.
const STORAGE_KEY = 'cover_colors_v2';
const MAX_STORED = 400;

const known = new Map<string, CoverColors>();
const inFlight = new Map<string, Promise<CoverColors | null>>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

const restored: Promise<void> = AsyncStorage.getItem(STORAGE_KEY)
  .then(raw => {
    if (!raw) return;
    for (const [url, colors] of JSON.parse(raw) as [string, CoverColors][]) {
      if (!known.has(url)) known.set(url, colors);
    }
  })
  .catch(() => {});

function saveSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([...known].slice(-MAX_STORED))).catch(() => {});
  }, 1500);
}

// XHR rather than fetch: React Native's fetch can't reliably hand back raw bytes.
function getBytes(url: string): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'arraybuffer';
    xhr.timeout = 10000;
    xhr.onload = () => (xhr.status === 200 ? resolve(new Uint8Array(xhr.response)) : reject(new Error(`HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network'));
    xhr.ontimeout = () => reject(new Error('timeout'));
    xhr.send();
  });
}

export function loadCoverColors(url: string): Promise<CoverColors | null> {
  let p = inFlight.get(url);
  if (!p) {
    p = restored
      .then(async () => {
        const hit = known.get(url);
        if (hit) return hit;
        const colors = pickCoverColors(decodePng(await getBytes(url)));
        known.set(url, colors);
        saveSoon();
        return colors;
      })
      .catch(err => {
        console.warn('[coverColors]', err?.message ?? err);
        return null;
      })
      .finally(() => inFlight.delete(url));
    inFlight.set(url, p);
  }
  return p;
}

/** Resolves once these covers' colours are known (or can't be) — for share images, which are captured once. */
export function preloadCoverColors(urls: (string | undefined)[]): Promise<unknown> {
  return Promise.all(urls.map(u => tinyCoverUrl(u)).filter((u): u is string => !!u).map(loadCoverColors));
}

/**
 * Flat colours taken from a cover or artist photo. Null until they're known,
 * and for good when the image isn't Apple's — callers fall back to the theme.
 */
export function useCoverColors(artworkUrl?: string | null): CoverColors | null {
  const url = tinyCoverUrl(artworkUrl);
  const [loaded, setLoaded] = useState<{ url: string; colors: CoverColors } | null>(null);

  useEffect(() => {
    if (!url || known.has(url)) return;
    let cancelled = false;
    loadCoverColors(url).then(colors => { if (!cancelled && colors) setLoaded({ url, colors }); });
    return () => { cancelled = true; };
  }, [url]);

  if (!url) return null;
  return known.get(url) ?? (loaded?.url === url ? loaded.colors : null);
}

/** The same, for review cards: always something to paint with. */
export function useCoverCard(artworkUrl: string | null | undefined, isDark: boolean): CoverColors {
  const cover = useCoverColors(artworkUrl);
  if (cover) return cover;
  return isDark
    ? { bg: '#241811', text: '#f5e6c8', subtext: '#C0A080', chip: '#3a2820', off: '#4a372b', isDark: true }
    : { bg: '#FFFFFF', text: '#1A0F0A', subtext: '#6B4C35', chip: '#F2EBE0', off: '#DDD5C8', isDark: false };
}
