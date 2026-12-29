import {
  StyleSheet,
  View,
  Text,
  FlatList,
  ActivityIndicator,
  TextInput,
  Alert,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useState, useCallback, useEffect, useRef } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Stack } from 'expo-router';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { EmptyList, FilterTabs, SearchToggle } from '@/components/ListChrome';
import { EmptyCard } from '@/components/EmptyCard';
import { ReListenCard } from '@/components/ReListenCard';
import { fetchAllRows } from '@/lib/supabaseQuery';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { useSongReviews } from '@/context/SongReviewsContext';
import { SongListenHistoryModal } from '@/components/SongListenHistoryModal';
import { fetchUserSongReviews, fetchUserSongReListens, songKey, type SongReview, type SongReListen } from '@/lib/songReviews';
import { openSongPage } from '@/lib/openSong';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';
import {
  AlbumListenHistoryModal, fetchAlbumListenHistory, withoutEntry, type AlbumHistoryData as HistoryModalData,
} from '@/components/AlbumListenHistoryModal';

// ─── Helpers ──────────────────────────────────────────────────────────────────

type Listen = { rating: number; listenedAt: string };

/** What each listen was given, oldest first. */
const scoresOf = (first: Listen, later: Listen[]) => [first, ...later]
  .sort((a, b) => new Date(a.listenedAt).getTime() - new Date(b.listenedAt).getTime())
  .map(l => l.rating);

// ─── Main Screen ──────────────────────────────────────────────────────────────

const COVER_COLORS = ['#2d5a27','#7a4a2e','#1a3018','#d4a017','#7a3a1a','#8b1a1a','#1a5a5a','#4a2818'];

