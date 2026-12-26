import { View, Text, Pressable, ScrollView, StyleSheet, ActivityIndicator, Alert } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { PlaylistRow, NewPlaylistButton, handCovers } from '@/components/PlaylistLook';
import { useEffect, useState } from 'react';
import { usePro } from '@/context/ProContext';
import { useSongPlaylists } from '@/context/SongPlaylistsContext';
import PlaylistFormModal from '@/components/PlaylistFormModal';
import { fetchUserSongPlaylists, type SongPlaylist } from '@/lib/songPlaylists';

// My Playlists → Songs: song playlists (never mixed with album playlists).
// The free-tier limit is shared with album playlists — 3 playlists in total.

export const FREE_PLAYLIST_LIMIT = 3;

/** 2×2 of the first four distinct covers in the playlist. */
export function SongPlaylistMosaic({ playlist, size, fallbackColor }: {
  playlist: SongPlaylist;
  size: number;
  fallbackColor: string;
}) {
  const covers: string[] = [];
  for (const x of playlist.songs) {
    if (x.artworkUrl && !covers.includes(x.artworkUrl)) covers.push(x.artworkUrl);
    if (covers.length === 4) break;
  }
  const half = size / 2;
  if (covers.length === 1) {
    return <ExpoImage source={{ uri: covers[0] }} style={{ width: size, height: size, borderRadius: 8 }} contentFit="cover" cachePolicy="disk" />;
  }
  return (
    <View style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', flexDirection: 'row', flexWrap: 'wrap' }}>
      {[0, 1, 2, 3].map(i => (
        <View key={i} style={{ width: half, height: half }}>
          {covers[i] ? (
            <ExpoImage source={{ uri: covers[i] }} style={{ width: half, height: half }} contentFit="cover" cachePolicy="disk" />
          ) : (
            <View style={{ width: half, height: half, backgroundColor: fallbackColor }} />
          )}
        </View>
      ))}
    </View>
  );
}

export function SongPlaylistsTab({ viewingUserId, albumPlaylistCount, query, colors, isDark, onOpen }: {
  viewingUserId: string | null;
  /** For the shared free-tier limit. */
  albumPlaylistCount: number;
  query: string;
  colors: any;
  isDark: boolean;
  onOpen: (id: string) => void;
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
          <View style={s.emptyWrap}>
            <FontAwesome name="music" size={36} color={isDark ? '#3a2818' : '#ddd'} />
            <Text style={[s.emptyTitle, { color: colors.text }]}>
              {q ? `No song playlists matching "${query.trim()}"` : 'No song playlists yet'}
            </Text>
            {!q && !viewingUserId && (
              <Text style={[s.emptySub, { color: colors.subtext }]}>Make a mixtape of your favourite tracks.</Text>
            )}
          </View>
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
              onPress={() => onOpen(pl.id)}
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
  emptyWrap: { alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginTop: 8 },
  emptySub: { fontSize: 14, textAlign: 'center', lineHeight: 20 },
});
