import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/context/AuthContext';
import { useAlbums } from '@/context/AlbumsContext';
import { usePro } from '@/context/ProContext';
import { supabase } from '@/lib/supabase';
import { FLIP_POOL } from '@/constants/FlipPool';
import { scheduleFlipCooldownNotification, cancelFlipCooldownNotification } from '@/lib/flipNotification';
import { capture } from '@/lib/analytics';
import { libraryMatcher } from '@/lib/albumMatch';
import { fetchAllRows } from '@/lib/supabaseQuery';

const FLIP_POOL_BY_ID = new Map(FLIP_POOL.map(a => [a.id, a]));

// ─── Types ────────────────────────────────────────────────────────────────────

export type FlipStatus = 'pending' | 'logged' | 'didnt_listen';

export type FlippedRecord = {
  id: string;
  title: string;
  artist: string;
  year: number;
  coverColor: string;
  genre?: string; // optional for backward-compat with stored records
  flippedAt: number; // Unix ms
  status: FlipStatus;
};

type FlipContextType = {
  history: FlippedRecord[];
  cooldownUntil: number | null; // Unix ms; null = no active cooldown
  currentFlip: FlippedRecord | null; // most recent pending record
  poolExhausted: boolean;
  isLoaded: boolean;
  libraryLoggedIds: Set<string>; // pool IDs already in the user's library
  flip: () => void;
  markLogged: (id: string) => void;
  markDidntListen: (id: string) => void;
};

// ─── Constants ────────────────────────────────────────────────────────────────

// Legacy AsyncStorage key — history used to live only here. Kept around solely
// to migrate any pre-existing local history into Supabase on first load.
const flipKey = (uid: string) => `@listend:flipData_v1_${uid}`;

// Pool IDs that match albums in a Listend library — see lib/albumMatch for
// how loose the match is (edition tags, punctuation, fuller artist credits)
// and why the title must still match exactly. Shared with My Stats so its
// pool-progress ring can never drift from the Flip a Record screen's count.
export function poolLoggedIds(albums: { title: string; artist?: string | null }[]): Set<string> {
  const isLogged = libraryMatcher(albums);
  const ids = new Set<string>();
  for (const a of FLIP_POOL) {
    const titles  = [a.title, ...(a.matchTitles ?? [])];
    const artists = [a.artist, ...(a.matchArtists ?? [])];
    if (titles.some(title => artists.some(artist => isLogged({ title, artist })))) ids.add(a.id);
  }
  return ids;
}

function rowToRecord(row: any): FlippedRecord {
  const pool = FLIP_POOL_BY_ID.get(row.pool_id);
  return {
    id:         row.pool_id,
    title:      row.album_title,
    artist:     row.album_artist,
    year:       row.album_year,
    coverColor: pool?.coverColor ?? '#6B4C35',
    genre:      pool?.genre,
    flippedAt:  new Date(row.flipped_at).getTime(),
    status:     row.status,
  };
}

const HISTORY_COLUMNS = 'pool_id, album_title, album_artist, album_year, status, flipped_at, cooldown_until';

// Someone else's flip history, newest first — for My Stats on their profile.
// RLS lets followers read flips (and only followers), so a private or
// unfollowed account simply comes back empty.
export async function fetchFlipHistory(userId: string): Promise<FlippedRecord[]> {
  const { data, error } = await supabase
    .from('flip_records')
    .select(HISTORY_COLUMNS)
    .eq('user_id', userId)
    .not('pool_id', 'is', null)
    .order('flipped_at', { ascending: false });
  if (error || !data) return [];
  return data.map(rowToRecord);
}

/** An album in someone's library, as far as the flips page needs it. */
export type TheirAlbum = { id: string; title: string; artist: string; artworkUrl?: string; dateLogged?: string };

/**
 * What another profile's flips page is built from: everything they've flipped,
 * and their library to tell what they've listened to since. `art` is the cover
 * of their last logged flip. Null if it couldn't be read.
 */
export async function fetchTheirFlips(userId: string): Promise<{ history: FlippedRecord[]; albums: TheirAlbum[]; art?: string } | null> {
  const [{ data, error }, library] = await Promise.all([
    supabase
      .from('flip_records')
      .select(`${HISTORY_COLUMNS}, artwork_url`)
      .eq('user_id', userId)
      .not('pool_id', 'is', null)
      .order('flipped_at', { ascending: false }),
    fetchAllRows<{ spotify_id: string; title: string; artist: string; artwork_url: string | null; listened_at: string }>((from, to) => supabase
      .from('user_albums')
      .select('spotify_id, title, artist, artwork_url, listened_at')
      .eq('user_id', userId)
      .not('listened_at', 'is', null)
      .order('listened_at', { ascending: false })
      .range(from, to), 20),
  ]);
  if (error || !data || !library) return null;
  return {
    history: data.map(rowToRecord),
    albums: library.map(a => ({ id: a.spotify_id, title: a.title, artist: a.artist, artworkUrl: a.artwork_url ?? undefined, dateLogged: a.listened_at })),
    art: data.find(r => r.status === 'logged' && r.artwork_url)?.artwork_url ?? undefined,
  };
}

