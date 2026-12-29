import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useState, useEffect, useRef } from 'react';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { EmptyList, FilterTabs, SearchToggle } from '@/components/ListChrome';
import { EmptyCard } from '@/components/EmptyCard';
import { useAlbums, LoggedAlbum, Playlist } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { fetchPlaylistAlbums, fetchMosaicArtwork } from '@/lib/playlistArtwork';
import { handleOrName } from '@/lib/userHandle';
import { useSongPlaylists } from '@/context/SongPlaylistsContext';
import { SongPlaylistsTab, FREE_PLAYLIST_LIMIT } from '@/components/SongPlaylistsTab';
import { PlaylistRow, NewPlaylistButton, handCovers } from '@/components/PlaylistLook';
import { SelectBar, SelectButton, useSelection } from '@/components/SelectToRemove';
import {
  SONG_PLAYLIST_LIKE_PREFIX, fetchSongPlaylistsByIds, isSongPlaylistLikeId, setSongPlaylistLiked, type SongPlaylist,
} from '@/lib/songPlaylists';
import PlaylistFormModal from '@/components/PlaylistFormModal';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// ─── Types ────────────────────────────────────────────────────────────────────

type LikeState = { liked: boolean; count: number };

type LikedEntry =
  | { kind: 'featured'; likedAt: string; pl: any }
  | { kind: 'user'; likedAt: string; playlist: Playlist; ownerId: string; username: string }
  | { kind: 'song'; likedAt: string; playlist: SongPlaylist; username: string };

/** What a list row needs from an album playlist. */
function rowProps(playlist: Playlist, albumMap: Map<string, string | undefined>) {
  const n = playlist.albumIds.length;
  return {
    name: playlist.name,
    // Only the first four are ever looked up for playlists that aren't yours.
    covers: handCovers(playlist.albumIds.slice(0, 4).map(id => albumMap.get(id))),
    count: n === 1 ? '1 album' : `${n} albums`,
    description: playlist.description,
  };
}

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';

// ─── Build a chronologically-sorted liked-playlist list for any user ──────────

