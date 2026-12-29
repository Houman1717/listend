// What your friends have been up to, for Home's Friends Recent Activity and the
// full list behind it.

import { supabase } from '@/lib/supabase';
import { fetchPlaylistCovers } from '@/lib/playlistArtwork';
import { SONG_PLAYLIST_LIKE_PREFIX, fetchSongPlaylistsByIds, isSongPlaylistLikeId, songPlaylistCovers } from '@/lib/songPlaylists';
import { SONG_REVIEW_COLUMNS, SONG_RE_LISTEN_COLUMNS, rowToSongReListen, rowToSongReview, type SongReview } from '@/lib/songReviews';
import { handleOrName } from '@/lib/userHandle';

export type FriendProfile = { id: string; username: string | null; handle: string; avatarUrl: string | null; isPro: boolean };

export type FriendActivityItem =
  | { kind: 'top5';            key: string; friend: FriendProfile; category: string; itemId: string; itemName: string; itemArtist: string | null; itemImageUrl: string | null; position: number; dateMs: number; dateLabel: string }
  /** Several changes to one of their Top 5s in a day, in Top 5 order. */
  | { kind: 'top5Update';      key: string; friend: FriendProfile; category: string; changes: Top5Change[]; dateMs: number; dateLabel: string }
  | { kind: 'likedArtist';     key: string; friend: FriendProfile; artistId: string; name: string; artworkUrl: string | null; dateMs: number; dateLabel: string }
  | { kind: 'likedPlaylist';   key: string; friend: FriendProfile; targetId: string; ownerId: string | null; ownerHandle: string | null; name: string; count: string | null; artworkUrls: string[]; dateMs: number; dateLabel: string }
  | { kind: 'createdPlaylist'; key: string; friend: FriendProfile; playlistId: string; isSongPlaylist: boolean; name: string; count: string | null; artworkUrls: string[]; dateMs: number; dateLabel: string }
  | { kind: 'wantToListen';    key: string; friend: FriendProfile; albumId: string; title: string; artist: string; artworkUrl: string | null; dateMs: number; dateLabel: string }
  /** Songs they wrote about, one card per album per day. */
  | { kind: 'songReview';      key: string; friend: FriendProfile; songs: SongReview[]; dateMs: number; dateLabel: string }
  | { kind: 'flippedRecord';   key: string; friend: FriendProfile; poolId: string | null; year: number | null; albumTitle: string; albumArtist: string; artworkUrl: string | null; dateMs: number; dateLabel: string };

export type Top5Change = Extract<FriendActivityItem, { kind: 'top5' }>;

/** "24 albums"; null when empty, so the card just leaves the line out. */
function playlistCount(n: number | null | undefined, noun: 'album' | 'song'): string | null {
  return n ? `${n} ${noun}${n === 1 ? '' : 's'}` : null;
}

