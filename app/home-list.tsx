import { useEffect, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { AlbumGridCard, cardWidth, COLS, GAP, PADDING } from '@/components/AlbumGridCard';
import { ChartHero, RankCorner } from '@/components/ListChrome';
import { MentionText } from '@/components/MentionText';
import { PlaylistThumb } from '@/components/PlaylistLook';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import type { CatalogAlbum, CatalogArtist, CatalogTrack } from '@/context/CatalogService';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useReviewSocial } from '@/hooks/useReviewSocial';
import { fetchHomeThisWeek } from '@/lib/homeData';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { openSongPage } from '@/lib/openSong';
import {
  ActivityTag, FA_PILL, FriendActivityItem, FriendEntry, HomeListKey, VolumeBadge,
  fetchFriendsActivity, fetchFriendsRecentListened, getHomeLists, openFriendActivity,
} from './(tabs)/index';

// The pages behind Home's "See all" links, laid out like Discover's.

const TITLES: Record<HomeListKey, string> = {
  albums:   'Most Listend Albums This Week',
  songs:    'Most Listend Songs This Week',
  artists:  'Most Listend Artists This Week',
  friends:  'Friends Recent Listend',
  activity: 'Friends Recent Activity',
};

async function fetchList(list: HomeListKey, userId?: string): Promise<unknown[]> {
  if (list === 'friends')  return userId ? fetchFriendsRecentListened(userId) : [];
  if (list === 'activity') return userId ? fetchFriendsActivity(userId) : [];
  return (await fetchHomeThisWeek(userId))[list] ?? [];
}

export default function HomeListScreen() {
  const params = useLocalSearchParams<{ list: string }>();
  const list: HomeListKey = params.list && params.list in TITLES ? (params.list as HomeListKey) : 'albums';
  // Keyed, so one list's rows are never drawn as another's.
  return <HomeList key={list} list={list} />;
}