async function buildLikedEntries(
  userId: string,
): Promise<{ entries: LikedEntry[]; artMap: Map<string, string | undefined> }> {
  const { data: likedRows } = await supabase
    .from('likes')
    .select('target_id, target_owner_id, created_at')
    .eq('user_id', userId)
    .eq('target_type', 'playlist')
    .order('created_at', { ascending: false });

  const rows: any[] = likedRows ?? [];
  const featuredRows = rows.filter(r => (r.target_id as string).startsWith('featured:'));
  const songRows     = rows.filter(r => isSongPlaylistLikeId(r.target_id as string));
  const userRows     = rows.filter(r => !(r.target_id as string).startsWith('featured:') && !isSongPlaylistLikeId(r.target_id as string));

  const entries: LikedEntry[] = [];

  if (featuredRows.length > 0) {
    try {
      const resp = await fetch(`${API_URL}/api/featured-playlists`);
      const all: any[] = await resp.json();
      const likedAtByFeaturedId = new Map<string, string>(
        featuredRows.map((r: any) => [r.target_id.replace('featured:', ''), r.created_at as string])
      );
      for (const pl of all) {
        if (likedAtByFeaturedId.has(pl.id)) {
          entries.push({ kind: 'featured', likedAt: likedAtByFeaturedId.get(pl.id)!, pl });
        }
      }
    } catch {}
  }

  let artMap = new Map<string, string | undefined>();

  if (userRows.length > 0) {
    const playlistIds = userRows.map((r: any) => r.target_id as string);
    const likedAtById = new Map<string, string>(
      userRows.map((r: any) => [r.target_id as string, r.created_at as string])
    );

    const { data: pls } = await supabase
      .from('playlists')
      .select('id, name, description, created_at, user_id')
      .in('id', playlistIds);

    if (pls && pls.length > 0) {
      const pas = await fetchPlaylistAlbums(playlistIds);

      const ownerIds = [...new Set(pls.map((p: any) => p.user_id as string))];
      const { data: profiles } = await supabase
        .from('profiles')
        .select('id, username, display_name')
        .in('id', ownerIds);
      const usernameByUserId = new Map<string, string>(
        (profiles ?? []).map((p: any) => [p.id as string, handleOrName(p.username, p.display_name, p.id, '')])
      );

      for (const p of pls as any[]) {
        const playlist: Playlist = {
          id:          p.id,
          name:        p.name,
          description: p.description ?? undefined,
          albumIds:    pas
            .filter(a => a.playlist_id === p.id)
            .map(a => a.spotify_id),
          createdAt:   p.created_at,
        };
        entries.push({
          kind:     'user',
          likedAt:  likedAtById.get(p.id) ?? '',
          playlist,
          ownerId:  p.user_id,
          username: usernameByUserId.get(p.user_id) ?? '',
        });
      }
    }
  }

  if (songRows.length > 0) {
    const likedAtById = new Map<string, string>(
      songRows.map((r: any) => [(r.target_id as string).slice(SONG_PLAYLIST_LIKE_PREFIX.length), r.created_at as string])
    );
    const songPls = await fetchSongPlaylistsByIds([...likedAtById.keys()]);
    if (songPls && songPls.length > 0) {
      const ownerIds = [...new Set(songPls.map(p => p.userId))];
      const { data: profiles } = await supabase.from('profiles').select('id, username, display_name').in('id', ownerIds);
      const nameById = new Map<string, string>((profiles ?? []).map((p: any) => [p.id as string, handleOrName(p.username, p.display_name, p.id, '')]));
      for (const pl of songPls) {
        entries.push({ kind: 'song', likedAt: likedAtById.get(pl.id) ?? '', playlist: pl, username: nameById.get(pl.userId) ?? '' });
      }
    }
  }

  const userEntries = entries.filter((e): e is Extract<LikedEntry, { kind: 'user' }> => e.kind === 'user');
  artMap = await fetchMosaicArtwork(
    userEntries.map(e => e.playlist),
    [...new Set(userEntries.map(e => e.ownerId))],
  );

  entries.sort((a, b) => b.likedAt.localeCompare(a.likedAt));
  return { entries, artMap };
}


// ─── Screen ───────────────────────────────────────────────────────────────────

