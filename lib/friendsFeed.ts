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

export async function fetchFriendsActivity(uid: string): Promise<FriendActivityItem[]> {
  const [{ data: outRows, error: outErr }, { data: inRows, error: inErr }] = await Promise.all([
    supabase.from('follows').select('following_id').eq('follower_id', uid),
    supabase.from('follows').select('follower_id').eq('following_id', uid),
  ]);
  // Thrown, not empty: a dropped connection isn't "no friends", and the caller
  // keeps what it's showing.
  if (outErr || inErr) throw outErr ?? inErr;
  if (!outRows?.length || !inRows?.length) return [];
  const inSet = new Set((inRows as any[]).map(r => r.follower_id as string));
  const friendIds = [...new Set((outRows as any[]).filter(r => inSet.has(r.following_id)).map(r => r.following_id as string))];
  if (friendIds.length === 0) return [];

  const { data: profiles, error: profErr } = await supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro, top_albums, top_songs').in('id', friendIds);
  if (profErr) throw profErr;
  const profileMap = new Map<string, FriendProfile>();
  for (const p of (profiles ?? []) as any[]) profileMap.set(p.id, { id: p.id, username: p.username, handle: handleOrName(p.username, p.display_name, p.id), avatarUrl: p.avatar_url, isPro: !!(p.is_pro) });

  // A Top 5 change only carries the name; the artist is in the Top 5 itself.
  const topArtists = new Map<string, string>();
  for (const p of (profiles ?? []) as any[]) {
    for (const list of [p.top_albums, p.top_songs]) {
      if (Array.isArray(list)) for (const x of list) if (x?.id && x.artist) topArtists.set(String(x.id), x.artist);
    }
  }

  const items: FriendActivityItem[] = [];

  const feeds = await Promise.all([
      supabase.from('top5_changes').select('id, user_id, category, item_id, item_name, item_image_url, position, changed_at').in('user_id', friendIds).order('changed_at', { ascending: false }).limit(200),
      supabase.from('liked_artists').select('user_id, artist_id, name, artwork_url, created_at').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('likes').select('user_id, target_id, created_at').in('user_id', friendIds).eq('target_type', 'playlist').not('target_id', 'ilike', 'featured:%').order('created_at', { ascending: false }).limit(60),
      supabase.from('playlists').select('id, user_id, name, created_at, playlist_albums(count)').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('want_to_listen').select('user_id, spotify_id, title, artist, artwork_url, created_at').in('user_id', friendIds).order('created_at', { ascending: false }).limit(60),
      supabase.from('flip_records').select('id, user_id, pool_id, album_title, album_artist, album_year, artwork_url, flipped_at').in('user_id', friendIds).order('flipped_at', { ascending: false }).limit(60),
      // The feed keeps 30 items, so older ones than that can never show.
      supabase.from('song_playlists').select('id').in('user_id', friendIds).order('created_at', { ascending: false }).limit(30),
      // Only songs they wrote about: every rated song would bury the rest.
      supabase.from('song_reviews').select(`user_id, ${SONG_REVIEW_COLUMNS}`).in('user_id', friendIds).not('review', 'is', null).neq('review', '').order('listened_at', { ascending: false }).limit(200),
      supabase.from('song_re_listens').select(`user_id, ${SONG_RE_LISTEN_COLUMNS}`).in('user_id', friendIds).not('review', 'is', null).neq('review', '').order('listened_at', { ascending: false }).limit(100),
    ]);
  // One missing kind is fine; all of them missing is a dropped connection.
  if (feeds.every(f => f.error)) throw feeds[0].error;
  const [{ data: top5Rows }, { data: likedArtistRows }, { data: allLikedPlRows }, { data: createdPlRows }, { data: wantRows }, { data: flipRows }, { data: createdSongPlRows }, { data: songRows }, { data: songAgainRows }] = feeds;

  // Song playlist likes carry a 'song:' prefix and live in song_playlists.
  const likedPlRows     = ((allLikedPlRows ?? []) as any[]).filter(r => !isSongPlaylistLikeId(r.target_id));
  const likedSongPlRows = ((allLikedPlRows ?? []) as any[]).filter(r => isSongPlaylistLikeId(r.target_id)).slice(0, 30);
  const songPlId = (targetId: string) => targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length);
  const createdSongPlIds = ((createdSongPlRows ?? []) as any[]).map(r => r.id as string);
  const songPls = new Map(
    ((await fetchSongPlaylistsByIds([...createdSongPlIds, ...likedSongPlRows.map(r => songPlId(r.target_id))])) ?? []).map(p => [p.id, p]),
  );

  // Setting up a Top 5 saves a row for every pick and every shuffle. One friend's
  // day of that is one update, showing where things ended up (rows are newest first).
  const top5Days = new Map<string, Top5Change[]>();
  for (const r of (top5Rows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    const day = `t5-${r.user_id}-${r.category}-${faDateLabel(r.changed_at)}`;
    const changes = top5Days.get(day) ?? [];
    top5Days.set(day, changes);
    if (changes.some(x => x.position === r.position || x.itemId === r.item_id)) continue;
    changes.push({ kind: 'top5', key: `top5-${r.id}`, friend, category: r.category, itemId: r.item_id, itemName: r.item_name, itemArtist: topArtists.get(r.item_id) ?? null, itemImageUrl: r.item_image_url ?? null, position: r.position, dateMs: new Date(r.changed_at).getTime(), dateLabel: faDateLabel(r.changed_at) });
  }
  for (const [key, changes] of top5Days) {
    const [{ friend, category, dateMs, dateLabel }] = changes;
    if (changes.length === 1) items.push(changes[0]);
    else items.push({ kind: 'top5Update', key, friend, category, changes: changes.sort((a, b) => a.position - b.position), dateMs, dateLabel });
  }

  for (const r of (likedArtistRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'likedArtist', key: `la-${r.user_id}-${r.artist_id}`, friend, artistId: r.artist_id, name: r.name ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  if (likedPlRows.length > 0 || likedSongPlRows.length > 0) {
    const plIds = likedPlRows.map(r => r.target_id as string);
    const [{ data: plData }, artworkMap] = await Promise.all([supabase.from('playlists').select('id, name, user_id, playlist_albums(count)').in('id', plIds), fetchPlaylistCovers(plIds)]);
    const plNameMap  = new Map((plData ?? []).map((p: any) => [p.id as string, p.name as string]));
    const plCountMap = new Map((plData ?? []).map((p: any) => [p.id as string, p.playlist_albums?.[0]?.count as number | undefined]));
    const plOwnerMap = new Map((plData ?? []).map((p: any) => [p.id as string, p.user_id as string]));
    // The playlist's creator is usually not one of the friends, so look them up.
    const ownerIds = [...new Set([...plOwnerMap.values(), ...likedSongPlRows.map(r => songPls.get(songPlId(r.target_id))?.userId).filter((id): id is string => !!id)])].filter(id => !profileMap.has(id));
    const { data: ownerRows } = ownerIds.length > 0
      ? await supabase.from('profiles').select('id, username, display_name').in('id', ownerIds)
      : { data: [] };
    const ownerHandleMap = new Map<string, string>();
    for (const [id, p] of profileMap) ownerHandleMap.set(id, p.handle);
    for (const p of (ownerRows ?? []) as any[]) ownerHandleMap.set(p.id, handleOrName(p.username, p.display_name, p.id));
    for (const r of likedPlRows) {
      const friend = profileMap.get(r.user_id); if (!friend) continue;
      const ownerId = plOwnerMap.get(r.target_id) ?? null;
      items.push({ kind: 'likedPlaylist', key: `lp-${r.user_id}-${r.target_id}`, friend, targetId: r.target_id, ownerId, ownerHandle: ownerId ? (ownerHandleMap.get(ownerId) ?? null) : null, name: plNameMap.get(r.target_id) ?? 'Playlist', count: playlistCount(plCountMap.get(r.target_id), 'album'), artworkUrls: artworkMap.get(r.target_id) ?? [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
    for (const r of likedSongPlRows) {
      const friend = profileMap.get(r.user_id);
      const pl = songPls.get(songPlId(r.target_id));
      if (!friend || !pl) continue;
      items.push({ kind: 'likedPlaylist', key: `lp-${r.user_id}-${r.target_id}`, friend, targetId: r.target_id, ownerId: pl.userId, ownerHandle: ownerHandleMap.get(pl.userId) ?? null, name: pl.name, count: playlistCount(pl.songs.length, 'song'), artworkUrls: songPlaylistCovers(pl), dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
  }

  for (const id of createdSongPlIds) {
    const pl = songPls.get(id);
    const friend = pl && profileMap.get(pl.userId);
    if (!pl || !friend) continue;
    items.push({ kind: 'createdPlaylist', key: `csp-${pl.id}`, friend, playlistId: pl.id, isSongPlaylist: true, name: pl.name, count: playlistCount(pl.songs.length, 'song'), artworkUrls: songPlaylistCovers(pl), dateMs: new Date(pl.createdAt).getTime(), dateLabel: faDateLabel(pl.createdAt) });
  }

  if (createdPlRows && createdPlRows.length > 0) {
    const plIds = (createdPlRows as any[]).map(r => r.id as string);
    const artworkMap = await fetchPlaylistCovers(plIds);
    for (const r of createdPlRows as any[]) {
      const friend = profileMap.get(r.user_id); if (!friend) continue;
      items.push({ kind: 'createdPlaylist', key: `cp-${r.user_id}-${r.id}`, friend, playlistId: r.id, isSongPlaylist: false, name: r.name ?? 'Playlist', count: playlistCount(r.playlist_albums?.[0]?.count, 'album'), artworkUrls: artworkMap.get(r.id) ?? [], dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
    }
  }

  for (const r of (wantRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'wantToListen', key: `wtl-${r.user_id}-${r.spotify_id}`, friend, albumId: r.spotify_id, title: r.title ?? '', artist: r.artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.created_at).getTime(), dateLabel: faDateLabel(r.created_at) });
  }

  for (const r of (flipRows ?? []) as any[]) {
    const friend = profileMap.get(r.user_id); if (!friend) continue;
    items.push({ kind: 'flippedRecord', key: `flip-${r.id}`, friend, poolId: r.pool_id ?? null, year: r.album_year ?? null, albumTitle: r.album_title ?? '', albumArtist: r.album_artist ?? '', artworkUrl: r.artwork_url ?? null, dateMs: new Date(r.flipped_at).getTime(), dateLabel: faDateLabel(r.flipped_at) });
  }

  const reviewed = [
    ...((songRows ?? []) as any[]).map(r => ({ userId: r.user_id as string, song: rowToSongReview(r) })),
    ...((songAgainRows ?? []) as any[]).map(r => ({ userId: r.user_id as string, song: { ...rowToSongReListen(r), isFavorite: false } as SongReview })),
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
  return items.slice(0, 30);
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