export default function ReListenedScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const params      = useLocalSearchParams<{ userId?: string; proTheme?: string; tab?: string }>();
  const _themeKey = !params.userId ? ownProTheme : (params.proTheme ?? 'default');
  const colors = ((!params.userId ? isPro : !!params.proTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];
  const isDark      = colors.isDark;
  const router      = useRouter();
  const { user }    = useAuth();
  const { loggedAlbums, removeReListenEntry, isRemoteLoaded } = useAlbums();
  const { songReviews, songReListens } = useSongReviews();

  const viewingOther = params.userId && params.userId !== user?.id ? params.userId : null;
  const [tab, setTab] = useState<'albums' | 'songs'>(params.tab === 'songs' ? 'songs' : 'albums');

  // ── Songs tab ──────────────────────────────────────────────────────────────
  const [otherSongs,     setOtherSongs]     = useState<SongReview[] | null>(null);
  const [otherReListens, setOtherReListens] = useState<SongReListen[]>([]);
  const [songsFailed,    setSongsFailed]    = useState(false);
  const [historySong,    setHistorySong]    = useState<SongReview | null>(null);

  useEffect(() => {
    if (!viewingOther) return;
    let cancelled = false;
    Promise.all([fetchUserSongReviews(viewingOther), fetchUserSongReListens(viewingOther)]).then(([list, rls]) => {
      if (cancelled) return;
      if (!list) { setSongsFailed(true); return; }
      setOtherSongs(list);
      setOtherReListens(rls ?? []);
    });
    return () => { cancelled = true; };
  }, [viewingOther]);

  const reListenedSongs = (viewingOther ? (otherSongs ?? []) : songReviews)
    .filter(x => (x.reListenCount ?? 0) > 0)
    // Most played first; ties go to the latest.
    .sort((a, b) => (b.reListenCount ?? 0) - (a.reListenCount ?? 0) || (b.lastListenedAt ?? b.listenedAt).localeCompare(a.lastListenedAt ?? a.listenedAt));


  // For own profile: derive from context. For other user: fetch from Supabase.
  const [otherAlbums,    setOtherAlbums]    = useState<LoggedAlbum[]>([]);
  const [otherLoading,   setOtherLoading]   = useState(false);
  const [searchOpen,     setSearchOpen]     = useState(false);
  const [query,          setQuery]          = useState('');
  const searchRef = useRef<TextInput>(null);

  // Every re-listen's score, by album — the library only keeps the first and latest.
  const [albumReListens, setAlbumReListens] = useState<Map<string, Listen[]>>(new Map());
  const scoresUserId = viewingOther ?? user?.id;
  useEffect(() => {
    if (!scoresUserId) return;
    let cancelled = false;
    fetchAllRows<any>((from, to) => supabase
      .from('re_listens')
      .select('spotify_id, rating, listened_at')
      .eq('user_id', scoresUserId)
      .order('listened_at', { ascending: true })
      .range(from, to), 5)
      .then(rows => {
        if (cancelled || !rows) return;
        const map = new Map<string, Listen[]>();
        for (const r of rows) {
          const l = { rating: r.rating ?? 0, listenedAt: r.listened_at };
          const g = map.get(r.spotify_id);
          if (g) g.push(l); else map.set(r.spotify_id, [l]);
        }
        setAlbumReListens(map);
      });
    return () => { cancelled = true; };
  // Your own library changes when a re-listen is added or removed.
  }, [scoresUserId, viewingOther ? null : loggedAlbums]);

  useEffect(() => {
    if (!viewingOther) return;
    setOtherLoading(true);
    supabase
      .from('user_albums')
      .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at, re_listen_count')
      .eq('user_id', viewingOther)
      .eq('is_relistened', true)
      .not('listened_at', 'is', null)
      .then(({ data }) => {
        if (!data) { setOtherLoading(false); return; }
        // Fetch latest re-listen date per album
        supabase
          .from('re_listens')
          .select('spotify_id, listened_at')
          .eq('user_id', viewingOther)
          .order('listened_at', { ascending: false })
          .then(({ data: reData }) => {
            const latestReListenDate = new Map<string, string>();
            for (const r of (reData ?? []) as any[]) {
              if (!latestReListenDate.has(r.spotify_id)) {
                latestReListenDate.set(r.spotify_id, r.listened_at);
              }
            }
            const albums: LoggedAlbum[] = data.map((a, i) => ({
              id:             a.spotify_id,
              title:          a.title ?? '',
              artist:         a.artist ?? '',
              year:           a.year ?? 0,
              rating:         a.rating ?? 0,
              review:         a.review ?? undefined,
              dateLogged:     a.listened_at ?? new Date().toISOString(),
              artworkUrl:     a.artwork_url ?? undefined,
              coverColor:     COVER_COLORS[i % COVER_COLORS.length],
              reListenCount:  a.re_listen_count ?? 0,
              isRelistened:   true,
              lastListenedAt: latestReListenDate.get(a.spotify_id),
            }));
            albums.sort((a, b) => {
              const da = new Date(a.lastListenedAt ?? a.dateLogged).getTime();
              const db = new Date(b.lastListenedAt ?? b.dateLogged).getTime();
              return db - da;
            });
            setOtherAlbums(albums);
            setOtherLoading(false);
          });
      });
  }, [viewingOther]);

  // Most played first; ties go to the latest.
  const reListenedAlbums = [...(viewingOther ? otherAlbums : loggedAlbums.filter(a => a.isRelistened === true))].sort((a, b) => {
        const more = (b.reListenCount ?? 0) - (a.reListenCount ?? 0);
        if (more) return more;
        const da = new Date(a.lastListenedAt ?? a.dateLogged).getTime();
        const db = new Date(b.lastListenedAt ?? b.dateLogged).getTime();
        return db - da;
      });

  const displayAlbums = query.trim()
    ? reListenedAlbums.filter(a =>
        a.title.toLowerCase().includes(query.toLowerCase()) ||
        a.artist.toLowerCase().includes(query.toLowerCase())
      )
    : reListenedAlbums;

  const displaySongs = query.trim()
    ? reListenedSongs.filter(x =>
        x.title.toLowerCase().includes(query.toLowerCase()) ||
        x.artist.toLowerCase().includes(query.toLowerCase()) ||
        (x.albumTitle ?? '').toLowerCase().includes(query.toLowerCase())
      )
    : reListenedSongs;

  const targetUserId     = viewingOther ?? user?.id ?? '';

  const [historyData,    setHistoryData]    = useState<HistoryModalData | null>(null);
  const [loadingAlbumId, setLoadingAlbumId] = useState<string | null>(null);

  const handleAlbumPress = useCallback(async (album: LoggedAlbum) => {
    if (!targetUserId) return;
    setLoadingAlbumId(album.id);
    const entries = await fetchAlbumListenHistory(targetUserId, album.id);
    setLoadingAlbumId(null);
    if (entries) setHistoryData({ album, entries });
  }, [targetUserId]);

  return (
    <>
      <Stack.Screen options={{
        title: 'Re-listend',
        headerBackTitle: 'Back',
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />
      <View {...closeKeyboardOnTap} style={{ flex: 1, backgroundColor: colors.background }}>
        {/* Albums | Songs */}
        <FilterTabs
          tabs={[{ key: 'albums', label: 'Albums' }, { key: 'songs', label: 'Songs' }]}
          active={tab}
          onChange={setTab}
          colors={colors}>
          {(tab === 'albums' ? reListenedAlbums.length : reListenedSongs.length) > 0 && (
            <SearchToggle
              active={searchOpen}
              colors={colors}
              onPress={() => {
                const next = !searchOpen;
                setSearchOpen(next);
                if (!next) setQuery('');
                else setTimeout(() => searchRef.current?.focus(), 50);
              }}
            />
          )}
        </FilterTabs>
        {searchOpen && (
          <View style={[ss.searchBar, { backgroundColor: colors.surface }]}>
            <FontAwesome name="search" size={14} color={colors.subtext} />
            <TextInput
              ref={searchRef}
              style={[ss.searchInput, { color: colors.text }]}
              value={query}
              onChangeText={setQuery}
              placeholder={tab === 'albums' ? 'Search albums…' : 'Search songs…'}
              placeholderTextColor={colors.subtext}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              clearButtonMode="while-editing"
            />
          </View>
        )}
        {tab === 'albums' ? (
        <FlatList
          data={displayAlbums}
          keyboardShouldPersistTaps={listTaps(query)}
          keyboardDismissMode="on-drag"
          keyExtractor={item => item.id}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: 40 }}
          ListEmptyComponent={
            otherLoading ? null : (
              query.trim() ? <EmptyList icon="repeat" title="No albums found" colors={colors} />
              : !viewingOther && !isRemoteLoaded ? <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
              : <EmptyCard
                  art="relisten"
                  title="No re-listens yet"
                  sub={viewingOther ? 'Albums they play again show up here.' : 'Played an album again? Tap Re-listen on its page and it’s counted here.'}
                  action={viewingOther ? undefined : loggedAlbums.length > 0 ? 'Pick an album' : 'Log your first album'}
                  onAction={() => router.push(loggedAlbums.length > 0 ? '/my-listend' : '/first-albums?source=home_card')}
                  colors={colors}
                />
            )
          }
          renderItem={({ item }) => (
            <ReListenCard
              artworkUrl={item.artworkUrl}
              title={item.title}
              artist={item.artist}
              listens={(item.reListenCount ?? 0) + 1}
              scores={albumReListens.has(item.id)
                ? scoresOf({ rating: item.rating, listenedAt: item.dateLogged }, albumReListens.get(item.id)!)
                : []}
              isDark={isDark}
              loading={loadingAlbumId === item.id}
              onPress={() => handleAlbumPress(item)}
            />
          )}
        />
        ) : (
          <FlatList
            data={displaySongs}
            keyboardShouldPersistTaps={listTaps(query)}
            keyboardDismissMode="on-drag"
            keyExtractor={item => songKey(item.title, item.artist)}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 40 }}
            ListEmptyComponent={
              viewingOther && !otherSongs && !songsFailed ? (
                <ActivityIndicator color={colors.tint} style={{ marginTop: 60 }} />
              ) : (
                songsFailed || query.trim() ? <EmptyList icon="repeat" title={songsFailed ? "Couldn't load songs" : 'No songs found'} colors={colors} />
                : <EmptyCard
                    art="relisten"
                    title="No song re-listens yet"
                    sub={viewingOther ? 'Songs they play again show up here.' : 'Tap Re-listen on a song you’ve logged, or re-rate the tracks when you re-listen an album.'}
                    action={viewingOther ? undefined : 'Go to My Songs'}
                    onAction={() => router.push('/my-songs')}
                    colors={colors}
                  />
              )
            }
            renderItem={({ item }) => (
              <ReListenCard
                artworkUrl={item.artworkUrl}
                title={item.title}
                artist={item.artist}
                listens={(item.reListenCount ?? 0) + 1}
                scores={scoresOf(
                  { rating: item.firstRating ?? item.rating, listenedAt: item.listenedAt },
                  (viewingOther ? otherReListens : songReListens).filter(r => r.songKey === songKey(item.title, item.artist)),
                )}
                isDark={isDark}
                onPress={() => setHistorySong(item)}
              />
            )}
          />
        )}
      </View>

      {historySong && (
        <SongListenHistoryModal
          song={viewingOther ? historySong : (songReviews.find(x => x.songId === historySong.songId) ?? historySong)}
          reListens={viewingOther
            ? otherReListens.filter(r => r.songKey === songKey(historySong.title, historySong.artist))
            : undefined}
          isDark={isDark}
          colors={colors}
          onClose={() => setHistorySong(null)}
          onSongPress={() => {
            const song = historySong;
            setHistorySong(null);
            openSongPage(router, { id: song.songId, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, albumId: song.albumId, albumTitle: song.albumTitle, durationMs: song.durationMs });
          }}
        />
      )}

      {historyData && (
        <AlbumListenHistoryModal
          data={historyData}
          isDark={isDark}
          colors={colors}
          onClose={() => setHistoryData(null)}
          onAlbumPress={() => {
            const album = historyData.album;
            setHistoryData(null);
            navigateToAlbum(router, album);
          }}
          onDeleteEntry={!viewingOther ? (entry) => {
            Alert.alert(
              'Delete Re-listen',
              'Remove this re-listen entry? This can\'t be undone.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: async () => {
                    await removeReListenEntry(historyData.album.id, entry.listenedAt);
                    setHistoryData(prev => {
                      if (!prev) return null;
                      const entries = withoutEntry(prev.entries, entry);
                      return entries.length === 0 ? null : { ...prev, entries };
                    });
                  },
                },
              ]
            );
          } : undefined}
        />
      )}
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const ss = StyleSheet.create({
  searchBar: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 14,
    borderRadius: 18,
  },
  searchInput: { flex: 1, fontSize: 16, height: 44 },
});