const COOLDOWN_MS_FREE = 12 * 60 * 60 * 1000; // 12 hours for free users
const COOLDOWN_MS_PRO  =  1 * 60 * 60 * 1000; //  1 hour  for pro users

// ─── Context ──────────────────────────────────────────────────────────────────

// A new log joins the library before it's saved and leaves again if that fails,
// so a flip isn't counted until it has stayed.
export const LOG_SETTLES_MS = 3000;

const FlipContext = createContext<FlipContextType | null>(null);

export function FlipProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { loggedAlbums } = useAlbums();
  const { isPro } = usePro();

  const [history, setHistory]           = useState<FlippedRecord[]>([]);
  const [isLoaded, setIsLoaded]         = useState(false);

  // ── Reload whenever the signed-in user changes ────────────────────────────
  // Clears current state first so Account A's history never bleeds to Account B.
  // Source of truth is Supabase (flip_records) so history survives logout,
  // reinstalls, and new devices. A local-only legacy history is migrated up
  // once, the first time this account is ever loaded post-migration.
  useEffect(() => {
    setHistory([]);
    setIsLoaded(false);

    if (!user) {
      setIsLoaded(true);
      return;
    }

    const uid = user.id;

    (async () => {
      const { data, error } = await supabase
        .from('flip_records')
        .select(HISTORY_COLUMNS)
        .eq('user_id', uid)
        .not('pool_id', 'is', null)
        .order('flipped_at', { ascending: false });

      if (!error && data && data.length > 0) {
        setHistory(data.map(rowToRecord));
        setIsLoaded(true);
        return;
      }

      // No Supabase history yet — check for a pre-migration local-only history
      // and upload it once so it isn't lost for existing users.
      try {
        const raw = await AsyncStorage.getItem(flipKey(uid));
        if (raw) {
          const legacy = JSON.parse(raw);
          // Newest first — currentFlip reads history[0].
          const legacyHistory: FlippedRecord[] = [...(legacy.history ?? [])].sort((a: FlippedRecord, b: FlippedRecord) => b.flippedAt - a.flippedAt);
          if (legacyHistory.length > 0) {
            await supabase.from('flip_records').insert(legacyHistory.map(r => ({
              user_id:      uid,
              pool_id:      r.id,
              album_title:  r.title,
              album_artist: r.artist,
              album_year:   r.year,
              status:       r.status,
              flipped_at:   new Date(r.flippedAt).toISOString(),
            })));
            setHistory(legacyHistory);
          }
        }
      } catch (e) {
        console.error('[Flip] legacy migration error:', e);
      }
      setIsLoaded(true);
    })();
  }, [user?.id]);

  // ── Derived values ────────────────────────────────────────────────────────

  // Only the NEWEST flip can be the current one. A double tap on the vinyl used
  // to fire flip() twice ~35ms apart (168 pairs in flip_records by 2026-11-15),
  // leaving an older "ghost" pending row behind the one on screen. Picking
  // "any pending" meant resolving the real flip surfaced the ghost — a record
  // the user never chose — in its place.
  const currentFlip = history[0]?.status === 'pending' ? history[0] : null;

  // Latest history for flip()'s guard — the screen can call flip() from a
  // closure made before the previous flip's setHistory re-rendered.
  const historyRef = useRef(history);
  historyRef.current = history;
  const lastFlipCallRef = useRef(0);

  // The cooldown is DERIVED from the last flip every render — never read back
  // from the stored `cooldown_until` column. Freezing it at flip time meant a
  // Pro user who tapped before ProContext had finished reading
  // `profiles.is_pro` (cold start, or a query that simply failed) was locked
  // into the free 12h window for that flip, permanently. Deriving it also
  // means a cooldown that started while free shortens to 1h the moment a
  // subscription lands, instead of holding the user for another 11 hours.
  const lastFlipAt = useMemo(
    () => history.reduce((max, r) => Math.max(max, r.flippedAt), 0),
    [history]
  );

  // Pro state resolves asynchronously, so assume free until it does: a Pro
  // user briefly sees the longer countdown before it corrects itself, which is
  // the harmless direction to be wrong in.
  const cooldownUntil = useMemo(() => {
    if (__DEV__ || !lastFlipAt) return null;
    return lastFlipAt + (isPro ? COOLDOWN_MS_PRO : COOLDOWN_MS_FREE);
  }, [lastFlipAt, isPro]);

  // Keep the scheduled "time to flip" reminder in step with that derived
  // value — scheduling once at flip time would leave a Pro user with a
  // notification 11 hours late whenever Pro resolved after the tap.
  useEffect(() => {
    if (!isLoaded) return;
    if (cooldownUntil && cooldownUntil > Date.now()) {
      scheduleFlipCooldownNotification(cooldownUntil).catch(() => {});
    } else {
      cancelFlipCooldownNotification().catch(() => {});
    }
  }, [cooldownUntil, isLoaded]);

  // IDs excluded from future flips: the current flip, or logged via flip
  // history. Older ghost pendings (see currentFlip) go back into the pool.
  const excludedByHistory = useMemo(() => new Set([
    ...history.filter(r => r.status === 'logged').map(r => r.id),
    ...(currentFlip ? [currentFlip.id] : []),
  ]), [history, currentFlip?.id]);

  const libraryLoggedIds = useMemo(() => poolLoggedIds(loggedAlbums), [loggedAlbums]);

  const poolExhausted = FLIP_POOL.filter(
    a => !excludedByHistory.has(a.id) && !libraryLoggedIds.has(a.id)
  ).length === 0;

  // A flip only ever lands on an album you haven't logged, so once it's in the
  // library it's been listened to, wherever it was logged from. Counting it here
  // moves the streak on straight away.
  useEffect(() => {
    if (!isLoaded || !currentFlip || !libraryLoggedIds.has(currentFlip.id)) return;
    const timer = setTimeout(() => markLogged(currentFlip.id), LOG_SETTLES_MS);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, currentFlip?.id, libraryLoggedIds]);

  // ── Actions ───────────────────────────────────────────────────────────────

  function flip() {
    // Never stack a second flip on an unresolved one (the screen hides the
    // button then, but a tap already in flight can still land), and swallow
    // repeat calls from the same tap before the first one has re-rendered.
    const nowMs = Date.now();
    if (historyRef.current[0]?.status === 'pending') return;
    if (nowMs - lastFlipCallRef.current < 2000) return;
    // Logging a flip early doesn't shorten the wait for the next one.
    if (cooldownUntil && nowMs < cooldownUntil) return;
    lastFlipCallRef.current = nowMs;

    const available = FLIP_POOL.filter(
      a => !excludedByHistory.has(a.id) && !libraryLoggedIds.has(a.id)
    );
    if (available.length === 0) return;

    const album = available[Math.floor(Math.random() * available.length)];
    capture('flip', { genre: album.genre, year: album.year });
    const now = nowMs;
    const record: FlippedRecord = {
      id:          album.id,
      title:       album.title,
      artist:      album.artist,
      year:        album.year,
      coverColor:  album.coverColor,
      genre:       album.genre,
      flippedAt:   now,
      status:      'pending',
    };

    // Recorded on the row for history/debugging only — the app never reads it
    // back, it derives the live cooldown from `flipped_at` instead.
    const cooldownUntilMs = now + (isPro ? COOLDOWN_MS_PRO : COOLDOWN_MS_FREE);
    setHistory(prev => [record, ...prev]);

    if (user) {
      supabase.from('flip_records').insert({
        user_id:       user.id,
        pool_id:       album.id,
        album_title:   album.title,
        album_artist:  album.artist,
        album_year:    album.year,
        status:        'pending',
        flipped_at:    new Date(now).toISOString(),
        cooldown_until: new Date(cooldownUntilMs).toISOString(),
      }).then(({ error }) => {
        if (error) {
          console.error('[Flip] insert error:', error.message);
          setHistory(prev => prev.filter(r => r.flippedAt !== now));
        }
      });
    }
  }

  function markLogged(id: string) {
    setHistory(prev =>
      prev.map(r => r.id === id && r.status === 'pending' ? { ...r, status: 'logged' } : r)
    );
    if (!user) return;
    supabase.from('flip_records')
      .update({ status: 'logged' })
      .eq('user_id', user.id)
      .eq('pool_id', id)
      .eq('status', 'pending')
      .then(({ error }) => { if (error) console.error('[Flip] markLogged error:', error.message); });
  }

  function markDidntListen(id: string) {
    setHistory(prev =>
      prev.map(r => r.id === id && r.status === 'pending' ? { ...r, status: 'didnt_listen' } : r)
    );
    if (!user) return;
    supabase.from('flip_records')
      .update({ status: 'didnt_listen' })
      .eq('user_id', user.id)
      .eq('pool_id', id)
      .eq('status', 'pending')
      .then(({ error }) => { if (error) console.error('[Flip] markDidntListen error:', error.message); });
  }

  return (
    <FlipContext.Provider value={{
      history, cooldownUntil, currentFlip, poolExhausted, isLoaded,
      libraryLoggedIds, flip, markLogged, markDidntListen,
    }}>
      {children}
    </FlipContext.Provider>
  );
}

export function useFlip() {
  const ctx = useContext(FlipContext);
  if (!ctx) throw new Error('useFlip must be used within FlipProvider');
  return ctx;
}
