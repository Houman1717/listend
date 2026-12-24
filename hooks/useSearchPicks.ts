import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import type { CatalogAlbum } from '@/context/CatalogService';
import { supabase } from '@/lib/supabase';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
const REFRESH_MS = 30 * 60 * 1000;
const MAX_SHOWN = 18;

type Picks = {
  /** 'gems' until they've rated enough albums to know their taste. */
  kind: 'picks' | 'gems';
  albums: CatalogAlbum[];
  userId: string;
  fetchedAt: number;
};

const storageKey = (userId: string) => `search_picks:${userId}`;
/** Any edition of an album counts as the same one: "Abbey Road (Super Deluxe)" is "Abbey Road". */
const same = (a: { title: string; artist: string }) =>
  `${a.title.replace(/(\S)\s*[([].*$/, '$1')}|${a.artist}`.toLowerCase();

/** The Search tab's album grid. Last time's shows at once; refreshed every half hour. */
export function useSearchPicks(): { kind: Picks['kind']; albums: CatalogAlbum[] } {
  const { user } = useAuth();
  const { loggedAlbums, wantToListen, topAlbums } = useAlbums();
  const [picks, setPicks] = useState<Picks | null>(null);
  const userId = user?.id;

  useFocusEffect(useCallback(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      const saved: Picks | null = await AsyncStorage.getItem(storageKey(userId))
        .then(v => (v ? JSON.parse(v) : null)).catch(() => null);
      if (cancelled) return;
      if (saved) setPicks(saved);
      if (saved && Date.now() - saved.fetchedAt < REFRESH_MS) return;

      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;
      const r = await fetch(`${API_URL}/api/search/picks`, { headers: { Authorization: `Bearer ${session.access_token}` } });
      if (!r.ok) return;
      const body = await r.json();
      if (!Array.isArray(body.albums) || !body.albums.length) return;
      const next: Picks = { kind: body.kind, albums: body.albums, userId, fetchedAt: Date.now() };
      AsyncStorage.setItem(storageKey(userId), JSON.stringify(next)).catch(() => {});
      if (!cancelled) setPicks(next);
    })().catch(() => {});
    return () => { cancelled = true; };
  }, [userId]));

  const albums = useMemo(() => {
    if (!picks || picks.userId !== userId) return [];
    // Logged or saved since the list was made, or in their Top 5 without being logged.
    const known = new Set([...loggedAlbums, ...wantToListen, ...topAlbums.filter(a => !!a)].flatMap(a => [a.id, same(a)]));
    const left = picks.albums.filter(a => !known.has(a.id) && !known.has(same(a)));
    // Whole rows only, so the grid never ends on a gap.
    return left.slice(0, Math.min(MAX_SHOWN, left.length - (left.length % 3)));
  }, [picks, userId, loggedAlbums, wantToListen, topAlbums]);

  return { kind: picks?.kind ?? 'gems', albums };
}