function faDateLabel(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

type ProfileRow = { id: string; username: string | null; display_name: string | null; avatar_url: string | null; is_pro: boolean | null };

/** The people in a friends feed (supabase/add-friends-feeds.sql), by id. */
export function friendProfiles(rows: ProfileRow[] | null | undefined): Map<string, FriendProfile> {
  return new Map((rows ?? []).map(p => [p.id, { id: p.id, username: p.username, handle: handleOrName(p.username, p.display_name, p.id), avatarUrl: p.avatar_url, isPro: !!p.is_pro }]));
}

export async function fetchFriendsActivity(uid: string): Promise<FriendActivityItem[]> {
  if (!uid) return [];
  // The database works out who the friends are: sending hundreds of ids makes
  // an address too long to accept.
  const { data: feed, error } = await supabase.rpc('friends_recent_activity');
  // Thrown, not empty: a dropped connection isn't "no friends", and the caller
  // keeps what it's showing.
  if (error || !feed) throw error ?? new Error('no friends feed');
  const profileMap = friendProfiles(feed.profiles);
  const items: FriendActivityItem[] = [];

  // Setting up a Top 5 saves a row for every pick and every shuffle. One friend's
  // day of that is one update, showing where things ended up (rows are newest first).
  const top5Days = new Map<string, Top5Change[]>();
  for (const r of (feed.top5 ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    const day = `t5-${r.user_id}-${r.category}-${faDateLabel(r.changed_at)}`;
    const changes = top5Days.get(day) ?? [];
    top5Days.set(day, changes);
    if (changes.some(x => x.position === r.position || x.itemId === r.item_id)) continue;
    changes.push({ kind: 'top5', key: `top5-${r.id}`, friend, category: r.category, itemId: r.item_id, itemName: r.item_name, itemArtist: r.item_artist ?? null, itemImageUrl: r.item_image_url ?? null, position: r.position, dateMs: new Date(r.changed_at).getTime(), dateLabel: faDateLabel(r.changed_at) });
  }
  for (const [key, changes] of top5Days) {
    const [{ friend, category, dateMs, dateLabel }] = changes;
    if (changes.length === 1) items.push(changes[0]);
    else items.push({ kind: 'top5Update', key, friend, category, changes: changes.sort((a, b) => a.position - b.position), dateMs, dateLabel });
  }

  for (const r of (feed.likedArtists ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'likedArtist', key: `la-${r.user_id}-${r.artist_id}`, friend, artistId: r.artist_id, name: r.name ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  // Names and covers are filled in below, for the ones that make the list.
  for (const r of (feed.likedPlaylists ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'likedPlaylist', key: `lp-${r.user_id}-${r.target_id}`, friend, targetId: r.target_id, ownerId: null, ownerHandle: null, name: 'Playlist', count: null, artworkUrls: [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (feed.songPlaylists ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'createdPlaylist', key: `csp-${r.id}`, friend, playlistId: r.id, isSongPlaylist: true, name: 'Playlist', count: null, artworkUrls: [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (feed.playlists ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'createdPlaylist', key: `cp-${r.user_id}-${r.id}`, friend, playlistId: r.id, isSongPlaylist: false, name: r.name ?? 'Playlist', count: playlistCount(r.albums, 'album'), artworkUrls: [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (feed.wantToListen ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'wantToListen', key: `wtl-${r.user_id}-${r.spotify_id}`, friend, albumId: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (feed.flips ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'flippedRecord', key: `flip-${r.id}`, friend, poolId: r.pool_id ?? null, year: r.album_year ?? null, albumTitle: r.album_title ?? '', albumArtist: r.album_artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.flipped_at).getTime(), dateLabel: faDateLabel(r.flipped_at) });
  }

  const reviewed = [
    ...((feed.songReviews ?? []) as any[]).map(r => ({ userId: r.user_id as string, song: rowToSongReview(r) })),
    ...((feed.songReListens ?? []) as any[]).map(r => ({ userId: r.user_id as string, song: { ...rowToSongReListen(r), isFavorite: false } as SongReview })),
  ].sort((a, b) => b.song.listenedAt.localeCompare(a.song.listenedAt));
  const sittings = new Map<string, { userId: string; songs: SongReview[] }>();
  for (const { userId, song } of reviewed) {
    if (!song.review?.trim()) continue;
    const k = `sr-${userId}-${song.albumId ?? song.songId}-${song.listenedAt.slice(0, 10)}`;
    const g = sittings.get(k);
    if (!g) sittings.set(k, { userId, songs: [song] });
    else if (!g.songs.some(x => x.songId === song.songId)) g.songs.push(song);
  }
  for (const [key, { userId, songs }] of sittings) {
    const friend = profileMap.get(userId); if (!friend) continue;
    items.push({ kind: 'songReview', key, friend, songs, dateMs: new Date(songs[0].listenedAt).getTime(), dateLabel: faDateLabel(songs[0].listenedAt) });
  }

  items.sort((a, b) => b.dateMs - a.dateMs);
  return fillPlaylists(items.slice(0, 30), profileMap);
}

/** Names, owners, counts and covers for the playlists in the list. */
async function fillPlaylists(items: FriendActivityItem[], friends: Map<string, FriendProfile>): Promise<FriendActivityItem[]> {
  // Song playlist likes carry a 'song:' prefix and live in song_playlists.
  const songPlId = (x: FriendActivityItem) =>
    x.kind === 'likedPlaylist' && isSongPlaylistLikeId(x.targetId) ? x.targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length)
      : x.kind === 'createdPlaylist' && x.isSongPlaylist ? x.playlistId : null;
  const songIds  = items.map(songPlId).filter((id): id is string => !!id);
  const likedIds = [...new Set(items.flatMap(x => x.kind === 'likedPlaylist' && !songPlId(x) ? [x.targetId] : []))];
  const albumIds = [...new Set([...likedIds, ...items.flatMap(x => x.kind === 'createdPlaylist' && !x.isSongPlaylist ? [x.playlistId] : [])])];

  const [songPls, covers, liked] = await Promise.all([
    fetchSongPlaylistsByIds(songIds).then(pls => new Map((pls ?? []).map(p => [p.id, p]))),
    fetchPlaylistCovers(albumIds),
    likedIds.length === 0 ? new Map<string, any>()
      : supabase.from('playlists').select('id, name, user_id, playlist_albums(count)').in('id', likedIds)
          .then(({ data }) => new Map(((data ?? []) as any[]).map(p => [p.id as string, p]))),
  ]);

  // A liked playlist's creator is usually not one of the friends, so look them up.
  const ownerOf = (x: FriendActivityItem): string | null => {
    if (x.kind !== 'likedPlaylist') return null;
    const id = songPlId(x);
    return (id ? songPls.get(id)?.userId : liked.get(x.targetId)?.user_id) ?? null;
  };
  const handles = new Map([...friends].map(([id, p]) => [id, p.handle]));
  const strangers = [...new Set(items.map(ownerOf))].filter((id): id is string => !!id && !handles.has(id));
  if (strangers.length > 0) {
    const { data } = await supabase.from('profiles').select('id, username, display_name').in('id', strangers);
    for (const p of (data ?? []) as any[]) handles.set(p.id, handleOrName(p.username, p.display_name, p.id));
  }

  return items.flatMap((x): FriendActivityItem[] => {
    if (x.kind !== 'likedPlaylist' && x.kind !== 'createdPlaylist') return [x];
    const ownerId = ownerOf(x);
    const owner = x.kind === 'likedPlaylist' ? { ownerId, ownerHandle: ownerId ? handles.get(ownerId) ?? null : null } : {};
    const id = songPlId(x);
    if (id) {
      const pl = songPls.get(id);
      return pl ? [{ ...x, ...owner, name: pl.name, count: playlistCount(pl.songs.length, 'song'), artworkUrls: songPlaylistCovers(pl) }] : [];
    }
    if (x.kind === 'createdPlaylist') return [{ ...x, artworkUrls: covers.get(x.playlistId) ?? [] }];
    const pl = liked.get(x.targetId);
    return [{ ...x, ...owner, name: pl?.name ?? x.name, count: playlistCount(pl?.playlist_albums?.[0]?.count, 'album'), artworkUrls: covers.get(x.targetId) ?? [] }];
  });
}

export type ActivityMark = 'want' | 'like' | 'flip' | number;

export type ActivityLook = {
  image: string | null;
  covers?: string[];
  round?: boolean;
  name: string;
  sub: string | null;
  did: string;
  /** Shorter than `did`, where the card already shows the rest. */
  short?: string;
  /** What sets this kind of activity apart at a glance. */
  mark?: ActivityMark;
};

/** The one of their songs to quote: their favourite, or their highest rated. */
export function leadSong(songs: SongReview[]): SongReview {
  return songs.find(x => x.isFavorite) ?? songs.reduce((a, b) => (b.rating > a.rating ? b : a));
}

/** What to show for a friend's activity, in the same words as Recent Activity. */
export function friendActivityLook(item: FriendActivityItem): ActivityLook {
  switch (item.kind) {
    case 'top5':
      return {
        image: item.itemImageUrl, round: item.category === 'artists', name: item.itemName, sub: item.itemArtist, mark: item.position,
        did: `Number ${item.position} in Top 5 ${item.category.charAt(0).toUpperCase()}${item.category.slice(1)}`, short: `Top 5 ${item.category}`,
      };
    case 'top5Update': {
      const [first, ...rest] = item.changes;
      const covers = [...new Set(item.changes.map(x => x.itemImageUrl).filter((u): u is string => !!u))];
      const round = item.category === 'artists';
      return {
        // Artists stay round, and songs off one album only have one cover to show.
        ...(round || covers.length < 2 ? { image: first.itemImageUrl, round, mark: first.position } : { image: null, covers }),
        name: first.itemName, sub: `and ${rest.length} more`, did: `Updated their Top 5 ${item.category}`,
      };
    }
    case 'likedArtist':
      return { image: item.artworkUrl, round: true, name: item.name, sub: null, did: 'Liked artist', mark: 'like' };
    case 'likedPlaylist':
      return {
        image: null, covers: item.artworkUrls, name: item.name, did: 'Liked playlist', mark: 'like',
        sub: item.targetId.startsWith('featured:') ? 'by Listend' : [item.ownerHandle && `by ${item.ownerHandle}`, item.count].filter(Boolean).join(' · ') || null,
      };
    case 'createdPlaylist':
      return { image: null, covers: item.artworkUrls, name: item.name, sub: item.count, did: item.isSongPlaylist ? 'New song playlist' : 'New playlist' };
    case 'wantToListen':
      return { image: item.artworkUrl, name: item.title, sub: item.artist, did: 'Want to listen', mark: 'want' };
    case 'flippedRecord':
      return { image: item.artworkUrl, name: item.albumTitle, sub: item.albumArtist, did: 'Flipped a record', mark: 'flip' };
    case 'songReview': {
      const { songs } = item;
      const one = songs.length === 1;
      return {
        image: songs[0].artworkUrl ?? null, sub: songs[0].artist,
        name: one ? songs[0].title : songs[0].albumTitle ?? songs[0].title,
        did: one ? 'Reviewed a song' : `Reviewed ${songs.length} songs`,
      };
    }
  }
}
