import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ProRing } from '@/components/ProRing';
import { useRouter, Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { supabase } from '@/lib/supabase';
import { nameOrHandle } from '@/lib/userHandle';
import { DayHeading } from '@/components/ActivityRows';
import { textOn } from '@/lib/coverColor';
import { periodHeading } from '@/lib/dayHeading';
import { parseReviewTargetId, parseSongReviewTargetId, type ReviewTarget, type SongReviewTarget } from '@/lib/reviewTargets';
import { navigateToReviewNotification } from '@/lib/navigateToReviewNotification';
import { DM_NOTIFICATION_TYPES_FILTER } from '@/lib/directMessages';
import { useMemberColors, type AppColors } from '@/hooks/useAppColors';

// ─── Types ────────────────────────────────────────────────────────────────────

type NotificationItem = {
  id: string;
  type: 'follow' | 'follow_request' | 'follow_accepted' | 'message' | 'like_review' | 'like_playlist' | 'like_comment' | 'like_reply' | 'like_message' | 'comment' | 'comment_reply' | 'mention' | 'friend_activity';
  read: boolean;
  createdAt: string;
  actorId: string;
  actorName: string;
  actorUsername: string | null;
  actorAvatarUrl: string | null;
  targetId: string | null;
  commentId: string | null;
  /** Server-written line after the name, e.g. "reviewed Blonde · 9/10" (friend_activity). */
  detail: string | null;
  /** The album or song it's about. */
  cover: { url: string | null; title: string } | null;
};

// ─── Row ──────────────────────────────────────────────────────────────────────

const NOTIF_META: Record<NotificationItem['type'], { body: string; iconName: string; iconColor: string }> = {
  follow:          { body: 'started following you',        iconName: 'user-plus', iconColor: 'tint' },
  follow_request:  { body: 'requested to follow you',      iconName: 'user-plus', iconColor: 'tint' },
  follow_accepted: { body: 'accepted your follow request', iconName: 'check',     iconColor: 'tint' },
  message:       { body: 'sent you a message',       iconName: 'envelope',  iconColor: 'message' },
  like_review:   { body: 'liked your review',        iconName: 'heart',     iconColor: 'tint' },
  like_playlist: { body: 'liked your playlist',      iconName: 'heart',     iconColor: 'tint' },
  like_comment:  { body: 'liked your comment',       iconName: 'heart',     iconColor: 'tint' },
  like_reply:    { body: 'liked your reply',         iconName: 'heart',     iconColor: 'tint' },
  like_message:  { body: 'liked your message',       iconName: 'heart',     iconColor: 'tint' },
  comment:       { body: 'commented on your review', iconName: 'comment',  iconColor: 'tint' },
  comment_reply: { body: 'replied to your comment',  iconName: 'comment',  iconColor: 'tint' },
  mention:       { body: 'mentioned you in a review', iconName: 'at',     iconColor: 'tint' },
  friend_activity: { body: 'logged an album',          iconName: 'music',    iconColor: 'tint' },
};

// Rows about one of your reviews say which, e.g. "liked your review of NITROUS".
const NAMES_TITLE = new Set<NotificationItem['type']>(['like_review', 'comment', 'mention']);

type Row = { key: string; heading: string } | { key: string; item: NotificationItem };

/** The list under "Today", "This week", then a heading per month. */
function toRows(items: NotificationItem[]): Row[] {
  const rows: Row[] = [];
  let last = '';
  items.forEach((item, i) => {
    const heading = periodHeading(item.createdAt);
    if (heading !== last) { rows.push({ key: `h-${heading}`, heading }); last = heading; }
    rows.push({ key: `${item.id}-${i}`, item });
  });
  return rows;
}

/** Covers for the reviews these are about, by target id. Best effort: rows are fine without one. */
async function fetchCovers(targetIds: string[]): Promise<Map<string, { url: string | null; title: string }>> {
  const covers = new Map<string, { url: string | null; title: string }>();
  const albums = targetIds.map(parseReviewTargetId).filter((x): x is ReviewTarget => !!x);
  // A quote in a song key breaks PostgREST's `.in()` list, so those go without a cover.
  const songs  = targetIds.map(parseSongReviewTargetId).filter((x): x is SongReviewTarget => !!x && !x.songKey.includes('"'));
  const uniq = (list: string[]) => [...new Set(list)];
  const [albumRes, songRes] = await Promise.all([
    albums.length ? supabase.from('user_albums').select('user_id, spotify_id, title, artwork_url')
      .in('user_id', uniq(albums.map(a => a.userId))).in('spotify_id', uniq(albums.map(a => a.spotifyId))) : null,
    songs.length ? supabase.from('song_reviews').select('user_id, song_key, title, artwork_url')
      .in('user_id', uniq(songs.map(x => x.userId))).in('song_key', uniq(songs.map(x => x.songKey))) : null,
  ]);
  const byKey = new Map<string, { url: string | null; title: string }>();
  for (const row of (albumRes?.data ?? []) as any[]) byKey.set(`${row.user_id}|${row.spotify_id}`, { url: row.artwork_url ?? null, title: row.title ?? '' });
  for (const row of (songRes?.data ?? []) as any[]) byKey.set(`${row.user_id}|${row.song_key}`, { url: row.artwork_url ?? null, title: row.title ?? '' });
  for (const a of albums) { const c = byKey.get(`${a.userId}|${a.spotifyId}`); if (c) covers.set(a.targetId, c); }
  for (const x of songs)  { const c = byKey.get(`${x.userId}|${x.songKey}`);   if (c) covers.set(x.targetId, c); }
  return covers;
}

function NotifRow({
  item,
  onPress,
  onAvatarPress,
  onRespond,
  responding,
  colors,
}: {
  item: NotificationItem;
  onPress: () => void;
  onAvatarPress: () => void;
  onRespond: (accept: boolean) => void;
  responding: boolean;
  colors: AppColors;
}) {
  const initial = item.actorName.charAt(0).toUpperCase();
  const date = new Date(item.createdAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
  }).replace(' ', '\u00a0'); // never split over two lines
  const meta = NOTIF_META[item.type] ?? NOTIF_META.follow;

  return (
    <Pressable
      style={({ pressed }) => [
        n.row,
        !item.read && [n.unread, { backgroundColor: colors.surface }],
        { opacity: pressed ? 0.72 : 1 },
      ]}
      onPress={onPress}>
      <Pressable onPress={onAvatarPress} hitSlop={4}>
        <View style={n.avatarWrap}>
          <ProRing who={item.actorId} size={50}>
            {item.actorAvatarUrl ? (
              <ExpoImage source={{ uri: item.actorAvatarUrl }} style={n.avatar}
                contentFit="cover" cachePolicy="disk"
              />
            ) : (
              <View style={[n.avatar, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
                <Text style={[n.avatarInitial, { color: colors.subtext }]}>{initial}</Text>
              </View>
            )}
          </ProRing>
          <View style={[n.typeBadge, { backgroundColor: meta.iconColor.startsWith('#') ? meta.iconColor : meta.iconColor === 'message' && !colors.themed ? '#B8880F' : colors.tint, borderColor: colors.background }]}>
            <FontAwesome name={meta.iconName as any} size={10} color={meta.iconColor.startsWith('#') ? '#1A0F0A' : colors.onTint} />
          </View>
        </View>
      </Pressable>
      <View style={n.info}>
        <Text style={[n.body, { color: colors.text }]} numberOfLines={3}>
          <Text style={n.actor}>{item.actorName}</Text>
          {' '}{item.detail ?? meta.body}
          {!item.detail && item.cover?.title && NAMES_TITLE.has(item.type)
            ? <>{' of '}<Text style={n.about}>{item.cover.title}</Text></>
            : null}
          <Text style={[n.date, { color: colors.subtext }]}>{`  ${date}`}</Text>
        </Text>
      </View>
      {item.type === 'follow_request' && (
        <View style={n.requestBtns}>
          <Pressable
            onPress={() => onRespond(true)}
            disabled={responding}
            style={({ pressed }) => [n.requestBtn, { backgroundColor: colors.tint, opacity: pressed || responding ? 0.6 : 1 }]}>
            <Text style={[n.requestBtnText, { color: textOn(colors.tint) }]}>Confirm</Text>
          </Pressable>
          <Pressable
            onPress={() => onRespond(false)}
            disabled={responding}
            style={({ pressed }) => [n.requestBtn, { backgroundColor: colors.surface, opacity: pressed || responding ? 0.6 : 1 }]}>
            <Text style={[n.requestBtnText, { color: colors.text }]}>Delete</Text>
          </Pressable>
        </View>
      )}
      {item.cover?.url ? <ExpoImage source={{ uri: item.cover.url }} style={n.cover} contentFit="cover" cachePolicy="disk" /> : null}
      {!item.read && <View style={[n.dot, { backgroundColor: colors.tint }]} />}
    </Pressable>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function NotificationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { markAllRead } = useNotifications();
  const colors = useMemberColors();

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [respondingIds, setRespondingIds] = useState<Set<string>>(new Set());

  async function respondToRequest(item: NotificationItem, accept: boolean) {
    if (respondingIds.has(item.id)) return;
    setRespondingIds(prev => new Set(prev).add(item.id));
    const { error } = await supabase.rpc('respond_follow_request', { p_requester: item.actorId, p_accept: accept });
    setRespondingIds(prev => { const next = new Set(prev); next.delete(item.id); return next; });
    if (error) {
      console.error('[Notifications] respond_follow_request error:', error.message);
      Alert.alert('Something went wrong', 'Please try again.');
      return;
    }
    // Mirrors the server: accepting turns the row into "started following
    // you", declining removes it.
    setItems(prev => accept
      ? prev.map(i => (i.id === item.id ? { ...i, type: 'follow' } : i))
      : prev.filter(i => i.id !== item.id));
  }

  useEffect(() => {
    if (!user) return;
    load();
  }, [user?.id]);

  const pull = usePullRefresh(async () => { await load(true); });

  async function load(quiet = false) {
    if (!user) return;
    if (!quiet) setLoading(true);

    const fetchRows = (columns: string) => supabase
      .from('notifications')
      .select(columns)
      .eq('user_id', user.id)
      .not('type', 'in', DM_NOTIFICATION_TYPES_FILTER)
      .order('created_at', { ascending: false })
      .limit(50);
    let { data: rows, error } = await fetchRows('id, type, read, created_at, actor_id, target_id, comment_id, detail');
    // 42703 = no `detail` column yet (add-friend-activity-in-app.sql not run) —
    // never let that take the whole list down.
    if (error?.code === '42703') {
      ({ data: rows, error } = await fetchRows('id, type, read, created_at, actor_id, target_id, comment_id'));
    }

    if (error) {
      console.error('[Notifications] fetch error:', error.message);
      setLoading(false);
      return;
    }
    if (!rows || rows.length === 0) {
      setItems([]);
      setLoading(false);
      return;
    }

    const actorIds = [...new Set(rows.map((r: any) => r.actor_id).filter(Boolean))];
    const targetIds = [...new Set(rows.map((row: any) => row.target_id as string | null).filter((id): id is string => !!id))];
    const [{ data: profiles, error: profErr }, covers] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, display_name, username, avatar_url')
        .in('id', actorIds),
      fetchCovers(targetIds).catch(() => new Map<string, { url: string | null; title: string }>()),
    ]);

    // Refreshing: keep the names already up rather than turn everyone into "User".
    if (quiet && profErr) return;

    const profileMap = new Map((profiles ?? []).map((p: any) => [p.id, p]));

    setItems(
      rows.map((row: any) => {
        const prof = profileMap.get(row.actor_id);
        return {
          id:             row.id,
          type:           row.type,
          read:           row.read,
          createdAt:      row.created_at,
          actorId:        row.actor_id                         ?? '',
          actorName:      nameOrHandle(prof?.display_name, prof?.username, prof?.id, 'User'),
          actorUsername:  prof?.username                       ?? null,
          actorAvatarUrl: prof?.avatar_url                     ?? null,
          targetId:       row.target_id                        ?? null,
          commentId:      row.comment_id                        ?? null,
          detail:         row.detail                            ?? null,
          cover:          covers.get(row.target_id)             ?? null,
        };
      }),
    );
    setLoading(false);
    // Only once they're up, so new ones keep their highlight and one that
    // arrived meanwhile isn't cleared unseen.
    markAllRead((rows[0] as any).created_at);
  }

  const rows = useMemo(() => toRows(items), [items]);

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Notifications', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
        <View style={[n.center, { backgroundColor: colors.background }]}>
          <ActivityIndicator color={colors.tint} size="large" />
        </View>
      </>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <Stack.Screen options={{ title: 'Notifications', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
        <ScrollView
          style={{ flex: 1, backgroundColor: colors.background }}
          contentContainerStyle={n.emptyWrap}
          refreshControl={pullControl(pull, colors.tint)}>
          <PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} />
          <View style={[n.emptyRing, { backgroundColor: colors.surface }]}>
            <FontAwesome name="bell-o" size={32} color={colors.tint} />
          </View>
          <Text style={[n.emptyTitle, { color: colors.text }]}>No notifications yet</Text>
          <Text style={[n.emptySub, { color: colors.subtext }]}>You'll see follows, follow requests, messages, and likes here.</Text>
        </ScrollView>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Notifications', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <FlatList
        data={rows}
        keyExtractor={r => r.key}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={n.list}
        refreshControl={pullControl(pull, colors.tint)}
        ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{ top: 8 }} />}
        showsVerticalScrollIndicator={false}
        renderItem={({ item: r, index }) => {
          if ('heading' in r) return <DayHeading label={r.heading} colors={colors} first={index === 0} />;
          const { item } = r;
          return (
          <NotifRow
            item={item}
            colors={colors}
            responding={respondingIds.has(item.id)}
            onRespond={accept => respondToRequest(item, accept)}
            onAvatarPress={() => router.push({ pathname: '/user-profile', params: { userId: item.actorId } })}
            onPress={() => {
              if (item.type === 'message' || item.type === 'like_message') {
                router.push({ pathname: '/dm-conversation', params: { userId: item.actorId } });
              } else if ((item.type === 'friend_activity' || item.type === 'mention') && item.targetId) {
                navigateToReviewNotification(router, item.targetId, false);
              } else if ((item.type === 'like_review' || item.type === 'like_comment' || item.type === 'like_reply' || item.type === 'comment' || item.type === 'comment_reply') && item.targetId) {
                navigateToReviewNotification(router, item.targetId, item.type !== 'like_review', item.commentId ?? undefined);
              } else if (item.type === 'like_playlist' && item.targetId) {
                if (item.targetId.startsWith('featured:')) {
                  router.push({ pathname: '/discover-featured-playlist', params: { id: item.targetId.replace('featured:', '') } } as any);
                } else if (item.targetId.startsWith('song:')) {
                  router.push({ pathname: '/song-playlist-detail', params: { id: item.targetId.replace('song:', '') } } as any);
                } else {
                  router.push({ pathname: '/playlist-detail', params: { id: item.targetId } } as any);
                }
              } else {
                router.push({ pathname: '/user-profile', params: { userId: item.actorId } });
              }
            }}
          />
          );
        }}
      />
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const n = StyleSheet.create({
  list:   { paddingVertical: 8, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 13,
  },
  unread: { marginHorizontal: 8, paddingHorizontal: 8, marginVertical: 3, borderRadius: 18 },

  avatarWrap:    { position: 'relative', flexShrink: 0 },
  avatar:        { width: 50, height: 50, borderRadius: 25 },
  avatarInitial: { fontSize: 17, fontWeight: '700' },
  typeBadge: {
    position: 'absolute', bottom: 0, right: -2,
    width: 22, height: 22, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 2,
  },

  info:  { flex: 1, gap: 4 },
  body:  { fontSize: 15, lineHeight: 20 },
  actor: { fontWeight: '800' },
  about: { fontWeight: '700' },
  date:  { fontSize: 13 },
  cover: { width: 48, height: 48, borderRadius: 8, flexShrink: 0 },

  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  requestBtns:    { flexDirection: 'row', gap: 6, flexShrink: 0 },
  requestBtn:     { paddingHorizontal: 12, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  requestBtnText: { fontSize: 13, fontWeight: '700' },


  emptyWrap: {
    flexGrow: 1,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40,
  },
  emptyRing: {
    width: 80, height: 80, borderRadius: 40,
    justifyContent: 'center', alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 8 },
  emptySub:   { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
