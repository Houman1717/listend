import 'react-native-get-random-values';
import { v4 as uuidv4 } from 'uuid';
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  ReactNode,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '@/context/AuthContext';
import { nextPlaylistPosition } from '@/lib/playlistOrder';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { notifyFriendActivity } from '@/lib/friendActivity';
import { fetchAlbumDurations } from '@/lib/albumDurations';
import { resolveCanonicalAlbum } from '@/lib/resolveCanonicalAlbum';

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

// ─── Types ────────────────────────────────────────────────────────────────────

export type LoggedAlbum = {
  id: string;
  title: string;
  artist: string;
  year: number;
  rating: number;
  review?: string;
  dateLogged: string;
  artworkUrl?: string;
  coverColor: string;
  durationMs?: number;
  communityAvgRating?: number;
  communityRatingCount?: number;
  reListenCount?: number;
  isRelistened?: boolean;
  lastListenedAt?: string;
  lastRating?: number;
  lastReview?: string;
  genreTags?: string[];
};

export type PendingAlbum = {
  spotifyId: string;
  title: string;
  artist: string;
  year: number;
  artworkUrl: string;
  // Set when logging originates from Flip a Record, so the flip can be
  // marked resolved directly instead of relying on the logged album's
  // canonical ID (which resolveCanonicalAlbum may remap) matching back up.
  flipId?: string;
};

export type TopAlbum = {
  id: string;
  title: string;
  artist: string;
  year: number;
  artworkUrl: string;
};

export type TopSong = {
  id: string;
  title: string;
  artist: string;
  artworkUrl: string;
  releaseDate?: string;
};

export type TopArtist = {
  id: string;
  name: string;
  artworkUrl: string;
};

export type WantToListenAlbum = {
  id: string;          // spotify_id
  title: string;
  artist: string;
  year: number;
  artworkUrl: string;
  dateAdded?: string;
  durationMs?: number;
};

/** What a playlist needs to show an album the user never logged. */
export type PlaylistAlbumMeta = {
  title: string;
  artist: string;
  year?: number;
  artworkUrl?: string | null;
};

/**
 * playlist_albums only stores the id, so playlist-detail looks the album up in
 * user_albums. For an album that was never logged there is no row, and the
 * playlist would count it but not show it — so store a catalog row
 * (rating 0, listened_at null: AlbumsContext only loads rows with a
 * listened_at, so it never shows up as logged). ignoreDuplicates keeps a real
 * logged entry untouched.
 */
export async function saveAlbumCatalogRow(userId: string, albumId: string, album: PlaylistAlbumMeta) {
  const { error } = await supabase
    .from('user_albums')
    .upsert(
      {
        user_id:     userId,
        spotify_id:  albumId,
        title:       album.title,
        artist:      album.artist,
        year:        album.year ?? 0,
        artwork_url: album.artworkUrl ?? null,
        rating:      0,
        listened_at: null,
      },
      { onConflict: 'user_id,spotify_id', ignoreDuplicates: true }
    );
  if (error) console.error('[AlbumsContext] catalog upsert error:', error.message);
}

export type Playlist = {
  id: string;
  name: string;
  description?: string;
  albumIds: string[];
  createdAt: string;
};