function HomeList({ list }: { list: HomeListKey }) {
  const colors = Colors[useColorScheme() ?? 'light'];
  const { user } = useAuth();

  const [items, setItems] = useState<unknown[] | undefined>(() => getHomeLists(user?.id)[list]);
  useEffect(() => {
    // Home already has it unless this page was opened some other way.
    const shown = getHomeLists(user?.id)[list];
    if (shown?.length) { setItems(shown); return; }
    let cancelled = false;
    fetchList(list, user?.id)
      .then(rows => { if (!cancelled) setItems(rows); })
      .catch(err => { console.error(`[HomeList] ${list} failed:`, err?.message ?? err); if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [list, user?.id]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: TITLES[list], headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      {!items ? <ActivityIndicator color="#D4A017" style={{ marginTop: 48 }} />
        : items.length === 0 ? <Text style={[s.empty, { color: colors.subtext }]}>Nothing here yet.</Text>
        : list === 'friends' ? <FriendsList friends={items as FriendEntry[]} userId={user?.id} />
        : list === 'activity' ? <ActivityList items={items as FriendActivityItem[]} />
        : <ChartGrid list={list} items={items as ChartItem[]} />}
    </View>
  );
}

// ─── Charts ───────────────────────────────────────────────────────────────────

type ChartItem = CatalogAlbum | CatalogTrack | CatalogArtist;

function ChartGrid({ list, items }: { list: 'albums' | 'songs' | 'artists'; items: ChartItem[] }) {
  const { width } = useWindowDimensions();
  const scheme = useColorScheme();
  const colors = Colors[scheme ?? 'light'];
  const isDark = scheme === 'dark';
  const router = useRouter();
  const cw = cardWidth(width);
  const { loggedAlbums } = useAlbums();
  const loggedIds = new Set(loggedAlbums.map(a => a.id));

  function open(item: ChartItem) {
    if (list === 'albums') {
      const a = item as CatalogAlbum;
      router.push({ pathname: '/album-detail', params: { id: a.id, title: a.title, artist: a.artist, year: String(a.year), artworkUrl: a.artworkUrl } } as any);
    } else if (list === 'songs') {
      const t = item as CatalogTrack;
      openSongPage(router, { id: t.id, title: t.title, artist: t.artist, artworkUrl: t.artworkUrl, releaseDate: t.releaseDate, albumId: t.albumId, albumTitle: t.albumTitle, durationMs: t.durationMs });
    } else {
      const a = item as CatalogArtist;
      router.push({ pathname: '/artist-detail', params: { id: a.id, name: a.name, artworkUrl: a.artworkUrl } } as any);
    }
  }

  const first = items[0];
  return (
    <FlatList
      data={items.slice(1)}
      keyExtractor={item => item.id}
      numColumns={COLS}
      contentContainerStyle={s.grid}
      columnWrapperStyle={{ gap: GAP }}
      showsVerticalScrollIndicator={false}
      initialNumToRender={18}
      ListHeaderComponent={
        <ChartHero
          circle={list === 'artists'}
          title={'name' in first ? first.name : first.title}
          subtitle={'name' in first ? first.genre : first.artist}
          artworkUrl={first.artworkUrl}
          isDark={isDark}
          onPress={() => open(first)}
        />
      }
      renderItem={({ item, index }) => 'name' in item ? (
        <Pressable onPress={() => open(item)} style={({ pressed }) => ({ width: cw, alignItems: 'center', opacity: pressed ? 0.7 : 1 })}>
          <View>
            {item.artworkUrl
              ? <ExpoImage source={{ uri: item.artworkUrl }} style={{ width: cw, height: cw, borderRadius: cw / 2 }} contentFit="cover" cachePolicy="disk" transition={200} />
              : (
                <View style={[s.letter, { width: cw, height: cw, borderRadius: cw / 2, backgroundColor: isDark ? '#241811' : '#E6DDCF' }]}>
                  <Text style={{ fontSize: cw * 0.35, fontWeight: '700', color: colors.subtext }}>{item.name[0]?.toUpperCase()}</Text>
                </View>
              )}
            <RankCorner rank={index + 2} round />
          </View>
          <Text style={[s.artist, { color: colors.text }]} numberOfLines={1}>{item.name}</Text>
        </Pressable>
      ) : (
        <AlbumGridCard
          album={item}
          width={cw}
          rank={index + 2}
          isDark={isDark}
          isLogged={list === 'albums' && loggedIds.has(item.id)}
          textColor={colors.text}
          subColor={colors.subtext}
          onPress={() => open(item)}
        />
      )}
    />
  );
}

// ─── Friends Recent Listend ───────────────────────────────────────────────────

function FriendsList({ friends, userId }: { friends: FriendEntry[]; userId?: string }) {
  const scheme = useColorScheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const keyboardHeight = useAndroidKeyboardHeight();
  const social = useReviewSocial(friends.map(f => f.id), userId);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
      style={{ flex: 1, paddingBottom: keyboardHeight > 0 ? keyboardHeight + insets.bottom : 0 }}>
      <FlatList
        data={friends}
        keyExtractor={item => item.id}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 48 }}
        renderItem={({ item }) => <FriendRow friend={item} social={social} isDark={scheme === 'dark'} router={router} />}
      />
    </KeyboardAvoidingView>
  );
}

// ─── Friend's listen, with the review in full ─────────────────────────────────

