import type { SongReview } from '@/lib/songReviews';
import type { SortKey } from '@/components/SortSheet';

/** Songs gathered under one album or one artist, for the cards on My Songs. */
export type SongGroup = {
  key: string;
  /** Album title or artist name. */
  title: string;
  /** Album cards only: whose album it is. */
  artist?: string;
  artworkUrl?: string;
  /** Favourite first, then best rated. */
  songs: SongReview[];
  /** Mean of the rated songs, 0 when none are. */
  avg: number;
  favorite?: SongReview;
  /** Artist cards only: how many albums the songs come from. */
  albumCount: number;
};

// "XXXTENTACION & Trippie Redd" and "XXXTENTACION" on the same album. Only ever
// used to match songs up, never shown.
const leadArtist = (artist: string) => artist.toLowerCase().split(/,| & | feat\.? | x /)[0].trim();
const albumKey = (x: SongReview) => `${(x.albumTitle ?? '').trim().toLowerCase()}|${leadArtist(x.artist)}`;

/** The artist most of an album's songs carry; a compilation has no such artist. */
function albumArtist(songs: SongReview[]): string {
  const counts = new Map<string, number>();
  for (const x of songs) counts.set(leadArtist(x.artist), (counts.get(leadArtist(x.artist)) ?? 0) + 1);
  const [lead, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (counts.size > 1 && n <= songs.length / 2) return 'Various Artists';
  // The plainest spelling: "Drake" over "Drake & 21 Savage".
  return songs.map(x => x.artist).filter(a => leadArtist(a) === lead).sort((a, b) => a.length - b.length)[0];
}

function makeGroup(key: string, title: string, members: SongReview[], artist?: string): SongGroup {
  const rated = members.filter(x => x.rating > 0);
  const songs = [...members].sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite) || b.rating - a.rating);
  return {
    key, title, artist, songs,
    artworkUrl: members.find(x => x.artworkUrl)?.artworkUrl,
    avg: rated.length > 0 ? rated.reduce((sum, x) => sum + x.rating, 0) / rated.length : 0,
    favorite: songs[0].isFavorite ? songs[0] : undefined,
    albumCount: new Set(members.map(albumKey)).size,
  };
}

/** Same album when the ids match, or the title and lead artist do (one album can
 * be logged under several ids). Songs with no album stand alone. */
function byAlbum(songs: SongReview[]): SongGroup[] {
  const lists: { key: string; members: SongReview[] }[] = [];
  const byId = new Map<string, { key: string; members: SongReview[] }>();
  const byName = new Map<string, { key: string; members: SongReview[] }>();
  for (const x of songs) {
    const name = x.albumTitle?.trim() ? albumKey(x) : `song|${x.songId}`;
    let list = (x.albumId ? byId.get(x.albumId) : undefined) ?? byName.get(name);
    if (!list) {
      list = { key: `album:${x.albumId ?? name}`, members: [] };
      lists.push(list);
    }
    list.members.push(x);
    if (x.albumId) byId.set(x.albumId, list);
    byName.set(name, list);
  }
  return lists.map(({ key, members }) => makeGroup(
    key,
    (members.find(x => x.albumTitle?.trim())?.albumTitle ?? members[0].title).replace(/ - Single$/, ''),
    members,
    albumArtist(members),
  ));
}

function byArtist(songs: SongReview[]): SongGroup[] {
  const groups = new Map<string, SongReview[]>();
  for (const x of songs) {
    const key = x.artist.trim().toLowerCase();
    const members = groups.get(key);
    if (members) members.push(x); else groups.set(key, [x]);
  }
  return [...groups].map(([key, members]) => makeGroup(`artist:${key}`, members[0].artist, members));
}

/** `songs` arrive sorted by `sortKey`, so a group sits where its first song did,
 * except for the sorts that read better from the card itself. */
export function groupSongs(songs: SongReview[], by: 'albums' | 'artists', sortKey: SortKey): SongGroup[] {
  const groups = by === 'albums' ? byAlbum(songs) : byArtist(songs);
  switch (sortKey) {
    case 'title_az': return groups.sort((a, b) => a.title.localeCompare(b.title));
    case 'title_za': return groups.sort((a, b) => b.title.localeCompare(a.title));
    case 'my_rating_high': return groups.sort((a, b) => b.avg - a.avg);
    // Unrated goes last either way.
    case 'my_rating_low': return groups.sort((a, b) => (a.avg || 99) - (b.avg || 99));
    default: return groups;
  }
}
