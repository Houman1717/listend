import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColorScheme } from '@/components/useColorScheme';
import { ActivityLine, ActivityStack, ActivityThumb, DayHeading } from '@/components/ActivityRows';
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
import { dayHeadings } from '@/lib/dayHeading';
import { fetchHomeThisWeek } from '@/lib/homeData';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { openSongPage } from '@/lib/openSong';
import {
  FriendActivityItem, FriendEntry, HomeListKey, VolumeBadge,
  fetchFriendsActivity, fetchFriendsRecentListened, friendActivityLook, getHomeLists, keepFriends, openFriendActivity,
} from './(tabs)/index';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import { useAppColors } from '@/hooks/useAppColors';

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
  const colors = useAppColors();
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

  // The charts are a week's worth, so only the friends pages have anything newer.
  const pull = usePullRefresh(async () => {
    if (!user?.id) return;
    const rows = await fetchList(list, user.id);
    keepFriends(user.id, list === 'friends' ? { friendsListened: rows as FriendEntry[] } : { friendsActivity: rows as FriendActivityItem[] });
    setItems(rows);
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: TITLES[list], headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      {!items ? <ActivityIndicator color={colors.tint} style={{ marginTop: 48 }} />
        : items.length === 0 ? <Text style={[s.empty, { color: colors.subtext }]}>Nothing here yet.</Text>
        : list === 'friends' ? <FriendsList friends={items as FriendEntry[]} userId={user?.id} pull={pull} />
        : list === 'activity' ? <ActivityList items={items as FriendActivityItem[]} pull={pull} />
        : <ChartGrid list={list} items={items as ChartItem[]} />}
    </View>
  );
}

type Pull = ReturnType<typeof usePullRefresh>;

// ─── Charts ───────────────────────────────────────────────────────────────────

type ChartItem = CatalogAlbum | CatalogTrack | CatalogArtist;

function ChartGrid({ list, items }: { list: 'albums' | 'songs' | 'artists'; items: ChartItem[] }) {
  const { width } = useWindowDimensions();
  const scheme = useColorScheme();
  const colors = useAppColors();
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
                <View style={[s.letter, { width: cw, height: cw, borderRadius: cw / 2, backgroundColor: colors.placeholder }]}>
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

function FriendsList({ friends, userId, pull }: { friends: FriendEntry[]; userId?: string; pull: Pull }) {
  const colors = useAppColors();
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
        refreshControl={pullControl(pull, colors.tint)}
        ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{ top: 16 }} />}
        ListHeaderComponentStyle={{ marginBottom: -14 }}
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

// This many of the same thing from one friend in a day fold into a single line.
const FOLD_AT = 3;

type ActivityRow =
  | { row: 'day';   key: string; label: string }
  | { row: 'stack'; key: string; items: FriendActivityItem[] }
  | { row: 'item';  key: string; item: FriendActivityItem };

/** A heading per day, like Recent Activity, with one friend's repeats folded unless opened. */
function toActivityRows(items: FriendActivityItem[], opened: Set<string>): ActivityRow[] {
  const heading = dayHeadings();
  // Playlists and Top 5 changes are each worth a line of their own.
  const stackKey = (x: FriendActivityItem) =>
    x.kind === 'wantToListen' || x.kind === 'likedArtist' || x.kind === 'flippedRecord' ? `${x.dateLabel}|${x.friend.id}|${x.kind}` : null;
  const stacks = new Map<string, FriendActivityItem[]>();
  for (const x of items) {
    const k = stackKey(x);
    if (k) stacks.set(k, [...(stacks.get(k) ?? []), x]);
  }
  const rows: ActivityRow[] = [];
  const done = new Set<string>();
  let day: string | null = null;
  for (const item of items) {
    if (item.dateLabel !== day) {
      day = item.dateLabel;
      rows.push({ row: 'day', key: `day-${day}`, label: heading(day) });
    }
    const k = stackKey(item);
    const same = k ? stacks.get(k)! : [];
    if (!k || same.length < FOLD_AT) { rows.push({ row: 'item', key: item.key, item }); continue; }
    if (done.has(k)) continue;
    done.add(k);
    rows.push({ row: 'stack', key: k, items: same });
    if (opened.has(k)) for (const x of same) rows.push({ row: 'item', key: x.key, item: x });
  }
  return rows;
}

function stackTitle(items: FriendActivityItem[]): string {
  const { kind, friend } = items[0];
  const n = items.length;
  return kind === 'flippedRecord' ? `${friend.handle} flipped ${n} records`
    : kind === 'likedArtist' ? `${friend.handle} liked ${n} artists`
    : `${friend.handle} wants to hear ${n} albums`;
}

function ActivityList({ items, pull }: { items: FriendActivityItem[]; pull: Pull }) {
  const colors = useAppColors();
  const router = useRouter();
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const rows = useMemo(() => toActivityRows(items, opened), [items, opened]);

  return (
    <FlatList
      data={rows}
      keyExtractor={r => r.key}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingVertical: 8, paddingBottom: 48 }}
      refreshControl={pullControl(pull, colors.tint)}
      ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{ top: 8 }} />}
      renderItem={({ item: r, index }) => {
        if (r.row === 'day') return <DayHeading label={r.label} colors={colors} first={index === 0} />;
        if (r.row === 'stack') {
          const looks = r.items.map(friendActivityLook);
          return (
            <ActivityStack
              title={stackTitle(r.items)}
              names={looks.map(l => l.name)}
              urls={looks.map(l => l.image).filter((u): u is string => !!u)}
              round={looks[0].round}
              open={opened.has(r.key)}
              colors={colors}
              onPress={() => setOpened(prev => {
                const next = new Set(prev);
                if (!next.delete(r.key)) next.add(r.key);
                return next;
              })}
            />
          );
        }
        const look = friendActivityLook(r.item);
        const { friend } = r.item;
        return (
          <ActivityLine
            thumb={look.covers
              ? <PlaylistThumb urls={look.covers} size={52} colors={{ fill: colors.surface, ink: colors.subtext }} />
              : <ActivityThumb url={look.image} round={look.round} label={look.name} colors={colors} />}
            title={look.name}
            sub={<>
              <Text style={{ color: colors.text, fontWeight: '700' }} onPress={() => navigateToProfile(friend.username ?? '', router)}>{friend.handle}</Text>
              {` · ${look.did}`}
            </>}
            colors={colors}
            onPress={() => openFriendActivity(router, r.item)}
          />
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
