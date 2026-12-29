import { View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { EmptyCard } from '@/components/EmptyCard';
import { EmptyList } from '@/components/ListChrome';
import { PlaylistRow, NewPlaylistButton, handCovers } from '@/components/PlaylistLook';
import { useEffect, useState } from 'react';
import { usePro } from '@/context/ProContext';
import { useSongPlaylists } from '@/context/SongPlaylistsContext';
import PlaylistFormModal from '@/components/PlaylistFormModal';
import { fetchUserSongPlaylists, type SongPlaylist } from '@/lib/songPlaylists';

// My Playlists → Songs: song playlists (never mixed with album playlists).
// The free-tier limit is shared with album playlists — 3 playlists in total.

export const FREE_PLAYLIST_LIMIT = 3;

export function SongPlaylistsTab({ viewingUserId, albumPlaylistCount, query, colors, isDark, onOpen, picked, onPick }: {
  viewingUserId: string | null;
  /** For the shared free-tier limit. */
  albumPlaylistCount: number;
  query: string;
  colors: any;
  isDark: boolean;
  onOpen: (id: string) => void;
  /** The ones picked to delete, or null while not selecting. */
  picked?: Set<string> | null;
  /** Held, or tapped while selecting. Left out for someone else's. */
  onPick?: (id: string) => void;
}) {
  const { isPro, proLoaded, showPaywall } = usePro();
  const { songPlaylists, songPlaylistsLoaded, createSongPlaylist } = useSongPlaylists();
  const [other, setOther] = useState<SongPlaylist[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    if (!viewingUserId) return;
    let cancelled = false;
    setFailed(false);
    fetchUserSongPlaylists(viewingUserId).then(list => {
      if (cancelled) return;
      if (list) setOther(list); else setFailed(true);
    });
    return () => { cancelled = true; };
  }, [viewingUserId]);

  const source  = viewingUserId ? (other ?? []) : songPlaylists;
  const loaded  = viewingUserId ? other !== null : songPlaylistsLoaded;
  const total   = albumPlaylistCount + songPlaylists.length;
  const atLimit = total >= FREE_PLAYLIST_LIMIT;
  const q = query.trim().toLowerCase();
  const shown = q ? source.filter(p => p.name.toLowerCase().includes(q)) : source;

  async function handleCreate(name: string, description: string) {
    setShowNew(false);
    const id = await createSongPlaylist(name, description);
    if (id) onOpen(id);
    else Alert.alert("Couldn't create playlist", 'Check your connection and try again.');
  }

  return (
    <>
      {!viewingUserId && (
        <NewPlaylistButton
          label="New song playlist"
          colors={colors}
          onPress={() => {
            if (!isPro && atLimit) { showPaywall('song_playlist_limit'); return; }
            setShowNew(true);
          }}
          free={proLoaded && !isPro
            ? { used: total, limit: FREE_PLAYLIST_LIMIT, onUpgrade: () => showPaywall('song_playlist_counter') }
            : undefined}
        />
      )}

      <ScrollView contentContainerStyle={s.list} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
        {!loaded ? (
          failed
            ? <Text style={[s.emptySub, { color: colors.subtext, marginTop: 60 }]}>Couldn't load playlists. Try again in a moment.</Text>
            : <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
        ) : shown.length === 0 ? (
          q ? <EmptyList icon="music" title={`No song playlists matching "${query.trim()}"`} colors={colors} />
          : <EmptyCard
              art="playlist"
              style={{ marginHorizontal: 0, marginTop: 6 }}
              title={viewingUserId ? 'No song playlists yet' : 'Make your first mixtape'}
              sub={viewingUserId ? 'Song playlists they make show up here.' : 'Put your favourite tracks in one place. New song playlist at the top starts one.'}
              colors={colors}
            />
        ) : (
          shown.map(pl => (
            <PlaylistRow
              key={pl.id}
              name={pl.name}
              covers={handCovers(pl.songs.map(x => x.artworkUrl))}
              count={pl.songs.length === 1 ? '1 song' : `${pl.songs.length} songs`}
              description={pl.description}
              icon="music"
              colors={colors}
              onPress={() => (picked && onPick ? onPick(pl.id) : onOpen(pl.id))}
              onHold={onPick && (() => onPick(pl.id))}
              picked={picked?.has(pl.id)}
            />
          ))
        )}
      </ScrollView>

      {!viewingUserId && (
        <PlaylistFormModal
          visible={showNew}
          title="New Song Playlist"
          submitLabel="Create Playlist"
          onClose={() => setShowNew(false)}
          onSubmit={handleCreate}
          colors={colors}
        />
      )}
    </>
  );
}

const s = StyleSheet.create({
  list: { padding: 16, paddingBottom: 48, gap: 12 },
  emptySub: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
