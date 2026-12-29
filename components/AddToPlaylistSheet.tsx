import { useEffect, useMemo, useState } from 'react';
import { PlaylistPickSheet } from '@/components/PlaylistPickSheet';
import type { SheetColors } from '@/components/ItemSheet';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { fetchMosaicArtwork } from '@/lib/playlistArtwork';

/** Your album playlists; tap one to add (or remove) the album. */
export function AddToPlaylistSheet({ album, visible, onClose, colors, sheetBg }: {
  album: { id: string; title: string; artist: string; year: number; artworkUrl: string };
  visible: boolean;
  onClose: () => void;
  colors: SheetColors;
  sheetBg?: string;
}) {
  const { user } = useAuth();
  const { playlists, loggedAlbums, addAlbumToPlaylist, removeAlbumFromPlaylist } = useAlbums();
  const logged = useMemo(() => new Map(loggedAlbums.map(a => [a.id, a.artworkUrl])), [loggedAlbums]);

  // A playlist can hold albums you never logged; their covers come from other people's logs.
  const [others, setOthers] = useState<Map<string, string>>(new Map());
  const missing = visible && playlists.some(p => p.albumIds.slice(0, 4).some(id => id !== album.id && !logged.get(id)));
  useEffect(() => {
    if (!missing || !user?.id) return;
    let cancelled = false;
    fetchMosaicArtwork(playlists, [user.id])
      .then(map => { if (!cancelled) setOthers(map); })
      .catch(err => console.warn('[AddToPlaylistSheet] covers:', err?.message ?? err));
    return () => { cancelled = true; };
  }, [missing, user?.id]);

  return (
    <PlaylistPickSheet
      visible={visible}
      item={album}
      playlists={playlists.map(p => ({
        id: p.id,
        name: p.name,
        note: `${p.albumIds.length} album${p.albumIds.length === 1 ? '' : 's'}`,
        covers: p.albumIds.slice(0, 4).map(id => logged.get(id) || others.get(id) || (id === album.id ? album.artworkUrl : '')).filter(Boolean),
        added: p.albumIds.includes(album.id),
      }))}
      empty="No playlists yet. Make one in My Playlists, on your Listend tab."
      colors={colors}
      sheetBg={sheetBg}
      onToggle={p => p.added
        ? removeAlbumFromPlaylist(p.id, album.id)
        : addAlbumToPlaylist(p.id, album.id, { title: album.title, artist: album.artist, year: album.year, artworkUrl: album.artworkUrl })}
      onClose={onClose}
    />
  );
}
