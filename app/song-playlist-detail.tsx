import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { CompactRating } from '@/components/CompactRating';
import { usePro } from '@/context/ProContext';
import { formatDuration } from '@/lib/formatDuration';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useAuth } from '@/context/AuthContext';
import { useSongPlaylists } from '@/context/SongPlaylistsContext';
import { useSongReviews } from '@/context/SongReviewsContext';
import { openSongPage } from '@/lib/openSong';
import { PlaylistBar, PlaylistHero, usePlaylistTop, handCovers, playlistPanel, BarButton, BarDone, PlaylistEditMenu } from '@/components/PlaylistLook';
import PlaylistReorder, { type ReorderFrom } from '@/components/PlaylistReorder';
import PlaylistFormModal from '@/components/PlaylistFormModal';
import { supabase } from '@/lib/supabase';
import { handleOrName } from '@/lib/userHandle';
import { fetchSongPlaylist, fetchSongPlaylistLikes, setSongPlaylistLiked, totalDurationMs, type SongPlaylist } from '@/lib/songPlaylists';

function formatRuntime(ms: number): string {
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} hr ${mins % 60} min`;
}

export default function SongPlaylistDetailScreen() {
  const colorScheme = useColorScheme();
  const router = useRouter();
  const { id, proTheme: paramProTheme } = useLocalSearchParams<{ id: string; proTheme?: string }>();
  const { user } = useAuth();
  const { isPro, proTheme: ownProTheme } = usePro();
  const {
    getSongPlaylist, songPlaylistsLoaded, updateSongPlaylist, deleteSongPlaylist,
    removeSongFromPlaylist, reorderSongPlaylist,
  } = useSongPlaylists();
  const { getSongReview } = useSongReviews();

  const own = getSongPlaylist(id);
  const [remote, setRemote] = useState<SongPlaylist | null>(null);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const [ownerHandle, setOwnerHandle] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // Where the page is, so editing opens on the songs that were showing.
  const place = useRef<ReorderFrom>({ y: 0, panelTop: 0, listTop: 0, listHeight: 0 });
  const startEditing = (held?: ReorderFrom['held']) => {
    place.current.held = held;
    setEditing(true);
  };
  const [menuOpen, setMenuOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);

  // Not one of ours (or ours haven't loaded yet) → fetch it directly.
  useEffect(() => {
    if (own || !id) return;
    let cancelled = false;
    fetchSongPlaylist(id).then(pl => {
      if (cancelled) return;
      if (pl) setRemote(pl); else setRemoteFailed(true);
    });
    return () => { cancelled = true; };
  }, [id, !!own]);

  const playlist = own ?? remote;
  const isOwner = !!playlist && playlist.userId === user?.id;

  const [likes, setLikes] = useState<{ count: number; liked: boolean }>({ count: 0, liked: false });
  const likeBusy = useRef(false);
  useEffect(() => {
    if (!id) return;
    fetchSongPlaylistLikes(id, user?.id).then(l => { if (l) setLikes(l); });
  }, [id, user?.id]);

  async function toggleLike() {
    if (!playlist || !user?.id || likeBusy.current) return;
    likeBusy.current = true;
    const before = likes;
    const like = !likes.liked;
    setLikes({ liked: like, count: Math.max(0, likes.count + (like ? 1 : -1)) });
    const ok = await setSongPlaylistLiked(playlist, user.id, like);
    if (!ok) setLikes(before);
    likeBusy.current = false;
  }

  useEffect(() => {
    if (!playlist || isOwner) return;
    supabase.from('profiles').select('username, display_name').eq('id', playlist.userId).maybeSingle()
      .then(({ data }) => {
        if (data) setOwnerHandle(handleOrName((data as any).username, (data as any).display_name, playlist.userId));
      });
  }, [playlist?.userId, isOwner]);

  // Own playlist → your theme; someone else's → the owner's theme passed in.
  const themeKey = isOwner ? ownProTheme : (paramProTheme ?? 'default');
  const colors = useMemo(
    () => ((isOwner ? isPro : !!paramProTheme) && themeKey !== 'default'
      ? themeToColors(getProTheme(themeKey))
      : Colors[colorScheme ?? 'dark']),
    [isOwner, paramProTheme, isPro, themeKey, colorScheme],
  );
  const covers = handCovers((playlist?.songs ?? []).map(x => x.artworkUrl));
  const { page, top } = usePlaylistTop(covers[0], colors);

  if (!playlist) {
    return (
      <View style={[s.root, { backgroundColor: colors.background }]}>
        <PlaylistBar page={null} top={{ ...top, bg: colors.background, chip: colors.surface }} />
        <View style={s.center}>
        {remoteFailed && songPlaylistsLoaded
          ? <Text style={{ color: colors.subtext }}>This playlist isn't available.</Text>
          : <ActivityIndicator color={colors.tint} />}
        </View>
      </View>
    );
  }

  const songs = playlist.songs;
  const runtime = totalDurationMs(songs);

  function handleReorder(ids: string[]) {
    reorderSongPlaylist(playlist!.id, ids).then(ok => {
      if (!ok) Alert.alert("Couldn't reorder", 'Check your connection and try again.');
    });
  }

  function handleRemove(songId: string) {
    removeSongFromPlaylist(playlist!.id, songId).then(ok => {
      if (!ok) Alert.alert("Couldn't remove", 'Check your connection and try again.');
    });
  }

  function confirmDelete() {
    Alert.alert('Delete playlist?', `"${playlist!.name}" will be deleted. The songs stay in My Songs.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          const ok = await deleteSongPlaylist(playlist!.id);
          if (ok) router.back();
          else Alert.alert("Couldn't delete", 'Check your connection and try again.');
        },
      },
    ]);
  }

  const hero = (
      <PlaylistHero
        name={playlist.name}
        covers={covers}
        by={isOwner ? null : ownerHandle}
        onByPress={() => router.push({ pathname: '/user-profile', params: { userId: playlist.userId } })}
        description={playlist.description}
        like={!isOwner ? { ...likes, onPress: toggleLike } : likes.count > 0 ? { liked: true, count: likes.count } : undefined}
        icon="music"
        top={top}
      />
  );
  const header = (
    <>
      {hero}
      <View
        style={[playlistPanel, s.panelTop, { backgroundColor: colors.background }]}
        onLayout={e => {
          place.current.panelTop = e.nativeEvent.layout.y;
          place.current.listTop = e.nativeEvent.layout.y + e.nativeEvent.layout.height;
        }}>
        {songs.length > 0 && (
          <Text style={[s.count, { color: colors.subtext }]}>
            <Text style={{ color: colors.text, fontWeight: '800' }}>{songs.length}</Text>
            {songs.length === 1 ? ' song' : ' songs'}{runtime > 0 ? ` · ${formatRuntime(runtime)}` : ''}
          </Text>
        )}
      </View>
    </>
  );

  return (
    <View style={[s.root, { backgroundColor: colors.background }]}>
      <PlaylistBar page={page} top={top}>
        {isOwner && (editing ? (
          <BarDone top={top} onPress={() => setEditing(false)} />
        ) : (
          <>
            <BarButton icon="plus" label="Add songs" top={top} onPress={() => router.push({ pathname: '/song-playlist-add', params: { id: playlist.id } })} />
            <BarButton icon="pencil" label="Edit playlist" top={top} onPress={() => setMenuOpen(true)} />
          </>
        ))}
      </PlaylistBar>
      <View style={s.root}>
      <FlatList
        data={songs}
        onScroll={e => { place.current.y = e.nativeEvent.contentOffset.y; }}
        onContentSizeChange={(_w, h) => { place.current.listHeight = h - place.current.listTop; }}
        scrollEventThrottle={16}
        keyExtractor={item => item.id}
        ListHeaderComponent={header}
        contentContainerStyle={s.list}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <Text style={[s.empty, { color: colors.subtext }]}>
            {isOwner ? 'No songs yet. Tap + at the top to add some.' : 'This playlist is empty.'}
          </Text>
        }
        renderItem={({ item, index }) => {
          const mine = getSongReview(item);
          return (
            <Pressable
              onPress={() => openSongPage(router, {
                id: item.id, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl,
                albumId: item.albumId, albumTitle: item.albumTitle,
              })}
              onLongPress={isOwner ? e => startEditing({ id: item.id, pageY: e.nativeEvent.pageY }) : undefined}
              style={({ pressed }) => [s.row, { opacity: pressed ? 0.7 : 1 }]}>
              <Text style={[s.num, { color: colors.subtext }]}>{index + 1}</Text>
              {item.artworkUrl ? (
                <ExpoImage source={{ uri: item.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.art, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
                  <FontAwesome name="music" size={14} color={colors.subtext} />
                </View>
              )}
              <View style={s.text}>
                <Text style={[s.title, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
                <Text style={[s.sub, { color: colors.subtext }]} numberOfLines={1}>
                  {item.artist}{item.albumTitle ? ` · ${item.albumTitle}` : ''}
                </Text>
              </View>
                <View style={s.right}>
                  {mine && mine.rating > 0 && (
                    <CompactRating value={mine.rating} color={colors.tint} />
                  )}
                  <Text style={[s.dur, { color: colors.subtext }]}>{formatDuration(item.durationMs)}</Text>
                </View>
            </Pressable>
          );
        }}
      />
      {editing && isOwner && (
        <PlaylistReorder
          items={songs.map(x => ({ id: x.id, title: x.title, subtitle: x.artist, artworkUrl: x.artworkUrl }))}
          header={hero}
          from={place.current}
          colors={colors}
          onReorder={handleReorder}
          onRemove={handleRemove}
          onDone={() => setEditing(false)}
        />
      )}
      </View>

      {isOwner && (
        <PlaylistEditMenu
          visible={menuOpen}
          onClose={() => setMenuOpen(false)}
          onDetails={() => setRenameOpen(true)}
          onReorder={songs.length > 0 ? () => startEditing() : undefined}
          noun="songs"
          onDelete={confirmDelete}
          colors={colors}
        />
      )}
      {isOwner && (
        <PlaylistFormModal
          visible={renameOpen}
          title="Edit Playlist"
          submitLabel="Save"
          initialName={playlist.name}
          initialDescription={playlist.description ?? ''}
          onClose={() => setRenameOpen(false)}
          onSubmit={async (name, description) => {
            setRenameOpen(false);
            const ok = await updateSongPlaylist(playlist.id, name, description);
            if (!ok) Alert.alert("Couldn't save", 'Check your connection and try again.');
          }}
          colors={colors}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  list: { paddingBottom: 48 },
  panelTop: { paddingHorizontal: 16, paddingBottom: 8 },
  count: { fontSize: 15 },
  empty: { textAlign: 'center', marginTop: 30, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 16 },
  num: { width: 22, fontSize: 13, textAlign: 'right' },
  art: { width: 52, height: 52, borderRadius: 8 },
  text: { flex: 1, gap: 2 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 12 },
  right: { alignItems: 'flex-end', gap: 4 },
  dur: { fontSize: 12 },
});
