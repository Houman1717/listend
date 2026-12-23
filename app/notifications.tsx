import {
  StyleSheet,
  View,
  Text,
  Pressable,
  FlatList,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { supabase } from '@/lib/supabase';
import { nameOrHandle } from '@/lib/userHandle';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { navigateToReviewNotification } from '@/lib/navigateToReviewNotification';
import { DM_NOTIFICATION_TYPES_FILTER } from '@/lib/directMessages';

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
};

// ─── Row ──────────────────────────────────────────────────────────────────────

const NOTIF_META: Record<NotificationItem['type'], { body: string; iconName: string; iconColor: string }> = {
  follow:          { body: 'started following you',        iconName: 'user-plus', iconColor: '#D4A017' },
  follow_request:  { body: 'requested to follow you',      iconName: 'user-plus', iconColor: '#D4A017' },
  follow_accepted: { body: 'accepted your follow request', iconName: 'check',     iconColor: '#D4A017' },
  message:       { body: 'sent you a message',       iconName: 'envelope',  iconColor: '#B8880F' },
  like_review:   { body: 'liked your review',        iconName: 'heart',     iconColor: '#D4A017' },
  like_playlist: { body: 'liked your playlist',      iconName: 'heart',     iconColor: '#D4A017' },
  like_comment:  { body: 'liked your comment',       iconName: 'heart',     iconColor: '#D4A017' },
  like_reply:    { body: 'liked your reply',         iconName: 'heart',     iconColor: '#D4A017' },
  like_message:  { body: 'liked your message',       iconName: 'heart',     iconColor: '#D4A017' },
  comment:       { body: 'commented on your review', iconName: 'comment',  iconColor: '#D4A017' },
  comment_reply: { body: 'replied to your comment',  iconName: 'comment',  iconColor: '#D4A017' },
  mention:       { body: 'mentioned you in a review', iconName: 'at',     iconColor: '#D4A017' },
  friend_activity: { body: 'logged an album',          iconName: 'music',    iconColor: '#D4A017' },
};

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
  colors: ReturnType<typeof themeToColors>;
}) {
  const initial = item.actorName.charAt(0).toUpperCase();
  const date = new Date(item.createdAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });
  const meta = NOTIF_META[item.type] ?? NOTIF_META.follow;

  return (
    <Pressable
      style={({ pressed }) => [
        n.row,
        !item.read && { backgroundColor: colors.isDark ? 'rgba(212,160,23,0.06)' : 'rgba(212,160,23,0.08)' },
        { opacity: pressed ? 0.72 : 1 },
      ]}
      onPress={onPress}>
      <Pressable onPress={onAvatarPress} hitSlop={4}>
        <View style={n.avatarWrap}>
          {item.actorAvatarUrl ? (
            <ExpoImage source={{ uri: item.actorAvatarUrl }} style={n.avatar}
              contentFit="cover" cachePolicy="disk"
            />
          ) : (
            <View style={[n.avatar, { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' }]}>
              <Text style={[n.avatarInitial, { color: colors.subtext }]}>{initial}</Text>
            </View>
          )}
          <View style={[n.typeBadge, { backgroundColor: meta.iconColor, borderColor: colors.background }]}>
            <FontAwesome name={meta.iconName as any} size={8} color="#fff" />
          </View>
        </View>
      </Pressable>
      <View style={n.info}>
        <Text style={[n.body, { color: colors.text }]} numberOfLines={2}>
          <Text style={n.actor}>{item.actorName}</Text>
          {' '}{item.detail ?? meta.body}
        </Text>
        <Text style={[n.date, { color: colors.subtext }]}>{date}</Text>
      </View>
      {item.type === 'follow_request' && (
        <View style={n.requestBtns}>
          <Pressable
            onPress={() => onRespond(true)}
            disabled={responding}
            style={({ pressed }) => [n.requestBtn, { backgroundColor: colors.tint, opacity: pressed || responding ? 0.6 : 1 }]}>
            <Text style={[n.requestBtnText, { color: '#fff' }]}>Confirm</Text>
          </Pressable>
          <Pressable
            onPress={() => onRespond(false)}
            disabled={responding}
            style={({ pressed }) => [n.requestBtn, { borderWidth: 1, borderColor: colors.border, opacity: pressed || responding ? 0.6 : 1 }]}>
            <Text style={[n.requestBtnText, { color: colors.text }]}>Delete</Text>
          </Pressable>
        </View>
      )}
      {!item.read && <View style={[n.dot, { backgroundColor: colors.tint }]} />}
    </Pressable>
  );
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function NotificationsScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const { markAllRead } = useNotifications();
  const colorScheme = useColorScheme();
  const { isPro, proTheme } = usePro();
  const colors = (isPro && proTheme && proTheme !== 'default')
    ? themeToColors(getProTheme(proTheme))
    : Colors[colorScheme ?? 'dark'];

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
    markAllRead();
  }, [user?.id]);

  async function load() {
    if (!user) return;
    setLoading(true);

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
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url')
      .in('id', actorIds);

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
        };
      }),
    );
    setLoading(false);
  }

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
        <View style={[n.emptyWrap, { backgroundColor: colors.background }]}>
          <View style={[n.emptyRing, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <FontAwesome name="bell-o" size={32} color={colors.tint} />
          </View>
          <Text style={[n.emptyTitle, { color: colors.text }]}>No notifications yet</Text>
          <Text style={[n.emptySub, { color: colors.subtext }]}>You'll see follows, follow requests, messages, and likes here.</Text>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Notifications', headerStyle: { backgroundColor: colors.background }, headerTintColor: colors.text, headerShadowVisible: false }} />
      <FlatList
        data={items}
        keyExtractor={(item, index) => `${item.id}-${index}`}
        style={{ flex: 1, backgroundColor: colors.background }}
        contentContainerStyle={n.list}
        showsVerticalScrollIndicator={false}
        ItemSeparatorComponent={() => <View style={[n.sep, { backgroundColor: colors.border }]} />}
        renderItem={({ item }) => (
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
        )}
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
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 13,
  },

  avatarWrap:    { position: 'relative', flexShrink: 0 },
  avatar:        { width: 48, height: 48, borderRadius: 24 },
  avatarInitial: { fontSize: 17, fontWeight: '700' },
  typeBadge: {
    position: 'absolute', bottom: 0, right: -2,
    width: 18, height: 18, borderRadius: 9,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1.5,
  },

  info:  { flex: 1, gap: 4 },
  body:  { fontSize: 14, lineHeight: 20 },
  actor: { fontWeight: '700' },
  date:  { fontSize: 12 },

  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  requestBtns:    { flexDirection: 'row', gap: 6, flexShrink: 0 },
  requestBtn:     { paddingHorizontal: 12, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  requestBtnText: { fontSize: 13, fontWeight: '600' },

  sep: { height: StyleSheet.hairlineWidth, marginLeft: 79 },

  emptyWrap: {
    flex: 1,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 40,
  },
  emptyRing: {
    width: 80, height: 80, borderRadius: 40,
    borderWidth: 1,
    justifyContent: 'center', alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginBottom: 8 },
  emptySub:   { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