export default function MyPlaylistsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proLoaded, proTheme: ownProTheme, showPaywall } = usePro();
  const { userId: paramUserId, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; proTheme?: string }>();
  const _themeKey = !paramUserId ? ownProTheme : (paramProTheme ?? 'default');
  const colors = ((!paramUserId ? isPro : !!paramProTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];
  const isDark      = colorScheme === 'dark';
  const router      = useRouter();
  const { loggedAlbums, playlists, createPlaylist, deletePlaylist, isRemoteLoaded } = useAlbums();
  const { user }    = useAuth();

  const viewingOther = paramUserId || null;

  // ── Own user — tab state ──────────────────────────────────────────────────
  const [activeTab, setActiveTab] = useState<'mine' | 'songs' | 'liked'>('mine');
  const { songPlaylists, deleteSongPlaylist } = useSongPlaylists();
  // Free tier: 3 playlists in total, album and song playlists combined.
  const totalPlaylists = playlists.length + songPlaylists.length;

  // ── Liked playlists ───────────────────────────────────────────────────────
  const [likedEntries,    setLikedEntries]    = useState<LikedEntry[]>([]);
  const [likedAlbumMap,   setLikedAlbumMap]   = useState<Map<string, string | undefined>>(new Map());
  const [likedLoading,    setLikedLoading]    = useState(false);

  // ── Other user's liked playlists ──────────────────────────────────────────
  const [otherLikedEntries,  setOtherLikedEntries]  = useState<LikedEntry[]>([]);
  const [otherLikedAlbumMap, setOtherLikedAlbumMap] = useState<Map<string, string | undefined>>(new Map());
  const [otherLikedLoading,  setOtherLikedLoading]  = useState(false);

  // ── Other user's playlists fetched from Supabase ──────────────────────────
  const [otherPlaylists, setOtherPlaylists] = useState<Playlist[]>([]);
  const [otherAlbumMap,  setOtherAlbumMap]  = useState<Map<string, string | undefined>>(new Map());
  const [loadingOther,   setLoadingOther]   = useState(false);

  // ── Like state for other user's playlists ─────────────────────────────────
  const [playlistLikesMap, setPlaylistLikesMap] = useState<Map<string, LikeState>>(new Map());

  // ── Fetch other user's playlists + like state ─────────────────────────────
  useEffect(() => {
    if (!viewingOther) return;
    setLoadingOther(true);

    (async () => {
      // Playlists
      const { data: pls } = await supabase
        .from('playlists')
        .select('id, name, description, created_at')
        .eq('user_id', viewingOther)
        .order('created_at', { ascending: false });

      if (!pls || pls.length === 0) {
        setOtherPlaylists([]);
        setLoadingOther(false);
        return;
      }

      const playlistIds = pls.map((p: any) => p.id);

      // Album membership
      const pas = await fetchPlaylistAlbums(playlistIds);

      const built: Playlist[] = pls.map((p: any) => ({
        id:          p.id,
        name:        p.name,
        description: p.description ?? undefined,
        albumIds:    pas
          .filter(a => a.playlist_id === p.id)
          .map(a => a.spotify_id),
        createdAt:   p.created_at,
      }));

      const artMap = await fetchMosaicArtwork(built, [viewingOther]);

      setOtherPlaylists(built);
      setOtherAlbumMap(artMap);

      // Like state for each playlist
      const { data: allLikes } = await supabase
        .from('likes')
        .select('user_id, target_id')
        .eq('target_type', 'playlist')
        .eq('target_owner_id', viewingOther);

      const likeMap = new Map<string, LikeState>();
      for (const like of (allLikes ?? []) as any[]) {
        const existing = likeMap.get(like.target_id) ?? { liked: false, count: 0 };
        likeMap.set(like.target_id, {
          count: existing.count + 1,
          liked: existing.liked || like.user_id === user?.id,
        });
      }
      setPlaylistLikesMap(likeMap);
      setLoadingOther(false);
    })();
  }, [viewingOther, user?.id]);

  // ── Fetch liked playlists (own user, liked tab) ───────────────────────────
  useEffect(() => {
    if (viewingOther || !user || activeTab !== 'liked') return;
    setLikedLoading(true);
    buildLikedEntries(user.id).then(({ entries, artMap }) => {
      setLikedEntries(entries);
      setLikedAlbumMap(artMap);
      setLikedLoading(false);
    });
  }, [viewingOther, user?.id, activeTab]);

  // ── Fetch liked playlists (other user, liked tab) ─────────────────────────
  useEffect(() => {
    if (!viewingOther || activeTab !== 'liked') return;
    setOtherLikedLoading(true);
    buildLikedEntries(viewingOther).then(({ entries, artMap }) => {
      setOtherLikedEntries(entries);
      setOtherLikedAlbumMap(artMap);
      setOtherLikedLoading(false);
    });
  }, [viewingOther, activeTab]);

  // ── Toggle like on another user's playlist ────────────────────────────────
  async function handleTogglePlaylistLike(playlist: Playlist) {
    if (!user || !viewingOther) return;
    const targetId = playlist.id;
    const current  = playlistLikesMap.get(targetId) ?? { liked: false, count: 0 };

    // Optimistic update
    const updated = new Map(playlistLikesMap);
    updated.set(targetId, {
      liked: !current.liked,
      count: Math.max(0, current.liked ? current.count - 1 : current.count + 1),
    });
    setPlaylistLikesMap(updated);

    if (current.liked) {
      const { error } = await supabase
        .from('likes')
        .delete()
        .eq('user_id',     user.id)
        .eq('target_type', 'playlist')
        .eq('target_id',   targetId);
      if (error) {
        console.error('[Playlists] unlike error:', error.message);
        setPlaylistLikesMap(new Map(playlistLikesMap)); // revert
      }
    } else {
      const { error } = await supabase
        .from('likes')
        .insert({
          user_id:         user.id,
          target_type:     'playlist',
          target_id:       targetId,
          target_owner_id: viewingOther,
        });
      if (error) {
        console.error('[Playlists] like error:', error.message);
        setPlaylistLikesMap(new Map(playlistLikesMap)); // revert
      } else {
        supabase.from('notifications').insert({
          user_id:   viewingOther,  // recipient = playlist owner (user B)
          type:      'like_playlist',
          actor_id:  user.id,       // sender   = liker          (user A)
          target_id: targetId,
        }).then(({ error: notifErr }) => {
          if (notifErr) {
            console.error('[Playlists] notification insert error:', notifErr.message, notifErr.code, notifErr.details);
          } else {
            console.log('[Playlists] notification inserted — user_id (owner):', viewingOther, 'actor_id (liker):', user.id);
          }
        });
      }
    }
  }

  // ── Unlike a featured playlist from the liked tab ─────────────────────────
  async function handleUnlikeFeaturedPlaylist(id: string) {
    if (!user) return;
    setLikedEntries(prev => prev.filter(e => !(e.kind === 'featured' && e.pl.id === id)));
    await supabase
      .from('likes')
      .delete()
      .eq('user_id', user.id)
      .eq('target_type', 'playlist')
      .eq('target_id', `featured:${id}`);
  }

  // ── Unlike a song playlist from the liked tab ─────────────────────────────
  async function handleUnlikeSongPlaylist(playlist: SongPlaylist) {
    if (!user) return;
    setLikedEntries(prev => prev.filter(e => !(e.kind === 'song' && e.playlist.id === playlist.id)));
    const ok = await setSongPlaylistLiked(playlist, user.id, false);
    if (!ok) console.error('[Playlists] unlike song playlist failed');
  }

  // ── Unlike a playlist from the liked tab (removes it from the list) ───────
  async function handleUnlikeLikedPlaylist(playlist: Playlist) {
    if (!user) return;
    setLikedEntries(prev => prev.filter(e => !(e.kind === 'user' && e.playlist.id === playlist.id)));
    const { error } = await supabase
      .from('likes')
      .delete()
      .eq('user_id',     user.id)
      .eq('target_type', 'playlist')
      .eq('target_id',   playlist.id);
    if (error) console.error('[Playlists] unlike error:', error.message);
  }

  // ── Own user album artwork map ────────────────────────────────────────────
  // Start with logged albums, then fill in any gaps from Supabase (covers albums
  // added to playlists without being formally logged).
  const [extraArtworkMap, setExtraArtworkMap] = useState<Map<string, string | undefined>>(new Map());

  const ownAlbumMap = new Map<string, string | undefined>([
    ...extraArtworkMap,
    ...loggedAlbums.map((a): [string, string | undefined] => [a.id, a.artworkUrl]),
  ]);

  useEffect(() => {
    if (!user || viewingOther || playlists.length === 0) return;
    const loggedIds = new Set(loggedAlbums.map(a => a.id));
    const neededIds = [...new Set(
      playlists.flatMap(p => p.albumIds.slice(0, 4)).filter(id => !loggedIds.has(id))
    )];
    if (neededIds.length === 0) return;

    supabase
      .from('user_albums')
      .select('spotify_id, artwork_url')
      .eq('user_id', user.id)
      .in('spotify_id', neededIds)
      .then(({ data }) => {
        if (!data || data.length === 0) return;
        setExtraArtworkMap(prev => {
          const next = new Map(prev);
          for (const row of data as any[]) next.set(row.spotify_id, row.artwork_url ?? undefined);
          return next;
        });
      });
  }, [playlists, loggedAlbums, user?.id, viewingOther]);

  // ── New playlist modal ────────────────────────────────────────────────────
  const [showNewPlaylist, setShowNewPlaylist] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<import('react-native').TextInput>(null);
  const [queryLiked, setQueryLiked] = useState('');
  const [searchOpenLiked, setSearchOpenLiked] = useState(false);
  const searchInputLikedRef = useRef<import('react-native').TextInput>(null);

  function handleCreate(name: string, desc: string) {
    createPlaylist(name, desc || undefined);
    setShowNewPlaylist(false);
  }

  // ── Deleting several at once, on the Albums or Songs tab ──────────────────
  const { picked, start: startPicking, stop: stopPicking, toggle: togglePicked } = useSelection();
  const pickable: { id: string; name: string }[] =
    viewingOther || activeTab === 'liked' ? [] : activeTab === 'songs' ? songPlaylists : playlists;
  const pick = (id: string) => { if (picked) togglePicked(id); else startPicking(id); };

  async function deletePicked() {
    const ids = pickable.filter(p => picked?.has(p.id)).map(p => p.id);
    const remove = activeTab === 'songs' ? deleteSongPlaylist : deletePlaylist;
    stopPicking();
    let failed = 0;
    // One at a time: a failed one is put back where it was.
    for (const id of ids) if (!(await remove(id))) failed++;
    if (failed > 0) {
      Alert.alert(`Couldn't delete ${failed === 1 ? 'a playlist' : `${failed} playlists`}`, 'Check your connection and try again.');
    }
  }

  // ── Loading spinner for other user ────────────────────────────────────────
  if (loadingOther) {
    return (
      <View style={[s.root, { backgroundColor: colors.background, justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.tint} size="large" />
      </View>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <View {...closeKeyboardOnTap} style={[s.root, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: viewingOther ? 'Playlists' : 'My Playlists',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerRight: pickable.length > 0 && !picked
          ? () => <SelectButton colors={colors} onPress={() => startPicking()} />
          : undefined,
      }} />

      {/* Tab bar — always shown */}
      <FilterTabs
        tabs={[{ key: 'mine', label: 'Albums' }, { key: 'songs', label: 'Songs' }, { key: 'liked', label: 'Liked' }]}
        active={activeTab}
        onChange={tab => { stopPicking(); setActiveTab(tab); }}
        colors={colors}>
        {activeTab === 'liked' ? (
          <SearchToggle
            active={searchOpenLiked}
            colors={colors}
            onPress={() => {
              const next = !searchOpenLiked;
              setSearchOpenLiked(next);
              if (!next) setQueryLiked('');
              else setTimeout(() => searchInputLikedRef.current?.focus(), 50);
            }}
          />
        ) : (
          <SearchToggle
            active={searchOpen}
            colors={colors}
            onPress={() => {
              const next = !searchOpen;
              setSearchOpen(next);
              if (!next) setQuery('');
              else setTimeout(() => searchInputRef.current?.focus(), 50);
            }}
          />
        )}
      </FilterTabs>

      {/* New Playlist button — own user, My Playlists tab only */}
      {!viewingOther && activeTab === 'mine' && (
        <NewPlaylistButton
          label="New playlist"
          colors={colors}
          onPress={() => {
            if (!isPro && totalPlaylists >= FREE_PLAYLIST_LIMIT) { showPaywall('playlist_limit'); return; }
            setShowNewPlaylist(true);
          }}
          free={proLoaded && !isPro
            ? { used: totalPlaylists, limit: FREE_PLAYLIST_LIMIT, onUpgrade: () => showPaywall('playlist_counter') }
            : undefined}
        />
      )}

      {/* Search bar — toggled by magnifying glass */}
      {(activeTab === 'mine' || activeTab === 'songs') && searchOpen && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputRef}
            style={[s.searchInput, { color: colors.text }]}
            value={query}
            onChangeText={setQuery}
            placeholder="Search playlists…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}

      {/* ── Own user's playlists tab ────────────────────────────────────── */}
      {activeTab === 'mine' && !viewingOther && (
        <ScrollView contentContainerStyle={s.listWrap} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps={listTaps(query)} keyboardDismissMode="on-drag">
          {(() => {
            const q = query.trim().toLowerCase();
            const filtered = q ? playlists.filter(p => p.name.toLowerCase().includes(q)) : playlists;
            return filtered.length === 0 ? (
              q ? <EmptyList icon="list" title={`No playlists matching "${query}"`} colors={colors} />
              : !isRemoteLoaded ? <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
              : <EmptyCard
                  art="playlist"
                  style={s.emptyCard}
                  title="Make your first playlist"
                  sub="For a mood, a year or a run of favourites. New playlist at the top starts one."
                  colors={colors}
                />
            ) : (
              <>
                {filtered.map((playlist) => (
                  <PlaylistRow
                    key={playlist.id}
                    {...rowProps(playlist, ownAlbumMap)}
                    onPress={() => {
                      if (picked) togglePicked(playlist.id);
                      else router.push({ pathname: '/playlist-detail', params: { id: playlist.id } });
                    }}
                    onHold={() => pick(playlist.id)}
                    picked={picked?.has(playlist.id)}
                    colors={colors}
                  />
                ))}
              </>
            );
          })()}
        </ScrollView>
      )}

      {/* ── Other user's playlists tab ──────────────────────────────────── */}
      {activeTab === 'mine' && !!viewingOther && (
        <ScrollView contentContainerStyle={s.listWrap} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps={listTaps(query)} keyboardDismissMode="on-drag">
          {(() => {
            const q = query.trim().toLowerCase();
            const filtered = q ? otherPlaylists.filter(p => p.name.toLowerCase().includes(q)) : otherPlaylists;
            return filtered.length === 0 ? (
              q ? <EmptyList icon="list" title={`No playlists matching "${query}"`} colors={colors} />
              : <EmptyCard art="playlist" style={s.emptyCard} title="No playlists yet" sub="Album playlists they make show up here." colors={colors} />
            ) : (
              <>
                {filtered.map((playlist) => {
                  const likeState = playlistLikesMap.get(playlist.id) ?? { liked: false, count: 0 };
                  return (
                    <PlaylistRow
                      key={playlist.id}
                      {...rowProps(playlist, otherAlbumMap)}
                      onPress={() =>
                        router.push({
                          pathname: '/playlist-detail',
                          params: { id: playlist.id, userId: viewingOther },
                        })
                      }
                      colors={colors}
                      like={{ ...likeState, onPress: () => handleTogglePlaylistLike(playlist) }}
                    />
                  );
                })}
              </>
            );
          })()}
        </ScrollView>
      )}

      {/* ── Liked playlists tab (own + other user) ──────────────────────── */}
      {activeTab === 'liked' && searchOpenLiked && (
        <View style={[s.searchBar, { backgroundColor: colors.surface }]}>
          <FontAwesome name="search" size={14} color={colors.subtext} />
          <TextInput
            ref={searchInputLikedRef}
            style={[s.searchInput, { color: colors.text }]}
            value={queryLiked}
            onChangeText={setQueryLiked}
            placeholder="Search liked playlists…"
            placeholderTextColor={colors.subtext}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
        </View>
      )}
      {activeTab === 'liked' && (
        (viewingOther ? otherLikedLoading : likedLoading) ? (
          <View style={s.likedLoadingWrap}>
            <ActivityIndicator color={colors.tint} size="large" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={s.listWrap} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps={listTaps(queryLiked)} keyboardDismissMode="on-drag">
            {(() => {
              const q = queryLiked.trim().toLowerCase();
              const allEntries = viewingOther ? otherLikedEntries : likedEntries;
              const filteredEntries = q
                ? allEntries.filter(e =>
                    e.kind === 'featured'
                      ? e.pl.name.toLowerCase().includes(q)
                      : e.playlist.name.toLowerCase().includes(q)
                  )
                : allEntries;
              return filteredEntries.length === 0 ? (
              q ? <EmptyList icon="heart" title={`No playlists matching "${queryLiked}"`} colors={colors} />
              : <EmptyCard
                  art="likedPlaylist"
                  style={s.emptyCard}
                  title="No liked playlists yet"
                  sub={viewingOther ? 'Playlists they like show up here.' : 'Tap the heart on any playlist and it’s kept here.'}
                  action={viewingOther ? undefined : 'Browse playlists'}
                  onAction={() => router.navigate('/(tabs)/discover')}
                  colors={colors}
                />
            ) : (
              filteredEntries.map(entry =>
                entry.kind === 'song' ? (
                  <PlaylistRow
                    key={`song-${entry.playlist.id}`}
                    name={entry.playlist.name}
                    covers={handCovers(entry.playlist.songs.map(x => x.artworkUrl))}
                    by={entry.username}
                    count={entry.playlist.songs.length === 1 ? '1 song' : `${entry.playlist.songs.length} songs`}
                    icon="music"
                    onPress={() => router.push({ pathname: '/song-playlist-detail', params: { id: entry.playlist.id } })}
                    colors={colors}
                    like={viewingOther ? undefined : { liked: true, onPress: () => handleUnlikeSongPlaylist(entry.playlist) }}
                  />
                ) : entry.kind === 'featured' ? (
                  <PlaylistRow
                    key={`featured-${entry.pl.id}`}
                    name={entry.pl.name}
                    covers={handCovers(entry.pl.artworkUrls ?? [])}
                    by="Listend"
                    description={entry.pl.description}
                    onPress={() => router.push({ pathname: '/discover-featured-playlist', params: { id: entry.pl.id, name: entry.pl.name, emoji: entry.pl.emoji, description: entry.pl.description, artworkUrlsJson: JSON.stringify(entry.pl.artworkUrls ?? []) } } as any)}
                    colors={colors}
                    like={viewingOther ? undefined : { liked: true, onPress: () => handleUnlikeFeaturedPlaylist(entry.pl.id) }}
                  />
                ) : (
                  <PlaylistRow
                    key={entry.playlist.id}
                    {...rowProps(entry.playlist, viewingOther ? otherLikedAlbumMap : likedAlbumMap)}
                    by={entry.username}
                    onPress={() =>
                      router.push({
                        pathname: '/playlist-detail',
                        params: { id: entry.playlist.id, userId: entry.ownerId },
                      })
                    }
                    colors={colors}
                    like={viewingOther ? undefined : { liked: true, onPress: () => handleUnlikeLikedPlaylist(entry.playlist) }}
                  />
                )
              )
            );
            })()}
          </ScrollView>
        )
      )}

      {/* ── Song playlists tab ───────────────────────────────────────────── */}
      {activeTab === 'songs' && (
        <SongPlaylistsTab
          viewingUserId={viewingOther}
          albumPlaylistCount={playlists.length}
          query={query}
          colors={colors}
          isDark={isDark}
          picked={picked}
          onPick={viewingOther ? undefined : pick}
          onOpen={(id) => router.push({ pathname: '/song-playlist-detail', params: { id, ...(viewingOther && paramProTheme ? { proTheme: paramProTheme } : {}) } })}
        />
      )}

      {picked && (
        <SelectBar
          count={picked.size}
          noun="playlist"
          verb="Delete"
          only={picked.size === 1 ? pickable.find(p => picked.has(p.id))?.name : undefined}
          warning="Your albums, songs, ratings and reviews stay as they are. This can't be undone."
          colors={colors}
          onCancel={stopPicking}
          onRemove={deletePicked}
        />
      )}

      {/* New Playlist modal — own user only */}
      {!viewingOther && (
        <PlaylistFormModal
          visible={showNewPlaylist}
          title="New Playlist"
          submitLabel="Create Playlist"
          onClose={() => setShowNewPlaylist(false)}
          onSubmit={handleCreate}
          colors={colors}
        />
      )}
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root: { flex: 1 },

  // ── List ─────────────────────────────────────────────────────────────────────
  emptyCard: { marginHorizontal: 0, marginTop: 6 },
  listWrap: { padding: 16, paddingBottom: 48, gap: 12 },

  // ── Liked playlists loading ───────────────────────────────────────────────────
  likedLoadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  // ── Empty state ──────────────────────────────────────────────────────────────

  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginTop: 14, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },

});
