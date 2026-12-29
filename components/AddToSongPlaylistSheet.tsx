import { useState } from 'react';
import { PlaylistPickSheet } from '@/components/PlaylistPickSheet';
import type { SheetColors } from '@/components/ItemSheet';
import { useSongPlaylists } from '@/context/SongPlaylistsContext';
import { songPlaylistCovers } from '@/lib/songPlaylists';
import type { SongMeta } from '@/lib/songReviews';

/** Your song playlists; tap one to add (or remove) the song. */
export function AddToSongPlaylistSheet({ song, visible, onClose, colors, sheetBg }: {
  song:    SongMeta;
  visible: boolean;
  onClose: () => void;
  colors:  SheetColors;
  /** The sheet's own colour, on a page painted in a cover's colour. */
  sheetBg?: string;
}) {
  const { songPlaylists, songPlaylistsLoaded, addSongsToPlaylist, removeSongFromPlaylist } = useSongPlaylists();
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  async function toggle(playlistId: string, inIt: boolean) {
    if (busy) return;
    setBusy(playlistId);
    setFailed(null);
    const ok = inIt ? await removeSongFromPlaylist(playlistId, song.id) : await addSongsToPlaylist(playlistId, [song]);
    setBusy(null);
    if (!ok) setFailed(playlistId);
  }

  return (
    <PlaylistPickSheet
      visible={visible}
      item={song}
      playlists={songPlaylists.map(p => ({
        id: p.id,
        name: p.name,
        note: failed === p.id ? "Couldn't update. Tap to retry" : `${p.songs.length} song${p.songs.length === 1 ? '' : 's'}`,
        covers: songPlaylistCovers(p),
        added: p.songs.some(x => x.id === song.id),
        busy: busy === p.id,
      }))}
      empty={songPlaylistsLoaded ? 'No song playlists yet. Make one in My Playlists, under Songs.' : 'Loading your playlists…'}
      colors={colors}
      sheetBg={sheetBg}
      onToggle={p => toggle(p.id, p.added)}
      onClose={onClose}
    />
  );
}
