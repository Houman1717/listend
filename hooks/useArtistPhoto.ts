import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Artist photos by name, for lists built from song logs, which only store the
// name. Looked up one artist at a time as their card appears, a few at once,
// and kept on the phone so the list has its photos straight away next time.
const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
const STORAGE_KEY = 'artist_photos_v1';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_STORED = 500;
const MAX_AT_ONCE = 5;

/** `url` is null when Apple has no artist by exactly that name, or no photo. */
type Photo = { url: string | null; at: number };

const known = new Map<string, Photo>();
const inFlight = new Map<string, Promise<string | null>>();
const waiting: (() => void)[] = [];
let running = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

const restored: Promise<void> = AsyncStorage.getItem(STORAGE_KEY)
  .then(raw => {
    if (!raw) return;
    for (const [name, photo] of JSON.parse(raw) as [string, Photo][]) {
      if (!known.has(name) && Date.now() - photo.at < MAX_AGE_MS) known.set(name, photo);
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

const plain = (name: string) => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

async function search(name: string): Promise<string | null> {
  if (running >= MAX_AT_ONCE) await new Promise<void>(resolve => waiting.push(resolve));
  else running++;
  try {
    const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(name)}&type=artist`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const results = await res.json() as { name?: string; artworkUrl?: string }[];
    // The name has to match: a duo or "Various Artists" would otherwise get
    // whoever happened to come first.
    return results.find(a => a.artworkUrl && plain(a.name ?? '') === plain(name))?.artworkUrl ?? null;
  } finally {
    // Hand the slot straight to the next in line, or free it.
    const next = waiting.shift();
    if (next) next(); else running--;
  }
}

function loadPhoto(name: string): Promise<string | null> {
  let p = inFlight.get(name);
  if (!p) {
    p = restored
      .then(async () => {
        const hit = known.get(name);
        if (hit) return hit.url;
        const url = await search(name);
        known.set(name, { url, at: Date.now() });
        saveSoon();
        return url;
      })
      // Not remembered, so a dropped connection is tried again next time.
      .catch(() => null)
      .finally(() => inFlight.delete(name));
    inFlight.set(name, p);
  }
  return p;
}

/** The artist's photo; null when there isn't one, undefined while looking. */
export function useArtistPhoto(name?: string): string | null | undefined {
  const [loaded, setLoaded] = useState<{ name: string; url: string | null } | null>(null);

  useEffect(() => {
    if (!name || known.has(name)) return;
    let cancelled = false;
    loadPhoto(name).then(url => { if (!cancelled) setLoaded({ name, url }); });
    return () => { cancelled = true; };
  }, [name]);

  if (!name) return null;
  const hit = known.get(name);
  if (hit) return hit.url;
  return loaded?.name === name ? loaded.url : undefined;
}
