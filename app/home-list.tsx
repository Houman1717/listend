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
import { ActivityCard, ActivityLine, ActivityStack, DayHeading } from '@/components/ActivityRows';
import { AlbumGridCard, cardWidth, COLS, GAP, PADDING } from '@/components/AlbumGridCard';
import { ChartHero, RankCorner } from '@/components/ListChrome';
import { MentionText } from '@/components/MentionText';
import { ProBadge } from '@/components/ProBadge';
import { LikedBy } from '@/components/LikedBy';
import { ProRing } from '@/components/ProRing';
import { CommentsSection, avatarColor } from '@/components/ReviewComments';
import { useAlbums } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import type { CatalogAlbum, CatalogArtist, CatalogTrack } from '@/context/CatalogService';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useReviewSocial, type ReviewSocial } from '@/hooks/useReviewSocial';
import { dayHeadings } from '@/lib/dayHeading';
import { fetchHomeThisWeek } from '@/lib/homeData';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { navigateToProfile } from '@/lib/navigateToProfile';
import { openSongPage } from '@/lib/openSong';
import { loadReviews } from '@/lib/reviewSocial';
import {
  FriendEntry, HomeListKey, VolumeBadge, fetchFriendsRecentListened, getHomeLists, keepFriends,
} from './(tabs)/index';
import { FriendActivityThumb, useOpenFriendActivity } from '@/components/FriendsFeed';
import { fetchFriendsActivity, friendActivityLook, leadSong, type FriendActivityItem, type FriendProfile } from '@/lib/friendsFeed';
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
    if (list === 'friends') loadReviews((rows as FriendEntry[]).map(f => f.id), true);
    keepFriends(user.id, list === 'friends' ? { friendsListened: rows as FriendEntry[] } : { friendsActivity: rows as FriendActivityItem[] });
    setItems(rows);
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Stack.Screen options={{ title: TITLES[list], headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      {!items ? <ActivityIndicator color={colors.tint} style={{ marginTop: 48 }} />
        : items.length === 0 ? <Text style={[s.empty, { color: colors.subtext }]}>Nothing here yet.</Text>
        : list === 'friends' ? <FriendsList friends={items as FriendEntry[]} pull={pull} />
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

function FriendsList({ friends, pull }: { friends: FriendEntry[]; pull: Pull }) {
  const colors = useAppColors();
  const scheme = useColorScheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const headerHeight = useHeaderHeight();
  const keyboardHeight = useAndroidKeyboardHeight();
  const social = useReviewSocial(friends.map(f => f.id));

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
        extraData={social}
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
  social: ReviewSocial;
  isDark: boolean;
  router: ReturnType<typeof useRouter>;
}) {
  const [open, setOpen] = useState(false);
  const c = useCoverCard(friend.artworkUrl, isDark);
  const { liked, count } = social.likeState(friend.id);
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
            <Text style={[s.actionCount, { color: c.text }]}>{count}</Text>
          </Pressable>
        </View>
      </View>

      <LikedBy targetId={friend.id} likes={{ liked, count }} colors={{ text: c.text, subtext: c.subtext, background: c.bg, surface: c.bg }} style={{ marginHorizontal: 14, marginTop: -6, marginBottom: 12 }} />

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

type FriendDay = {
  key: string;
  friend: FriendProfile;
  /** What goes on their card; an array is one line that opens up. */
  lines: (FriendActivityItem | FriendActivityItem[])[];
  /** Each gets a card of its own, in its cover's colour. */
  reviews: Extract<FriendActivityItem, { kind: 'songReview' }>[];
};
type ActivityRow = { row: 'day'; key: string; label: string } | ({ row: 'friend' } & FriendDay);

/** A heading per day, then each friend's day together, whoever did something last first. */
function toActivityRows(items: FriendActivityItem[]): ActivityRow[] {
  const heading = dayHeadings();
  const rows: ActivityRow[] = [];
  const days = new Map<string, FriendDay>();
  let day: string | null = null;
  for (const item of items) {
    if (item.dateLabel !== day) {
      day = item.dateLabel;
      rows.push({ row: 'day', key: `day-${day}`, label: heading(day) });
    }
    const key = `${day}|${item.friend.id}`;
    let group = days.get(key);
    if (!group) {
      group = { key, friend: item.friend, lines: [], reviews: [] };
      days.set(key, group);
      rows.push({ row: 'friend', ...group });
    }
    if (item.kind === 'songReview') group.reviews.push(item);
    else group.lines.push(item.kind === 'top5Update' ? item.changes : item);
  }
  // The rows share these arrays, so they're folded in place.
  for (const { lines } of days.values()) {
    for (const kind of ['wantToListen', 'likedArtist', 'flippedRecord'] as const) {
      const same = lines.filter((x): x is FriendActivityItem => !Array.isArray(x) && x.kind === kind);
      if (same.length < FOLD_AT) continue;
      lines[lines.indexOf(same[0])] = same;
      for (const x of same.slice(1)) lines.splice(lines.indexOf(x), 1);
    }
  }
  return rows;
}

function stackTitle([first, ...rest]: FriendActivityItem[]): string {
  const n = rest.length + 1;
  return first.kind === 'top5' ? `Updated their Top 5 ${first.category}`
    : first.kind === 'flippedRecord' ? `Flipped ${n} records`
    : first.kind === 'likedArtist' ? `Liked ${n} artists`
    : `Wants to hear ${n} albums`;
}

function FriendHeader({ friend, on, text, badge, style }: { friend: FriendProfile; on: string; text: string; badge?: string; style?: object }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/user-profile', params: { userId: friend.id } })}
      hitSlop={6}
      style={({ pressed }) => [s.friend, style, { opacity: pressed ? 0.7 : 1 }]}>
      <ProRing who={friend.id} size={32} on={on}>
        <View style={[s.friendPic, { backgroundColor: avatarColor(friend.username ?? friend.id) }]}>
          {friend.avatarUrl
            ? <ExpoImage source={{ uri: friend.avatarUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
            : <Text style={s.avatarLetter}>{friend.handle.replace(/^@/, '')[0]?.toUpperCase() ?? '?'}</Text>}
        </View>
      </ProRing>
      <Text style={[s.friendName, { color: text }]} numberOfLines={1}>{friend.handle}</Text>
      {friend.isPro && <ProBadge size="xs" color={badge} />}
    </Pressable>
  );
}

function FriendDayCard({ day, open }: { day: FriendDay; open: (item: FriendActivityItem) => void }) {
  const colors = useAppColors();
  const [opened, setOpened] = useState<Set<string>>(new Set());
  // Badge rings and empty covers are drawn against the card, not the page.
  const onCard = { ...colors, background: colors.surface, surface: colors.placeholder };

  const line = (item: FriendActivityItem) => {
    const look = friendActivityLook(item);
    return (
      <ActivityLine
        key={item.key}
        thumb={<FriendActivityThumb look={look} colors={onCard} />}
        title={look.name}
        sub={[look.short ?? look.did, look.sub].filter(Boolean).join(' · ')}
        colors={onCard}
        onPress={() => open(item)}
      />
    );
  };

  return (
    <>
      {day.lines.length > 0 && (
        <View style={[s.friendCard, { backgroundColor: colors.surface }]}>
          <FriendHeader friend={day.friend} on={colors.surface} text={colors.text} style={{ marginHorizontal: 16, marginBottom: 4 }} />
          {day.lines.map(x => {
            if (!Array.isArray(x)) return line(x);
            const key = x[0].kind === 'top5' ? `top5-${x[0].category}` : x[0].kind;
            const looks = x.map(friendActivityLook);
            return (
              <View key={key}>
                <ActivityStack
                  title={stackTitle(x)}
                  names={looks.map(l => l.name)}
                  urls={looks.map(l => l.image).filter((u): u is string => !!u)}
                  round={looks[0].round}
                  open={opened.has(key)}
                  colors={onCard}
                  onPress={() => setOpened(prev => {
                    const next = new Set(prev);
                    if (!next.delete(key)) next.add(key);
                    return next;
                  })}
                />
                {opened.has(key) && x.map(line)}
              </View>
            );
          })}
        </View>
      )}
      {day.reviews.map(item => {
        const look = friendActivityLook(item);
        const lead = leadSong(item.songs);
        const one = item.songs.length === 1;
        return (
          <ActivityCard
            key={item.key}
            top={c => <FriendHeader friend={day.friend} on={c.bg} text={c.text} badge={c.text} />}
            label={look.did}
            artworkUrl={look.image ?? undefined} title={look.name} artist={look.sub ?? ''}
            rating={one ? lead.rating : 0}
            review={one ? lead.review : `${lead.title}: ${lead.review}`}
            isDark={colors.isDark}
            onPress={() => open(item)}
          />
        );
      })}
    </>
  );
}

function ActivityList({ items, pull }: { items: FriendActivityItem[]; pull: Pull }) {
  const colors = useAppColors();
  const activity = useOpenFriendActivity();
  const rows = useMemo(() => toActivityRows(items), [items]);

  return (
    <>
      <FlatList
        data={rows}
        keyExtractor={r => r.key}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingVertical: 8, paddingBottom: 48 }}
        refreshControl={pullControl(pull, colors.tint)}
        ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{ top: 8 }} />}
        renderItem={({ item: r, index }) => r.row === 'day'
          ? <DayHeading label={r.label} colors={colors} first={index === 0} />
          : <FriendDayCard day={r} open={activity.open} />}
      />
      {activity.page}
    </>
  );
}

const s = StyleSheet.create({
  empty:    { textAlign: 'center', marginTop: 48, fontSize: 14 },
  grid:     { padding: PADDING, paddingBottom: 48, rowGap: GAP },
  letter:   { alignItems: 'center', justifyContent: 'center' },
  artist:   { fontSize: 13, fontWeight: '700', marginTop: 6, textAlign: 'center' },

  friendCard:   { borderRadius: 20, marginHorizontal: 16, marginVertical: 6, paddingTop: 14, paddingBottom: 8 },
  friend:       { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start' },
  friendPic:    { width: 32, height: 32, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  friendName:   { flexShrink: 1, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },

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