type AlbumsContextType = {
  loggedAlbums: LoggedAlbum[];
  pendingAlbum: PendingAlbum | null;
  setPendingAlbum: (album: PendingAlbum | null) => void;
  logAlbum: (rating: number, review: string, listenedAt?: Date) => Promise<boolean>;
  quickLogAlbum: (album: PendingAlbum, rating: number) => Promise<string | null>;
  reListenMode: boolean;
  setReListenMode: (v: boolean) => void;
  updateReview: (id: string, rating: number, review: string) => Promise<boolean>;
  updateReListenReview: (id: string, rating: number, review: string) => Promise<boolean>;
  updateListenedDate: (albumId: string, targetListenedAt: string | null, newDate: Date) => Promise<boolean>;
  updateDuration: (id: string, durationMs: number) => void;
  updateDurations: (durations: Record<string, number>) => void;
  removeLoggedAlbum: (id: string) => void;
  /** Removes several albums, with their re-listens. False if any of them couldn't be. */
  removeLoggedAlbums: (ids: string[]) => Promise<boolean>;
  removeReListenEntry: (albumId: string, listenedAt: string) => Promise<void>;
  undoLastReListenEntry: (albumId: string) => Promise<void>;
  topAlbums: (TopAlbum | null)[];
  topSongs: (TopSong | null)[];
  topArtists: (TopArtist | null)[];
  addTopAlbum: (album: TopAlbum) => void;
  addTopAlbumAtSlot: (index: number, album: TopAlbum) => void;
  removeTopAlbum: (id: string) => void;
  reorderTopAlbums: (albums: (TopAlbum | null)[]) => void;
  addTopSong: (song: TopSong) => void;
  addTopSongAtSlot: (index: number, song: TopSong) => void;
  removeTopSong: (id: string) => void;
  reorderTopSongs: (songs: (TopSong | null)[]) => void;
  addTopArtist: (artist: TopArtist) => void;
  addTopArtistAtSlot: (index: number, artist: TopArtist) => void;
  removeTopArtist: (id: string) => void;
  reorderTopArtists: (artists: (TopArtist | null)[]) => void;
  wantToListen: WantToListenAlbum[];
  addToWantToListen: (album: WantToListenAlbum) => void;
  removeFromWantToListen: (id: string) => void;
  playlists: Playlist[];
  createPlaylist: (name: string, description?: string) => string;
  updatePlaylist: (id: string, name: string, description?: string) => void;
  /** False if it couldn't be deleted, and it's back in the list. */
  deletePlaylist: (id: string) => Promise<boolean>;
  addAlbumToPlaylist: (playlistId: string, albumId: string, album?: PlaylistAlbumMeta) => void;
  addAlbumsToPlaylist: (playlistId: string, albumIds: string[]) => void;
  removeAlbumFromPlaylist: (playlistId: string, albumId: string) => void;
  reorderPlaylistAlbums: (playlistId: string, albumIds: string[]) => void;
  isLoaded: boolean;
  isRemoteLoaded: boolean;
  /** The Top 5 lists were really read from the server, so empty means empty (isRemoteLoaded is also true after a failed read). */
  topFavouritesLoaded: boolean;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const TOP5_RETRY_MS = [2000, 5000, 15000, 30000, 60000];

function padTo5<T>(arr: (T | null)[]): (T | null)[] {
  const out = arr.slice(0, 5).map(x => x ?? null);
  while (out.length < 5) out.push(null);
  return out;
}

// ─── User-scoped storage keys ─────────────────────────────────────────────────
// Each account gets its own cache so switching accounts never bleeds data.

function sk(base: string, uid: string) {
  return `${base}_${uid}`;
}

const KEY = {
  LOGGED:       '@listend:loggedAlbums_v2',
  TOP_ALBUMS:   '@listend:topAlbums_v2',
  TOP_SONGS:    '@listend:topSongs_v2',
  TOP_ARTISTS:  '@listend:topArtists_v2',
  WANT:         '@listend:wantToListen_v2',
  PLAYLISTS:    '@listend:playlists_v2',
  // Album ids the last successful sync got back from user_albums, so the next
  // sync can tell "never saved" from "removed elsewhere" among local-only logs.
  SYNCED_IDS:   '@listend:syncedAlbumIds_v1',
};

const COVER_COLORS = [
  '#2d5a27', '#7a4a2e', '#1a3018', '#d4a017',
  '#7a3a1a', '#8b1a1a', '#1a5a5a', '#4a2818',
];

// ─── Context ──────────────────────────────────────────────────────────────────

const AlbumsContext = createContext<AlbumsContextType | null>(null);

export function AlbumsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();

  // Start empty — no INITIAL_ALBUMS seed (would show on every account)
  const [loggedAlbums, setLoggedAlbums] = useState<LoggedAlbum[]>([]);
  const [topAlbums,    setTopAlbums]    = useState<(TopAlbum | null)[]>(Array(5).fill(null));
  const [topSongs,     setTopSongs]     = useState<(TopSong | null)[]>(Array(5).fill(null));
  const [topArtists,   setTopArtists]   = useState<(TopArtist | null)[]>(Array(5).fill(null));
  const [wantToListen, setWantToListen] = useState<WantToListenAlbum[]>([]);
  const [playlists,    setPlaylists]    = useState<Playlist[]>([]);
  const reorderQueue = useRef<Promise<void>>(Promise.resolve());
  // Ids logged on this phone since launch. The startup sync must keep these
  // even when its fetch (started earlier) didn't return them yet.
  const loggedThisSession = useRef(new Set<string>());
  const [pendingAlbum,  setPendingAlbum]  = useState<PendingAlbum | null>(null);
  const [isLoaded,        setIsLoaded]        = useState(false);
  const [isRemoteLoaded,  setIsRemoteLoaded]  = useState(false);
  const [topFavouritesLoaded, setTopFavouritesLoaded] = useState(false);
  const [reListenMode,    setReListenMode]    = useState(false);

  // ── Load + sync whenever the signed-in user changes ───────────────────────
  // This single effect handles:
  //   1. Clearing stale state from the previous account
  //   2. Fast restore from user-scoped AsyncStorage cache
  //   3. Authoritative sync from Supabase (overwrites cache)
  useEffect(() => {
    // ── Step 1: Clear everything immediately ─────────────────────────────────
    setLoggedAlbums([]);
    setTopAlbums([]);
    setTopSongs([]);
    setTopArtists([]);
    setWantToListen([]);
    setPlaylists([]);
    setIsLoaded(false);
    setIsRemoteLoaded(false);
    setTopFavouritesLoaded(false);

    if (!user) {
      console.log('[AlbumsContext] no user — state cleared');
      setIsLoaded(true);
      return;
    }

    const uid = user.id;
    console.log('[AlbumsContext] loading all data for user:', uid);

    // Guard against race conditions if the user changes before async ops finish
    let cancelled = false;

    // Whether the local cache held real data before this sync — used below to
    // refuse to overwrite a populated list with an empty remote result (a
    // transient auth/RLS failure returns [] with no error, and that must not
    // wipe the user's library / picks).
    const cached = { logged: false, want: false, topAlbums: false, topSongs: false, topArtists: false };
    let cachedLogged: LoggedAlbum[] = [];
    let syncedIds: Set<string> | null = null;
    const nonEmptyArr = (s: string | null) => {
      if (s == null) return false;
      try { const v = JSON.parse(s); return Array.isArray(v) && v.some((x: any) => x != null); }
      catch { return false; }
    };

    (async () => {
      // ── Step 2: Fast restore from user-scoped AsyncStorage ─────────────────
      try {
        const [albumsStr, topAlbumsStr, topSongsStr, topArtistsStr, wantStr, playlistsStr, syncedStr] =
          await Promise.all([
            AsyncStorage.getItem(sk(KEY.LOGGED,     uid)),
            AsyncStorage.getItem(sk(KEY.TOP_ALBUMS,  uid)),
            AsyncStorage.getItem(sk(KEY.TOP_SONGS,   uid)),
            AsyncStorage.getItem(sk(KEY.TOP_ARTISTS, uid)),
            AsyncStorage.getItem(sk(KEY.WANT,        uid)),
            AsyncStorage.getItem(sk(KEY.PLAYLISTS,   uid)),
            AsyncStorage.getItem(sk(KEY.SYNCED_IDS,  uid)),
          ]);

        if (cancelled) return;

        cached.logged     = nonEmptyArr(albumsStr);
        cached.topAlbums  = nonEmptyArr(topAlbumsStr);
        cached.topSongs   = nonEmptyArr(topSongsStr);
        cached.topArtists = nonEmptyArr(topArtistsStr);
        cached.want       = nonEmptyArr(wantStr);

        if (albumsStr  !== null) {
          cachedLogged = JSON.parse(albumsStr);
          setLoggedAlbums(cachedLogged);
        }
        try { if (syncedStr !== null) syncedIds = new Set(JSON.parse(syncedStr)); } catch {}
        if (topAlbumsStr  !== null) setTopAlbums(padTo5(JSON.parse(topAlbumsStr)));
        if (topSongsStr   !== null) setTopSongs(padTo5(JSON.parse(topSongsStr)));
        if (topArtistsStr !== null) setTopArtists(padTo5(JSON.parse(topArtistsStr)));
        if (wantStr      !== null) setWantToListen(JSON.parse(wantStr));
        if (playlistsStr !== null) setPlaylists(JSON.parse(playlistsStr));
      } catch {
        // cache miss — no problem, Supabase will fill in below
      }

      setIsLoaded(true);

      // ── Step 3: Authoritative Supabase sync ──────────────────────────────────

      // 3a. Logged albums (+ latest re-listen rating per album). Paged — a
      // single select stops at 1000 rows, which cut heavy libraries short.
      // A failed page yields null, surfaced as albumErr so the cache is kept.
      const [albumRows, reListenRatingData] = await Promise.all([
        fetchAllRows<any>(
          (from, to) => supabase
            .from('user_albums')
            .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at, duration_ms, re_listen_count, is_relistened, genre_tags')
            .eq('user_id', uid)
            .not('listened_at', 'is', null)
            .order('listened_at', { ascending: false })
            .order('spotify_id')
            .range(from, to),
          20,
        ),
        fetchAllRows<any>(
          (from, to) => supabase
            .from('re_listens')
            .select('spotify_id, rating, review, listened_at')
            .eq('user_id', uid)
            .order('listened_at', { ascending: false })
            .order('spotify_id')
            .range(from, to),
          20,
        ),
      ]);
      const albumData = albumRows;
      const albumErr = albumRows === null ? { message: 'paged user_albums fetch failed' } : null;

      // Build maps: spotify_id → most recent re-listen rating / most recent re-listen review / latest date
      // Each map is filled independently so a missing review on the newest re-listen
      // still finds the most recent re-listen that DID have a review.
      const latestReListenRating = new Map<string, number>();
      const latestReListenReview = new Map<string, string>();
      const latestReListenDate   = new Map<string, string>();
      for (const r of (reListenRatingData ?? []) as any[]) {
        if (!latestReListenDate.has(r.spotify_id) && r.listened_at)
          latestReListenDate.set(r.spotify_id, r.listened_at);
        if (!latestReListenRating.has(r.spotify_id) && r.rating)
          latestReListenRating.set(r.spotify_id, r.rating);
        if (!latestReListenReview.has(r.spotify_id) && r.review)
          latestReListenReview.set(r.spotify_id, r.review);
      }

      if (!cancelled) {
        if (albumErr) {
          console.error('[AlbumsContext] user_albums sync error:', albumErr.message);
        } else if ((albumData ?? []).length === 0) {
          // Empty result with no error. Almost always a transient auth / RLS /
          // network failure — NOT "the user deleted all their albums". Never
          // overwrite a populated cache with []: doing so made whole libraries
          // vanish and stay vanished across restarts. Individual deletions are
          // handled by removeLoggedAlbum updating state directly.
          if (cached.logged) {
            console.warn('[AlbumsContext] user_albums returned 0 rows but cache had data — keeping cached library');
          } else {
            setLoggedAlbums([]);
            AsyncStorage.setItem(sk(KEY.LOGGED, uid), '[]').catch(() => {});
          }
        } else {
          const albums: LoggedAlbum[] = (albumData ?? []).map((row, i) => ({
            id:             row.spotify_id,
            title:          row.title         ?? '',
            artist:         row.artist        ?? '',
            year:           row.year          ?? 0,
            rating:         row.rating        ?? 0,
            review:         row.review        ?? undefined,
            dateLogged:     row.listened_at   ?? new Date().toISOString(),
            artworkUrl:     row.artwork_url   ?? undefined,
            coverColor:     COVER_COLORS[i % COVER_COLORS.length],
            durationMs:     row.duration_ms   ?? undefined,
            reListenCount:  row.re_listen_count ?? 0,
            isRelistened:   row.is_relistened   ?? false,
            lastRating:      row.is_relistened ? latestReListenRating.get(row.spotify_id) : undefined,
            lastReview:      row.is_relistened ? latestReListenReview.get(row.spotify_id) : undefined,
            lastListenedAt:  row.is_relistened ? latestReListenDate.get(row.spotify_id)   : undefined,
            genreTags:       row.genre_tags ?? [],
          }));
          // Merge: preserve local state that is newer than what the DB returned.
          // Two cases this guards against:
          //   1. Brand-new album logged while fetch was in-flight — not in DB yet,
          //      so it won't appear in `albums` at all (kept via localOnly).
          //   2. Re-logged album whose DB row still has an old listened_at — the
          //      fetch returns the stale date, which would drop it from thisYear.
          //      We keep the local dateLogged when it is more recent.
          const fetchedIds = new Set(albums.map(a => a.id));
          setLoggedAlbums(prev => {
            const prevMap = new Map(prev.map(a => [a.id, a]));
            // Preserve local-only albums (e.g. logged while this fetch was in
            // flight, not yet in the DB response). The empty-result case is
            // handled above, so `albums` always has rows here.
            // But not ones an earlier sync did return: those were removed or
            // moved to another id in the DB (another device, an admin merge,
            // an edition fix like Bleach or EUSEXUA). Kept, the old id stayed
            // on screen beside the new one.
            const localOnly = prev.filter(a =>
              !fetchedIds.has(a.id) &&
              (!syncedIds?.has(a.id) || loggedThisSession.current.has(a.id)));
            const merged = albums.map(a => {
              const local = prevMap.get(a.id);
              if (local && local.dateLogged > a.dateLogged) {
                return { ...a, dateLogged: local.dateLogged };
              }
              return a;
            });
            const result = [...localOnly, ...merged]
              .sort((a, b) => b.dateLogged.localeCompare(a.dateLogged));
            AsyncStorage.setItem(sk(KEY.LOGGED, uid), JSON.stringify(result)).catch(() => {});
            return result;
          });

          // Logs that are on this phone but have never been in the DB. Before
          // bd7744e a failed save still showed as logged, and nothing ever
          // retried it: the album counted on this phone only, until a later
          // re-log or reinstall made it look like the library lost one. Save
          // them now. Only ids no sync has ever returned. One that was in the
          // DB before and isn't now was removed elsewhere (another device, an
          // admin merge) and must not come back. Until a sync has recorded
          // what the DB held, nothing is re-saved.
          const unsaved = syncedIds
            ? [...new Map(cachedLogged
                .filter(a => !fetchedIds.has(a.id) && !syncedIds!.has(a.id))
                .map(a => [a.id, a] as const)).values()]
            : [];
          if (unsaved.length > 0) {
            console.warn('[AlbumsContext] re-saving', unsaved.length, 'logs that never reached the DB');
            supabase
              .from('user_albums')
              .upsert(unsaved.map(a => ({
                user_id:     uid,
                spotify_id:  a.id,
                title:       a.title,
                artist:      a.artist,
                artwork_url: a.artworkUrl ?? null,
                year:        a.year,
                rating:      a.rating,
                review:      a.review ?? null,
                listened_at: a.dateLogged,
              })), { onConflict: 'user_id,spotify_id', ignoreDuplicates: true })
              .then(({ error }) => {
                if (error) console.error('[AlbumsContext] re-save of local-only logs failed:', error.message);
              });
          }
          // Every id any sync has returned, not just this one's. Storing only
          // this sync's ids forgot an id the DB had just dropped, so the next
          // launch saw it as never saved and wrote it back: logs moved to
          // another album id came back on the old one (Bleach, EUSEXUA).
          AsyncStorage.setItem(
            sk(KEY.SYNCED_IDS, uid),
            JSON.stringify([...new Set([...(syncedIds ?? []), ...fetchedIds])]),
          ).catch(() => {});
        }
      }

      // 3a-backfill: fire genre-tag fetch for any album that has no tags yet
      if (!cancelled && albumData) {
        const missing = (albumData as any[]).filter(r => !r.genre_tags || r.genre_tags.length === 0);
        for (const row of missing) {
          const tagsUrl = `${API_URL}/album-tags?artist=${encodeURIComponent(row.artist ?? '')}&album=${encodeURIComponent(row.title ?? '')}&amId=${encodeURIComponent(row.spotify_id ?? '')}`;
          fetch(tagsUrl)
            .then(r => r.ok ? r.json() : null)
            .then(data => {
              const tags: string[] = data?.tags ?? [];
              if (tags.length === 0) return;
              supabase
                .from('user_albums')
                .update({ genre_tags: tags })
                .eq('user_id', uid)
                .eq('spotify_id', row.spotify_id)
                .then(({ error }) => { if (error) console.error('[AlbumsContext] backfill genre_tags error:', error.message); });
              setLoggedAlbums(prev => prev.map(a => a.id === row.spotify_id ? { ...a, genreTags: tags } : a));
            })
            .catch(() => {});
        }
      }

      // 3b. Playlists
      const { data: remotePlaylists, error: plErr } = await supabase
        .from('playlists')
        .select('id, name, description, created_at')
        .eq('user_id', uid)
        .order('created_at', { ascending: false });

      if (!cancelled) {
        if (plErr) {
          console.error('[AlbumsContext] playlists sync error:', plErr.message);
        } else if (remotePlaylists && remotePlaylists.length > 0) {
          const playlistIds = remotePlaylists.map((p: any) => p.id);
          // Paged: one select stops at PostgREST's 1000-row cap, and these rows
          // are summed over ALL the user's playlists. Ordered by position alone,
          // the cut dropped every playlist's tail — a user with 1161 rows saw
          // their 500-album playlist stop at ~387, and anything they added past
          // that vanished on the next launch (it was saved, just never loaded).
          // The full order key keeps pages stable when positions tie.
          const remoteAlbums = await fetchAllRows<any>(
            (from, to) => supabase
              .from('playlist_albums')
              .select('playlist_id, spotify_id, position')
              .in('playlist_id', playlistIds)
              .order('playlist_id')
              .order('position', { ascending: true })
              .order('added_at', { ascending: true })
              .order('spotify_id')
              .range(from, to),
            20,
          );

          if (remoteAlbums === null) {
            // Never write a failed read over the cache — keep the cached playlists.
            console.error('[AlbumsContext] playlist_albums sync failed — keeping cached playlists');
          } else if (!cancelled) {
            const synced: Playlist[] = remotePlaylists.map((p: any) => ({
              id:          p.id,
              name:        p.name,
              description: p.description ?? undefined,
              albumIds:    remoteAlbums
                .filter((a: any) => a.playlist_id === p.id)
                .map((a: any) => a.spotify_id),
              createdAt:   p.created_at,
            }));
            setPlaylists(synced);
            AsyncStorage.setItem(sk(KEY.PLAYLISTS, uid), JSON.stringify(synced)).catch(() => {});
          }
        } else {
          // No playlists — make sure state is empty
          if (!cancelled) setPlaylists([]);
        }
      }

      // 3c. Want to Listen. Paged like logged albums: a single select stops at
      // PostgREST's 1000-row cap, and the result is written over the cache, so
      // a list past 1000 silently lost its oldest entries on every launch.
      const wantData = await fetchAllRows<any>(
        (from, to) => supabase
          .from('want_to_listen')
          .select('spotify_id, title, artist, year, artwork_url, created_at')
          .eq('user_id', uid)
          .order('created_at', { ascending: false })
          .order('spotify_id')
          .range(from, to),
        20,
      );
      const wantErr = wantData === null ? { message: 'paged want_to_listen fetch failed' } : null;

      if (!cancelled) {
        if (wantErr) {
          console.error('[AlbumsContext] want_to_listen sync error:', wantErr.message);
        } else if ((wantData ?? []).length === 0) {
          // Same guard as logged albums — an empty result with no error is a
          // transient failure, not "the user cleared their whole list".
          if (cached.want) {
            console.warn('[AlbumsContext] want_to_listen returned 0 rows but cache had data — keeping cached list');
          } else {
            setWantToListen([]);
            AsyncStorage.setItem(sk(KEY.WANT, uid), '[]').catch(() => {});
          }
        } else {
          const want: WantToListenAlbum[] = (wantData ?? []).map((w: any) => ({
            id:         w.spotify_id,
            title:      w.title       ?? '',
            artist:     w.artist      ?? '',
            year:       w.year        ?? 0,
            artworkUrl: w.artwork_url ?? '',
            dateAdded:  w.created_at  ?? undefined,
          }));
          console.log('[AlbumsContext] want_to_listen loaded:', want.length, 'for user:', uid);
          setWantToListen(want);
          AsyncStorage.setItem(sk(KEY.WANT, uid), JSON.stringify(want)).catch(() => {});
        }
      }

      // 3d. Top Favourites from profiles JSONB columns
      const loadTop = async (): Promise<boolean> => {
        const { data: profData, error: profErr } = await supabase
          .from('profiles')
          .select('top_albums, top_songs, top_artists')
          .eq('id', uid)
          .single();
        if (cancelled) return true;
        // No row counts as failed too: every account gets one when it's made.
        if (profErr || !profData) {
          console.warn('[AlbumsContext] profiles top5 sync error:', profErr?.message);
          return false;
        }
        console.log('[Top5] loading for user:', uid, profData);
        // Don't let an empty/missing remote list overwrite populated local
        // picks — a transient profiles read returning blank top-5 columns used
        // to wipe them. Slot edits persist directly, so a real "cleared all
        // slots" is already reflected locally and in the cache.
        const syncTop = (remote: any, setter: (v: any) => void, cachedHad: boolean, key: string) => {
          if (!Array.isArray(remote)) return;
          const remoteHasAny = remote.some((x: any) => x != null);
          if (!remoteHasAny && cachedHad) {
            console.warn(`[AlbumsContext] ${key} returned empty but cache had data — keeping cached picks`);
            return;
          }
          setter(padTo5(remote));
          AsyncStorage.setItem(sk(key, uid), JSON.stringify(remote)).catch(() => {});
        };
        syncTop(profData.top_albums,  setTopAlbums,  cached.topAlbums,  KEY.TOP_ALBUMS);
        syncTop(profData.top_songs,   setTopSongs,   cached.topSongs,   KEY.TOP_SONGS);
        syncTop(profData.top_artists, setTopArtists, cached.topArtists, KEY.TOP_ARTISTS);
        setTopFavouritesLoaded(true);
        return true;
      };
      let topLoaded = await loadTop();
      if (cancelled) return;
      setIsRemoteLoaded(true);

      // Until it's read, the Top 5 can't be added to or saved, so keep asking.
      for (const wait of TOP5_RETRY_MS) {
        if (topLoaded) break;
        await new Promise(done => setTimeout(done, wait));
        if (cancelled) return;
        topLoaded = await loadTop();
      }
    })();

    return () => { cancelled = true; };
  }, [user?.id]);

  // ── Persist changes to user-scoped AsyncStorage ───────────────────────────
  // These run whenever a value changes AFTER the initial load.

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.LOGGED, user.id), JSON.stringify(loggedAlbums)).catch(() => {});
  }, [loggedAlbums, isLoaded, user?.id]);

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.TOP_ALBUMS, user.id), JSON.stringify(topAlbums)).catch(() => {});
  }, [topAlbums, isLoaded, user?.id]);

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.TOP_SONGS, user.id), JSON.stringify(topSongs)).catch(() => {});
  }, [topSongs, isLoaded, user?.id]);

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.TOP_ARTISTS, user.id), JSON.stringify(topArtists)).catch(() => {});
  }, [topArtists, isLoaded, user?.id]);

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.WANT, user.id), JSON.stringify(wantToListen)).catch(() => {});
  }, [wantToListen, isLoaded, user?.id]);

  useEffect(() => {
    if (!isLoaded || !user?.id) return;
    AsyncStorage.setItem(sk(KEY.PLAYLISTS, user.id), JSON.stringify(playlists)).catch(() => {});
  }, [playlists, isLoaded, user?.id]);

  // ── Actions ───────────────────────────────────────────────────────────────

  async function logAlbum(rating: number, review: string, listenedAt?: Date): Promise<boolean> {
    if (!pendingAlbum) return false;
    const pending = pendingAlbum;

    // Resolve to one canonical album (same id/title/artist/year regardless of
    // which list/screen this was logged from) before writing anything, so
    // ratings and reviews for "the same album" always land on one row
    // instead of being scattered across different catalog IDs.
    //
    // Re-listens skip this: pending.spotifyId is already the id the existing
    // user_albums row was logged/pinned under (it came straight off the
    // matched loggedAlbum in album-detail's handleReListenPressed). Re-running
    // resolution here can legitimately return a *different* id if the
    // server's canonical mapping for that title+artist has since changed
    // (an override added, or the cache backfilled after an earlier fallback) —
    // which would silently write the re_listens row and the user_albums
    // update against a spotify_id that no longer matches the original row.
    // My Listend / Re-listend / My Reviews all join back to loggedAlbums by
    // id and would then never see the re-listen, while Recent Activity (which
    // lists re_listens rows directly, no join) would still show it — exactly
    // the split symptom this guards against.
    const resolved = reListenMode
      ? { id: pending.spotifyId, title: pending.title, artist: pending.artist, year: pending.year, artworkUrl: pending.artworkUrl ?? '' }
      : await resolveCanonicalAlbum({
          id:         pending.spotifyId,
          title:      pending.title,
          artist:     pending.artist,
          year:       pending.year,
          artworkUrl: pending.artworkUrl,
        });

    if (reListenMode) {
      // Re-listen: insert new re_listens row, update user_albums rating+date+count
      const dateLogged = (listenedAt ?? new Date()).toISOString();
      const existingAlbum = loggedAlbums.find(a => a.id === resolved.id);
      const newCount = (existingAlbum?.reListenCount ?? 0) + 1;
      const prevAlbums = loggedAlbums;
      const prevWantToListen = wantToListen;

      // Update local state — preserve original dateLogged and rating; set lastRating/lastReview/lastListenedAt
      setLoggedAlbums(prev => prev.map(a =>
        a.id === resolved.id
          ? { ...a, lastRating: rating, lastReview: review.trim() || undefined, reListenCount: newCount, isRelistened: true, lastListenedAt: dateLogged }
          : a
      ));
      setWantToListen(prev => prev.filter(a => a.id !== resolved.id));

      if (user) {
        // Awaited (not fire-and-forget) so a failed write — RLS rejection,
        // network blip — rolls the optimistic update back and is reported to
        // the caller instead of silently looking like it worked and then
        // reverting on the next reload with zero indication anything went wrong.
        const { error: insertError } = await supabase.from('re_listens').insert({
          user_id:     user.id,
          spotify_id:  resolved.id,
          title:       resolved.title,
          artist:      resolved.artist,
          artwork_url: resolved.artworkUrl || null,
          year:        resolved.year,
          rating,
          review:      review.trim() || null,
          listened_at: dateLogged,
        });

        if (insertError) {
          console.error('[AlbumsContext] reListenAlbum error:', insertError.message);
          setLoggedAlbums(prevAlbums);
          setWantToListen(prevWantToListen);
          return false;
        }

        const { error: updateError } = await supabase.from('user_albums').update({
          re_listen_count: newCount,
          is_relistened:   true,
        }).eq('user_id', user.id).eq('spotify_id', resolved.id);

        if (updateError) {
          console.error('[AlbumsContext] reListenAlbum update error:', updateError.message);
          setLoggedAlbums(prevAlbums);
          setWantToListen(prevWantToListen);
          return false;
        }

        notifyFriendActivity(resolved.id, 'relisten');
      }

      setPendingAlbum(null);
      setReListenMode(false);
      return true;
    }

    const savedId = await saveNewLog(resolved, rating, review, listenedAt);
    if (!savedId) return false;
    setPendingAlbum(null);
    return true;
  }

  // One tap on the first-albums grid: log without going through pendingAlbum
  // or the log screen. Returns the canonical id it was saved under (it can
  // differ from album.spotifyId), or null if the save failed.
  async function quickLogAlbum(album: PendingAlbum, rating: number): Promise<string | null> {
    const resolved = await resolveCanonicalAlbum({
      id:         album.spotifyId,
      title:      album.title,
      artist:     album.artist,
      year:       album.year,
      artworkUrl: album.artworkUrl,
    });
    // The id can resolve to an album they've already logged: a blank new log
    // would replace its rating and review.
    if (loggedAlbums.some(a => a.id === resolved.id)) return resolved.id;
    return saveNewLog(resolved, rating, '');
  }

  // Writes a first-time log for an already-resolved album. Returns its id, or
  // null when the write failed (the optimistic entry is rolled back).
  async function saveNewLog(
    resolved: { id: string; title: string; artist: string; year: number; artworkUrl: string },
    rating: number,
    review: string,
    listenedAt?: Date,
  ): Promise<string | null> {
    const dateLogged = (listenedAt ?? new Date()).toISOString();
    const colorIndex = loggedAlbums.length % COVER_COLORS.length;

    const newAlbum: LoggedAlbum = {
      id:         resolved.id,
      title:      resolved.title,
      artist:     resolved.artist,
      year:       resolved.year,
      rating,
      review:     review.trim() || undefined,
      dateLogged,
      artworkUrl: resolved.artworkUrl || undefined,
      coverColor: COVER_COLORS[colorIndex],
    };

    // Replace, never duplicate: an entry already here for this id (say a
    // phone-only copy from a save that failed long ago) was counted twice
    // until the next launch's sync collapsed it, which looked like a loss.
    const replaced = loggedAlbums.find(a => a.id === newAlbum.id);
    setLoggedAlbums((prev) => [newAlbum, ...prev.filter(a => a.id !== newAlbum.id)]);
    loggedThisSession.current.add(newAlbum.id);

    if (user) {
      // Awaited, like the re-listen path above. This used to be fire-and-forget
      // and always returned true, so a failed write (expired session, network
      // blip) looked logged, but the row never reached the DB. The sync merge
      // then kept it alive as "local-only" on that device only. A new phone or
      // a reinstall showed the real DB library, and those albums were gone.
      const { error: upsertError } = await supabase
        .from('user_albums')
        .upsert({
          user_id:     user.id,
          spotify_id:  newAlbum.id,
          title:       newAlbum.title,
          artist:      newAlbum.artist,
          artwork_url: newAlbum.artworkUrl ?? null,
          year:        newAlbum.year,
          rating:      newAlbum.rating,
          review:      newAlbum.review ?? null,
          listened_at: dateLogged,
        }, { onConflict: 'user_id,spotify_id' });

      if (upsertError) {
        console.error('[AlbumsContext] logAlbum upsert error:', upsertError.message);
        // By identity, not by id: a sync may have landed meanwhile, and an
        // already-logged album must keep its own entry.
        setLoggedAlbums(prev => replaced
          ? prev.map(a => (a === newAlbum ? replaced : a))
          : prev.filter(a => a !== newAlbum));
        return null;
      }
    }

    // Only now that the log is saved: clearing these earlier closed the log
    // screen and dropped the album from Want to Listen even when the save failed.
    setWantToListen((prev) => prev.filter((a) => a.id !== newAlbum.id));

    if (user) {
      // Save the runtime now — otherwise duration_ms stays null until the
      // album page is opened, and Listening Hours undercount.
      fetchAlbumDurations([newAlbum.id])
        .then(found => {
          const ms = found[newAlbum.id];
          if (ms) updateDuration(newAlbum.id, ms);
        })
        .catch(() => {});

      notifyFriendActivity(newAlbum.id, 'log');

      supabase
        .from('want_to_listen')
        .delete()
        .match({ user_id: user.id, spotify_id: newAlbum.id })
        .then(({ error }) => {
          if (error) console.error('[AlbumsContext] logAlbum want_to_listen removal error:', error.message);
        });

      // Fetch genre tags fire-and-forget — stored for stats, not blocking UX
      const tagsUrl = `${API_URL}/album-tags?artist=${encodeURIComponent(newAlbum.artist)}&album=${encodeURIComponent(newAlbum.title)}&amId=${encodeURIComponent(newAlbum.id)}`;
      fetch(tagsUrl)
        .then(r => r.ok ? r.json() : null)
        .then(data => {
          const tags: string[] = data?.tags ?? [];
          if (tags.length === 0) return;
          supabase
            .from('user_albums')
            .update({ genre_tags: tags })
            .eq('user_id', user.id)
            .eq('spotify_id', newAlbum.id)
            .then(({ error }) => { if (error) console.error('[AlbumsContext] genre_tags update error:', error.message); });
          setLoggedAlbums(prev => prev.map(a => a.id === newAlbum.id ? { ...a, genreTags: tags } : a));
        })
        .catch(() => {});
    }
    return newAlbum.id;
  }

  // Returns whether the write actually persisted — a silently-failed
  // background write (bad network, etc.) previously left the local optimistic
  // state looking saved, only for the next full reload to revert it back to
  // whatever's really in the DB with zero indication anything went wrong.
  async function updateReview(id: string, rating: number, review: string): Promise<boolean> {
    const prevAlbums = loggedAlbums;
    const before = loggedAlbums.find(a => a.id === id);
    setLoggedAlbums((prev) =>
      prev.map((a) =>
        a.id === id ? { ...a, rating, review: review.trim() || undefined } : a
      )
    );

    if (!user) return true;

    const { error } = await supabase
      .from('user_albums')
      .update({ rating, review: review.trim() || null })
      .match({ user_id: user.id, spotify_id: id });

    if (error) {
      console.error('[AlbumsContext] updateReview error:', error.message);
      setLoggedAlbums(prevAlbums);
      return false;
    }
    // Only a first rating or first review is news to friends — not typo fixes.
    const firstRating = !(before?.rating) && rating > 0;
    const firstReview = !before?.review && !!review.trim();
    if (firstRating || firstReview) notifyFriendActivity(id, 'update');
    return true;
  }

  async function updateReListenReview(id: string, rating: number, review: string): Promise<boolean> {
    const trimmedReview = review.trim() || null;
    const prevAlbums = loggedAlbums;

    // Optimistic local update so My Listend and Re-listend tab reflect immediately
    setLoggedAlbums(prev => prev.map(a =>
      a.id === id ? { ...a, lastRating: rating, lastReview: trimmedReview ?? undefined } : a
    ));

    if (!user) return true;

    // Use the server endpoint (service-role key) so the update bypasses RLS.
    const { data: { session } } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) {
      setLoggedAlbums(prevAlbums);
      return false;
    }

    try {
      const r = await fetch(`${API_URL}/api/re-listens`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body:    JSON.stringify({ spotify_id: id, rating, review: trimmedReview }),
      });
      if (!r.ok) {
        const e = await r.json().catch(() => null);
        console.error('[AlbumsContext] updateReListenReview server error:', e);
        setLoggedAlbums(prevAlbums);
        return false;
      }
      return true;
    } catch (e) {
      console.error('[AlbumsContext] updateReListenReview fetch error:', e);
      setLoggedAlbums(prevAlbums);
      return false;
    }
  }


  // Retargets when an album was listened to. targetListenedAt === null edits the
  // original user_albums row; otherwise it's the exact re_listens.listened_at value
  // identifying which re-listen entry to move (same exact-match pattern as
  // removeReListenEntry/undoLastReListenEntry below).
  async function updateListenedDate(albumId: string, targetListenedAt: string | null, newDate: Date): Promise<boolean> {
    if (!user) return false;
    const newIso = newDate.toISOString();
    const prevAlbums = loggedAlbums;

    if (targetListenedAt === null) {
      setLoggedAlbums(prev => prev.map(a => a.id === albumId ? { ...a, dateLogged: newIso } : a));

      const { error } = await supabase
        .from('user_albums')
        .update({ listened_at: newIso })
        .match({ user_id: user.id, spotify_id: albumId });

      if (error) {
        console.error('[AlbumsContext] updateListenedDate error:', error.message);
        setLoggedAlbums(prevAlbums);
        return false;
      }
      return true;
    }

    const { error } = await supabase
      .from('re_listens')
      .update({ listened_at: newIso })
      .match({ user_id: user.id, spotify_id: albumId, listened_at: targetListenedAt });

    if (error) {
      console.error('[AlbumsContext] updateListenedDate (re-listen) error:', error.message);
      return false;
    }

    // The edited re-listen may no longer be the most recent one — recompute
    // which listen is "latest" so lastRating/lastReview/lastListenedAt stay accurate.
    const { data: remaining } = await supabase
      .from('re_listens')
      .select('rating, review, listened_at')
      .eq('user_id', user.id)
      .eq('spotify_id', albumId)
      .order('listened_at', { ascending: false });

    const newLatest = remaining?.[0];
    setLoggedAlbums(prev => prev.map(a => a.id === albumId ? {
      ...a,
      lastRating:     newLatest?.rating ?? a.lastRating,
      lastReview:     newLatest?.review ?? undefined,
      lastListenedAt: newLatest?.listened_at ?? a.lastListenedAt,
    } : a));

    return true;
  }

  function updateDuration(id: string, durationMs: number) {
    setLoggedAlbums((prev) =>
      prev.map((a) => (a.id === id ? { ...a, durationMs } : a))
    );
    setWantToListen((prev) =>
      prev.map((a) => (a.id === id ? { ...a, durationMs } : a))
    );

    if (user) {
      supabase
        .from('user_albums')
        .update({ duration_ms: durationMs })
        .match({ user_id: user.id, spotify_id: id })
        .then(({ error }) => {
          if (error) console.warn('[AlbumsContext] updateDuration error:', error.message);
        });
    }
  }

  // Bulk version, for the library screens that hydrate a whole grid's durations
  // at once. Calling updateDuration in a loop over a 900-album library queued
  // 900 renders and 900 UPDATEs; this applies them in one pass and writes them
  // back a few at a time in the background.
  function updateDurations(durations: Record<string, number>) {
    const ids = Object.keys(durations);
    if (ids.length === 0) return;

    function apply<T extends { id: string; durationMs?: number }>(list: T[]): T[] {
      return list.map((a) => (durations[a.id] ? { ...a, durationMs: durations[a.id] } : a));
    }
    setLoggedAlbums(apply);
    setWantToListen(apply);

    if (!user) return;
    (async () => {
      const WRITE_CHUNK = 20;
      for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
        await Promise.all(ids.slice(i, i + WRITE_CHUNK).map((id) =>
          supabase
            .from('user_albums')
            .update({ duration_ms: durations[id] })
            .match({ user_id: user.id, spotify_id: id })
            .then(({ error }) => {
              if (error) console.warn('[AlbumsContext] updateDurations error:', error.message);
            })
        ));
      }
    })();
  }

  function addTopAlbum(album: TopAlbum) {
    setTopAlbums((prev) => {
      if (prev.some(a => a?.id === album.id)) return prev;
      const next = [...prev];
      const slot = next.findIndex(a => a === null);
      if (slot === -1) return prev;
      next[slot] = album;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_albums: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopAlbum error:', error.message); });
      return next;
    });
  }

  function addTopAlbumAtSlot(index: number, album: TopAlbum) {
    setTopAlbums((prev) => {
      if (prev.some(a => a?.id === album.id)) return prev;
      const next = [...prev];
      next[index] = album;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_albums: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopAlbumAtSlot error:', error.message); });
      return next;
    });
  }

  function removeTopAlbum(id: string) {
    setTopAlbums((prev) => {
      const next = prev.map(a => (a?.id === id ? null : a));
      if (user) supabase.from('profiles').upsert({ id: user.id, top_albums: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] removeTopAlbum error:', error.message); });
      return next;
    });
  }

  function addTopSong(song: TopSong) {
    setTopSongs((prev) => {
      if (prev.some(s => s?.id === song.id)) return prev;
      const next = [...prev];
      const slot = next.findIndex(s => s === null);
      if (slot === -1) return prev;
      next[slot] = song;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_songs: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopSong error:', error.message); });
      return next;
    });
  }

  function addTopSongAtSlot(index: number, song: TopSong) {
    setTopSongs((prev) => {
      if (prev.some(s => s?.id === song.id)) return prev;
      const next = [...prev];
      next[index] = song;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_songs: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopSongAtSlot error:', error.message); });
      return next;
    });
  }

  function removeTopSong(id: string) {
    setTopSongs((prev) => {
      const next = prev.map(s => (s?.id === id ? null : s));
      if (user) supabase.from('profiles').upsert({ id: user.id, top_songs: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] removeTopSong error:', error.message); });
      return next;
    });
  }

  function addTopArtist(artist: TopArtist) {
    setTopArtists((prev) => {
      if (prev.some(a => a?.id === artist.id)) return prev;
      const next = [...prev];
      const slot = next.findIndex(a => a === null);
      if (slot === -1) return prev;
      next[slot] = artist;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_artists: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopArtist error:', error.message); });
      return next;
    });
  }

  function addTopArtistAtSlot(index: number, artist: TopArtist) {
    setTopArtists((prev) => {
      if (prev.some(a => a?.id === artist.id)) return prev;
      const next = [...prev];
      next[index] = artist;
      if (user) supabase.from('profiles').upsert({ id: user.id, top_artists: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] addTopArtistAtSlot error:', error.message); });
      return next;
    });
  }

  function removeTopArtist(id: string) {
    setTopArtists((prev) => {
      const next = prev.map(a => (a?.id === id ? null : a));
      if (user) supabase.from('profiles').upsert({ id: user.id, top_artists: next }, { onConflict: 'id' }).then(({ error }) => { if (error) console.error('[AlbumsContext] removeTopArtist error:', error.message); });
      return next;
    });
  }

  function reorderTopAlbums(albums: (TopAlbum | null)[]) {
    const ordered = padTo5(albums);
    setTopAlbums(ordered);
    if (user) {
      supabase.from('profiles').upsert({ id: user.id, top_albums: ordered }, { onConflict: 'id' })
        .then(({ error }) => { if (error) console.error('[AlbumsContext] reorderTopAlbums error:', error.message); });
    }
  }

  function reorderTopSongs(songs: (TopSong | null)[]) {
    const ordered = padTo5(songs);
    setTopSongs(ordered);
    if (user) {
      supabase.from('profiles').upsert({ id: user.id, top_songs: ordered }, { onConflict: 'id' })
        .then(({ error }) => { if (error) console.error('[AlbumsContext] reorderTopSongs error:', error.message); });
    }
  }

  function reorderTopArtists(artists: (TopArtist | null)[]) {
    const ordered = padTo5(artists);
    setTopArtists(ordered);
    if (user) {
      supabase.from('profiles').upsert({ id: user.id, top_artists: ordered }, { onConflict: 'id' })
        .then(({ error }) => { if (error) console.error('[AlbumsContext] reorderTopArtists error:', error.message); });
    }
  }

  function addToWantToListen(album: WantToListenAlbum) {
    const dateAdded = new Date().toISOString();
    setWantToListen((prev) => {
      if (prev.find((a) => a.id === album.id)) return prev;
      return [{ ...album, dateAdded }, ...prev];
    });

    // Confirm the auth user is present before attempting any DB write.
    if (!user) {
      console.warn('[WantToListen] addToWantToListen called with no authenticated user — skipping insert');
      return;
    }

    const payload = {
      // id is omitted — Supabase generates it via gen_random_uuid()
      spotify_id:  album.id,
      user_id:     user.id,
      title:       album.title,
      artist:      album.artist,
      year:        album.year,
      artwork_url: album.artworkUrl || null,
      created_at:  dateAdded,
    };

    console.log('[WantToListen] inserting:', JSON.stringify(payload));

    supabase
      .from('want_to_listen')
      .insert(payload)
      .select()               // returns the inserted row — proves it landed in the DB
      .then(({ data, error }) => {
        if (error) {
          // Log every error including 23505 (duplicate) so nothing is swallowed silently.
          console.error('[WantToListen] insert error — code:', error.code, 'message:', error.message, 'details:', error.details, 'hint:', error.hint);
        } else {
          console.log('[WantToListen] insert result:', JSON.stringify(data));
        }
      });
  }

  function removeLoggedAlbum(id: string) {
    removeLoggedAlbums([id]);
  }

  async function removeLoggedAlbums(ids: string[]): Promise<boolean> {
    if (!user) {
      setLoggedAlbums((prev) => prev.filter((a) => !ids.includes(a.id)));
      return true;
    }
    let allGone = true;
    // In batches, so a long list of ids still fits in one web address.
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const gone = loggedAlbums.filter((a) => batch.includes(a.id));
      setLoggedAlbums((prev) => prev.filter((a) => !batch.includes(a.id)));
      // Re-listens first, or they'd be left behind and come back if the album
      // is ever logged again.
      const { error: rlError } = await supabase
        .from('re_listens')
        .delete()
        .eq('user_id', user.id)
        .in('spotify_id', batch);
      const { error } = rlError ? { error: rlError } : await supabase
        .from('user_albums')
        .delete()
        .eq('user_id', user.id)
        .in('spotify_id', batch);
      if (error) {
        console.error('[AlbumsContext] removeLoggedAlbums error:', error.message);
        allGone = false;
        setLoggedAlbums((prev) => [...gone, ...prev].sort((a, b) => b.dateLogged.localeCompare(a.dateLogged)));
      }
    }
    return allGone;
  }

  async function removeReListenEntry(albumId: string, listenedAt: string) {
    if (!user) return;

    await supabase
      .from('re_listens')
      .delete()
      .eq('user_id', user.id)
      .eq('spotify_id', albumId)
      .eq('listened_at', listenedAt);

    // Fetch remaining re-listens to get new count and new latest rating/review
    const { data: remaining } = await supabase
      .from('re_listens')
      .select('rating, review')
      .eq('user_id', user.id)
      .eq('spotify_id', albumId)
      .order('listened_at', { ascending: false });

    const newCount = (remaining ?? []).length;
    const newLast  = remaining?.[0];

    await supabase
      .from('user_albums')
      .update({ re_listen_count: newCount, is_relistened: newCount > 0 })
      .eq('user_id', user.id)
      .eq('spotify_id', albumId);

    setLoggedAlbums(prev => prev.map(a => {
      if (a.id !== albumId) return a;
      return {
        ...a,
        reListenCount: newCount,
        isRelistened:  newCount > 0,
        lastRating:    newCount > 0 ? (newLast?.rating ?? undefined) : undefined,
        lastReview:    newCount > 0 ? (newLast?.review ?? undefined) : undefined,
      };
    }));
  }

  async function undoLastReListenEntry(albumId: string) {
    if (!user) return;

    // Fetch all re-listens newest-first so we know which to delete and what the new latest is
    const { data: all } = await supabase
      .from('re_listens')
      .select('rating, review, listened_at')
      .eq('user_id', user.id)
      .eq('spotify_id', albumId)
      .order('listened_at', { ascending: false });

    if (!all || all.length === 0) return;

    const latest = all[0];

    await supabase
      .from('re_listens')
      .delete()
      .eq('user_id', user.id)
      .eq('spotify_id', albumId)
      .eq('listened_at', latest.listened_at);

    const newCount = all.length - 1;
    const newLast  = all[1]; // second-most-recent becomes the new latest (undefined if none)

    await supabase
      .from('user_albums')
      .update({ re_listen_count: newCount, is_relistened: newCount > 0 })
      .eq('user_id', user.id)
      .eq('spotify_id', albumId);

    setLoggedAlbums(prev => prev.map(a => {
      if (a.id !== albumId) return a;
      return {
        ...a,
        reListenCount: newCount,
        isRelistened:  newCount > 0,
        lastRating:    newCount > 0 ? (newLast?.rating ?? undefined) : undefined,
        lastReview:    newCount > 0 ? (newLast?.review ?? undefined) : undefined,
      };
    }));
  }


  function removeFromWantToListen(id: string) {
    setWantToListen((prev) => prev.filter((a) => a.id !== id));

    if (user) {
      supabase
        .from('want_to_listen')
        .delete()
        .match({ spotify_id: id, user_id: user.id })
        .then(({ error }) => {
          if (error) console.error('[AlbumsContext] removeFromWantToListen error:', error.message);
        });
    }
  }

  function createPlaylist(name: string, description?: string): string {
    const id = uuidv4();
    const createdAt = new Date().toISOString();
    const newPlaylist: Playlist = {
      id,
      name: name.trim(),
      description: description?.trim() || undefined,
      albumIds: [],
      createdAt,
    };
    setPlaylists((prev) => [newPlaylist, ...prev]);

    if (user) {
      supabase
        .from('playlists')
        .insert({ id, user_id: user.id, name: newPlaylist.name, description: newPlaylist.description ?? null, created_at: createdAt })
        .then(({ error }) => { if (error) console.error('[AlbumsContext] createPlaylist error:', error.message); });
    }

    return id;
  }

  function updatePlaylist(id: string, name: string, description?: string) {
    const next = { name: name.trim(), description: description?.trim() || undefined };
    if (!next.name) return;
    setPlaylists((prev) => prev.map((p) => (p.id === id ? { ...p, ...next } : p)));

    if (user) {
      supabase
        .from('playlists')
        .update({ name: next.name, description: next.description ?? null })
        .eq('id', id)
        .select('id')
        .then(({ data, error }) => {
          // RLS turns a disallowed UPDATE into zero rows, not an error.
          if (error) console.error('[AlbumsContext] updatePlaylist error:', error.message);
          else if (!data?.length) console.error('[AlbumsContext] updatePlaylist: no row updated for', id);
        });
    }
  }

  async function deletePlaylist(id: string): Promise<boolean> {
    const at = playlists.findIndex((p) => p.id === id);
    const removed = playlists[at];
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
    if (!user) return true;
    const { error } = await supabase.from('playlists').delete().eq('id', id);
    if (error) {
      console.error('[AlbumsContext] deletePlaylist error:', error.message);
      if (removed) setPlaylists((prev) => (prev.some((p) => p.id === id) ? prev : [...prev.slice(0, at), removed, ...prev.slice(at)]));
      return false;
    }
    return true;
  }

  function addAlbumToPlaylist(playlistId: string, albumId: string, album?: PlaylistAlbumMeta) {
    if (!albumId) return;
    // Write the catalog row first so the album is resolvable by the time the
    // playlist row exists.
    const catalogWrite = user && album ? saveAlbumCatalogRow(user.id, albumId, album) : Promise.resolve();
    setPlaylists((prev) =>
      prev.map((p) => {
        if (p.id !== playlistId || p.albumIds.includes(albumId)) return p;
        const updated = { ...p, albumIds: [...p.albumIds, albumId] };

        if (user) {
          catalogWrite
            .then(() => nextPlaylistPosition('playlist_albums', playlistId, p.albumIds.length))
            .then((position) => supabase
              .from('playlist_albums')
              .upsert(
                { playlist_id: playlistId, spotify_id: albumId, position },
                { onConflict: 'playlist_id,spotify_id' }
              ))
            .then(({ error }) => { if (error) console.error('[AlbumsContext] addAlbumToPlaylist error:', error.message); });
        }

        return updated;
      })
    );
  }

  function addAlbumsToPlaylist(playlistId: string, albumIds: string[]) {
    const playlist = playlists.find((p) => p.id === playlistId);
    if (!playlist) return;
    const toAdd = [...new Set(albumIds)].filter((id) => !playlist.albumIds.includes(id));
    if (toAdd.length === 0) return;

    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, albumIds: [...p.albumIds, ...toAdd.filter((id) => !p.albumIds.includes(id))] }
          : p
      )
    );

    if (user) {
      nextPlaylistPosition('playlist_albums', playlistId, playlist.albumIds.length)
        .then((start) => supabase
          .from('playlist_albums')
          .upsert(
            toAdd.map((spotify_id, i) => ({ playlist_id: playlistId, spotify_id, position: start + i })),
            { onConflict: 'playlist_id,spotify_id' }
          ))
        .then(({ error }) => { if (error) console.error('[AlbumsContext] addAlbumsToPlaylist error:', error.message); });
    }
  }

  // Persists the whole order: every row is rewritten with its new index.
  function reorderPlaylistAlbums(playlistId: string, albumIds: string[]) {
    setPlaylists((prev) =>
      prev.map((p) => (p.id === playlistId ? { ...p, albumIds } : p))
    );

    if (user && albumIds.length > 0) {
      const rows = albumIds.map((spotify_id, position) => ({ playlist_id: playlistId, spotify_id, position }));
      // Queued so quick successive drags can't interleave their writes.
      reorderQueue.current = reorderQueue.current.then(async () => {
        const { error } = await supabase
          .from('playlist_albums')
          .upsert(rows, { onConflict: 'playlist_id,spotify_id' });
        if (!error) return;
        // 42501 = RLS refused the UPDATE half of the upsert. Until
        // supabase/add-playlist-albums-update-policy.sql is applied, rewrite the
        // rows with the delete + insert the existing policies allow.
        if (error.code !== '42501') {
          console.error('[AlbumsContext] reorderPlaylistAlbums error:', error.message);
          return;
        }
        const { error: delErr } = await supabase
          .from('playlist_albums')
          .delete()
          .eq('playlist_id', playlistId)
          .in('spotify_id', albumIds);
        if (delErr) { console.error('[AlbumsContext] reorderPlaylistAlbums delete error:', delErr.message); return; }
        const { error: insErr } = await supabase.from('playlist_albums').insert(rows);
        if (insErr) console.error('[AlbumsContext] reorderPlaylistAlbums insert error:', insErr.message);
      });
    }
  }

  function removeAlbumFromPlaylist(playlistId: string, albumId: string) {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id === playlistId
          ? { ...p, albumIds: p.albumIds.filter((id) => id !== albumId) }
          : p
      )
    );

    if (user) {
      // Behind any reorder still saving, which would put the album back.
      reorderQueue.current = reorderQueue.current.then(async () => {
        const { error } = await supabase
          .from('playlist_albums')
          .delete()
          .match({ playlist_id: playlistId, spotify_id: albumId });
        if (error) console.error('[AlbumsContext] removeAlbumFromPlaylist error:', error.message);
      });
    }
  }

  return (
    <AlbumsContext.Provider value={{
      loggedAlbums, pendingAlbum, setPendingAlbum, logAlbum, quickLogAlbum, reListenMode, setReListenMode, updateReview, updateReListenReview, updateListenedDate, updateDuration, updateDurations, removeLoggedAlbum, removeLoggedAlbums, removeReListenEntry, undoLastReListenEntry,
      topAlbums, topSongs, topArtists,
      addTopAlbum, addTopAlbumAtSlot, removeTopAlbum, reorderTopAlbums,
      addTopSong, addTopSongAtSlot, removeTopSong, reorderTopSongs,
      addTopArtist, addTopArtistAtSlot, removeTopArtist, reorderTopArtists,
      wantToListen, addToWantToListen, removeFromWantToListen,
      playlists, createPlaylist, updatePlaylist, deletePlaylist, addAlbumToPlaylist, addAlbumsToPlaylist, removeAlbumFromPlaylist, reorderPlaylistAlbums,
      isLoaded, isRemoteLoaded, topFavouritesLoaded,
    }}>
      {children}
    </AlbumsContext.Provider>
  );
}

export function useAlbums() {
  const ctx = useContext(AlbumsContext);
  if (!ctx) throw new Error('useAlbums must be used within AlbumsProvider');
  return ctx;
}