function FriendRow({ friend, social, isDark, router }: {
  friend: FriendEntry;
  social: ReturnType<typeof useReviewSocial>;
  isDark: boolean;
  router: ReturnType<typeof useRouter>;
}) {
  const [open, setOpen] = useState(false);
  const c = useCoverCard(friend.artworkUrl, isDark);
  const liked = social.liked.has(friend.id);
  const toProfile = (username: string) => navigateToProfile(username, router);

  return (
    <View style={[s.card, { backgroundColor: c.bg }]}>
      {/* Album row */}
      <Pressable onPress={() => navigateToAlbum(router, { id: friend.albumId, title: friend.album, artist: friend.artist, year: friend.year, artworkUrl: friend.artworkUrl })} style={({ pressed }) => [s.topRow, { opacity: pressed ? 0.7 : 1 }]}>
        <ExpoImage source={{ uri: friend.artworkUrl }} style={s.art} contentFit="cover" cachePolicy="disk" transition={200} />
        <View style={s.albumInfo}>
          <Text style={[s.albumTitle, { color: c.text }]} numberOfLines={2}>{friend.album}</Text>
          <Text style={[s.albumArtist, { color: c.subtext }]} numberOfLines={1}>{[friend.artist, friend.year].filter(Boolean).join(' · ')}</Text>
          {friend.rating != null && (
            <View style={s.ratingRow}>
              <VolumeBadge rating={friend.rating} showNumber cover={c} />
            </View>
          )}
        </View>
      </Pressable>

      {/* Review text */}
      {friend.review ? (
        <Text style={[s.reviewText, { color: c.text }]}>
          <MentionText text={friend.review} onPress={toProfile} color={c.text} />
        </Text>
      ) : (
        <Text style={[s.reviewText, { color: c.subtext }]}>
          No written review.
        </Text>
      )}

      {/* Footer */}
      <View style={s.footer}>
        <Pressable
          style={s.userRow}
          onPress={() => toProfile(friend.user)}
          hitSlop={6}>
          <ProRing who={friend.user} size={26} on={c.bg}>
            <View style={[s.avatar, { backgroundColor: avatarColor(friend.user), overflow: 'hidden' }]}>
              {friend.avatarUrl
                ? <ExpoImage source={{ uri: friend.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                : <Text style={s.avatarLetter}>{(friend.handle ?? friend.user).replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>
              }
            </View>
          </ProRing>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Text style={[s.username, { color: c.text }]}>{friend.handle ?? `@${friend.user}`}</Text>
              {friend.isPro && <ProBadge size="xs" color={c.text} />}
            </View>
            <Text style={[s.listenedDate, { color: c.subtext }]}>Listend {friend.loggedDate}</Text>
          </View>
        </Pressable>
        <View style={s.footerActions}>
          <Pressable onPress={() => { social.loadComments(friend.id); setOpen(p => !p); }} accessibilityRole="button" accessibilityLabel="Comments" hitSlop={8} style={s.actionBtn}>
            <FontAwesome name={open ? 'comment' : 'comment-o'} size={16} color={c.text} />
            <Text style={[s.actionCount, { color: c.text }]}>{social.commentCount(friend.id)}</Text>
          </Pressable>
          <Pressable onPress={() => social.toggleLike(friend.id)} accessibilityRole="button" accessibilityLabel={liked ? 'Unlike review' : 'Like review'} hitSlop={8} style={s.actionBtn}>
            <FontAwesome name={liked ? 'heart' : 'heart-o'} size={16} color={c.text} />
            <Text style={[s.actionCount, { color: c.text }]}>{social.likeCount(friend.id)}</Text>
          </Pressable>
        </View>
      </View>

      {open && (
        <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
          <CommentsSection
            comments={social.comments(friend.id)}
            isDark={isDark}
            colors={{ text: c.text, subtext: c.subtext, background: c.bg, surface: c.chip }}
            accent={c.text}
            onAddComment={(...args) => social.addComment(friend.id, ...args)}
            onUsernamePress={toProfile}
            large
          />
        </View>
      )}
    </View>
  );
}

// ─── Friends Recent Activity ──────────────────────────────────────────────────

function activityRow(item: FriendActivityItem): { image: string | null; covers?: string[]; round?: boolean; name: string; sub: string | null } {
  switch (item.kind) {
    case 'top5':
      return { image: item.itemImageUrl, round: item.category === 'artists', name: item.itemName, sub: `Top 5 ${item.category.charAt(0).toUpperCase()}${item.category.slice(1)} · #${item.position}` };
    case 'likedArtist':
      return { image: item.artworkUrl, round: true, name: item.name, sub: null };
    case 'likedPlaylist':
      return {
        image: null, covers: item.artworkUrls, name: item.name,
        sub: item.targetId.startsWith('featured:') ? 'by Listend' : [item.ownerHandle && `by ${item.ownerHandle}`, item.count].filter(Boolean).join(' · ') || null,
      };
    case 'createdPlaylist':
      return { image: null, covers: item.artworkUrls, name: item.name, sub: item.count };
    case 'wantToListen':
      return { image: item.artworkUrl, name: item.title, sub: item.artist };
    case 'flippedRecord':
      return { image: item.artworkUrl, name: item.albumTitle, sub: item.albumArtist };
  }
}

function ActivityList({ items }: { items: FriendActivityItem[] }) {
  const scheme = useColorScheme();
  const colors = Colors[scheme ?? 'light'];
  const isDark = scheme === 'dark';
  const router = useRouter();
  const fallback = isDark ? '#3a2820' : '#E6DDCF';

  return (
    <FlatList
      data={items}
      keyExtractor={item => item.key}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingVertical: 8, paddingBottom: 48 }}
      renderItem={({ item }) => {
        const r = activityRow(item);
        const box = { width: 68, height: 68, borderRadius: r.round ? 34 : 10, flexShrink: 0 };
        const pill = FA_PILL[item.kind];
        return (
          <Pressable onPress={() => openFriendActivity(router, item)} style={({ pressed }) => [s.activity, { opacity: pressed ? 0.72 : 1 }]}>
            {r.covers ? <PlaylistThumb urls={r.covers} size={68} colors={{ fill: fallback, ink: colors.subtext }} />
              : r.image ? <ExpoImage source={{ uri: r.image }} style={box} contentFit="cover" cachePolicy="disk" />
              : (
                <View style={[box, s.letter, { backgroundColor: fallback }]}>
                  <Text style={{ color: colors.subtext, fontSize: 18, fontWeight: '700' }}>{r.name.charAt(0)}</Text>
                </View>
              )}
            <View style={{ flex: 1, gap: 2 }}>
              <Pressable onPress={() => navigateToProfile(item.friend.username ?? '', router)} hitSlop={6}>
                <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={1}>
                  <Text style={{ color: colors.text, fontWeight: '700' }}>{item.friend.handle}</Text> · {item.dateLabel}
                </Text>
              </Pressable>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 }} numberOfLines={1}>{r.name}</Text>
              {r.sub ? <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={1}>{r.sub}</Text> : null}
              <ActivityTag icon={pill.icon} label={pill.label} isDark={isDark} />
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const s = StyleSheet.create({
  empty:    { textAlign: 'center', marginTop: 48, fontSize: 14 },
  grid:     { padding: PADDING, paddingBottom: 48, rowGap: GAP },
  letter:   { alignItems: 'center', justifyContent: 'center' },
  artist:   { fontSize: 13, fontWeight: '700', marginTop: 6, textAlign: 'center' },
  activity: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, gap: 14 },

  card:         { borderRadius: 20, overflow: 'hidden' },
  topRow:       { flexDirection: 'row', gap: 12, padding: 14, paddingBottom: 10 },
  art:          { width: 84, height: 84, borderRadius: 10, flexShrink: 0 },
  albumInfo:    { flex: 1, gap: 4, paddingTop: 2 },
  albumTitle:   { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, lineHeight: 22 },
  albumArtist:  { fontSize: 13 },
  ratingRow:    { marginTop: 2 },
  reviewText:   { fontSize: 15, lineHeight: 21, fontWeight: '500', paddingHorizontal: 14, paddingBottom: 10 },
  footer:       { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 14, paddingTop: 2 },
  userRow:      { flexDirection: 'row', alignItems: 'center', gap: 8 },
  avatar:       { width: 26, height: 26, borderRadius: 13, justifyContent: 'center', alignItems: 'center' },
  avatarLetter: { color: '#fff', fontSize: 11, fontWeight: '700' },
  username:     { fontSize: 14, fontWeight: '700' },
  listenedDate: { fontSize: 11, marginTop: 1 },
  footerActions:{ flexDirection: 'row', gap: 18 },
  actionBtn:    { flexDirection: 'row', alignItems: 'center', gap: 5 },
  actionCount:  { fontSize: 14, fontWeight: '700' },
});
