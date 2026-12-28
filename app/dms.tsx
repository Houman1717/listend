import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { useState, useCallback, useEffect, useRef } from 'react';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { useNotifications } from '@/context/NotificationsContext';
import { supabase } from '@/lib/supabase';
import { nameOrHandle } from '@/lib/userHandle';
import { DM_NOTIFICATION_TYPES } from '@/lib/directMessages';
import { ProBadge } from '@/components/ProBadge';
import { ProRing } from '@/components/ProRing';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useProfileColors } from '@/hooks/useAppColors';

// ─── Types ────────────────────────────────────────────────────────────────────

type Message = {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string | null;
  type: string;
  album_data: any;
  created_at: string;
};

type Conversation = {
  partnerId: string;
  partnerName: string;
  partnerUsername: string | null;
  partnerAvatarUrl: string | null;
  partnerIsPro: boolean;
  lastMessage: Message;
};

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function DMsScreen() {
  const colors = useProfileColors();

  const { user } = useAuth();
  const router   = useRouter();
  const { unreadDMCount } = useNotifications();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading,       setLoading]       = useState(true);
  // Partners with an unread DM notification (message or message like) — the
  // same rows that drive the DMs dot, cleared by markMessagesRead when the
  // conversation is opened.
  const [unreadPartnerIds, setUnreadPartnerIds] = useState<Set<string>>(new Set());
  // Partner → when they last liked one of your messages, while still unread.
  const [unreadLikeAt, setUnreadLikeAt] = useState<Map<string, string>>(new Map());

  const hasList = useRef(false);
  const pull = usePullRefresh(() => loadConversations(true));
  useFocusEffect(
    useCallback(() => {
      // Quiet once there's a list, so coming back from a chat doesn't blank it.
      loadConversations(hasList.current);
    }, [user])
  );

  // A DM arriving while this screen is open bumps the count — reload quietly
  // so the new conversation surfaces at the top, marked unread.
  const lastDMCount = useRef(unreadDMCount);
  useEffect(() => {
    if (unreadDMCount > lastDMCount.current) loadConversations(true);
    lastDMCount.current = unreadDMCount;
  }, [unreadDMCount]);

  async function loadUnreadPartners(uid: string) {
    const { data, error } = await supabase
      .from('notifications')
      .select('actor_id, type, created_at')
      .eq('user_id', uid)
      .in('type', DM_NOTIFICATION_TYPES)
      .eq('read', false);
    // A failed read keeps the last known state rather than marking everything read.
    if (error) {
      console.error('[DMs] unread fetch error:', error.message);
      return;
    }
    setUnreadPartnerIds(new Set((data ?? []).map((r: any) => r.actor_id as string)));
    const likes = new Map<string, string>();
    for (const r of (data ?? []) as { actor_id: string; type: string; created_at: string }[]) {
      if (r.type !== 'like_message') continue;
      const prev = likes.get(r.actor_id);
      if (!prev || r.created_at > prev) likes.set(r.actor_id, r.created_at);
    }
    setUnreadLikeAt(likes);
  }

  async function loadConversations(silent = false) {
    if (!user) return;
    if (!silent) setLoading(true);

    loadUnreadPartners(user.id);

    const { data: msgs, error: msgsErr } = await supabase
      .from('messages')
      .select('*')
      .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
      .order('created_at', { ascending: false });

    if (msgsErr) {
      console.error('[DMs] messages fetch error:', msgsErr);
      setLoading(false);
      return;
    }

    const convMap = new Map<string, Message>();
    for (const msg of msgs ?? []) {
      const partnerId = msg.sender_id === user.id ? msg.receiver_id : msg.sender_id;
      if (!convMap.has(partnerId)) convMap.set(partnerId, msg);
    }

    if (convMap.size === 0) {
      setConversations([]);
      setLoading(false);
      return;
    }

    // Filter out blocked partners (both directions)
    const [blockedByMe, blockedByThem] = await Promise.all([
      supabase.from('blocked_users').select('blocked_id').eq('blocker_id', user.id),
      supabase.from('blocked_users').select('blocker_id').eq('blocked_id', user.id),
    ]);
    // Refreshing: a failed read mustn't bring blocked people back or lose names.
    if (silent && (blockedByMe.error || blockedByThem.error)) return;
    const blockedIds = new Set<string>([
      ...(blockedByMe.data ?? []).map((r: any) => r.blocked_id as string),
      ...(blockedByThem.data ?? []).map((r: any) => r.blocker_id as string),
    ]);

    const partnerIds = Array.from(convMap.keys()).filter(id => !blockedIds.has(id));

    if (partnerIds.length === 0) {
      setConversations([]);
      setLoading(false);
      return;
    }

    const { data: profiles, error: profErr } = await supabase
      .from('profiles')
      .select('id, display_name, username, avatar_url, is_pro')
      .in('id', partnerIds);

    if (profErr) console.error('[DMs] profiles fetch error:', profErr);
    if (profErr && silent) return;

    const profileMap = new Map((profiles ?? []).map(p => [p.id, p]));

    const convs: Conversation[] = partnerIds
      .map(partnerId => {
        const profile = profileMap.get(partnerId);
        return {
          partnerId,
          partnerName:      nameOrHandle(profile?.display_name, profile?.username, profile?.id, 'Unknown'),
          partnerUsername:  profile?.username  ?? null,
          partnerAvatarUrl: profile?.avatar_url ?? null,
          partnerIsPro:     !!(profile as any)?.is_pro,
          lastMessage: convMap.get(partnerId)!,
        };
      })
      .sort((a, b) =>
        new Date(b.lastMessage.created_at).getTime() -
        new Date(a.lastMessage.created_at).getTime()
      );

    hasList.current = true;
    setConversations(convs);
    setLoading(false);
  }

  function sharedCover(msg: Message): string | null {
    return msg.type === 'album' || msg.type === 'song' ? msg.album_data?.artworkUrl ?? null : null;
  }

  function previewText(msg: Message): string {
    if ((msg.type === 'album' || msg.type === 'song') && msg.album_data) {
      return msg.album_data.title;
    }
    return msg.content ?? '';
  }

  // ── Render ───────────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }} />
        <CoverStatusBar cover={colors} />
        <ActivityIndicator color={colors.tint} size="large" />
      </View>
    );
  }

  return (
    <>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        contentStyle: { backgroundColor: colors.background },
      }} />
      <CoverStatusBar cover={colors} />
    <FlatList
      style={[s.container, { backgroundColor: colors.background }]}
      data={conversations}
      keyExtractor={item => item.partnerId}
      contentContainerStyle={conversations.length === 0 ? s.centerContent : { paddingBottom: 40 }}
      refreshControl={pullControl(pull, colors.tint)}
      ListHeaderComponent={<PullRecord refreshing={pull.refreshing} disc={colors.text} label={colors.tint} inList={{}} />}
      ListEmptyComponent={() => (
        <View style={s.emptyWrap}>
          <View style={[s.emptyIconRing, { backgroundColor: colors.surface }]}>
            <FontAwesome name="comments" size={36} color={colors.tint} />
          </View>
          <Text style={[s.emptyTitle, { color: colors.text }]}>No conversations yet</Text>
          <Text style={[s.emptySub, { color: colors.subtext }]}>
            When friends message you,{'\n'}they'll show up here.
          </Text>
        </View>
      )}
      renderItem={({ item }) => {
        const initial = item.partnerName.charAt(0).toUpperCase();
        // A like newer than the last message is the latest thing in the chat —
        // it shows as the preview and counts as unread even if you sent last.
        const likeAt  = unreadLikeAt.get(item.partnerId);
        const likeIsLatest = !!likeAt && new Date(likeAt).getTime() > new Date(item.lastMessage.created_at).getTime();
        const unread  = likeIsLatest || (unreadPartnerIds.has(item.partnerId) && item.lastMessage.sender_id !== user?.id);
        return (
          <Pressable
            style={({ pressed }) => [s.row, unread && [s.unread, { backgroundColor: colors.surface }], { opacity: pressed ? 0.7 : 1 }]}
            onPress={() => {
              // Clear locally now; the conversation screen marks it read server-side.
              if (unread) {
                setUnreadPartnerIds(prev => { const next = new Set(prev); next.delete(item.partnerId); return next; });
                setUnreadLikeAt(prev => { const next = new Map(prev); next.delete(item.partnerId); return next; });
              }
              router.push({
                pathname: '/dm-conversation',
                params: { userId: item.partnerId },
              });
            }}>
            <Pressable onPress={() => router.push({ pathname: '/user-profile', params: { userId: item.partnerId } })} hitSlop={4}>
              <ProRing who={item.partnerId} size={60}>
                {item.partnerAvatarUrl ? (
                  <ExpoImage source={{ uri: item.partnerAvatarUrl }} style={s.avatar}
                contentFit="cover" cachePolicy="disk"
              />
                ) : (
                  <View style={[s.avatar, { backgroundColor: colors.border, alignItems: 'center', justifyContent: 'center' }]}>
                    <Text style={[s.avatarInitial, { color: colors.subtext }]}>{initial}</Text>
                  </View>
                )}
              </ProRing>
            </Pressable>
            <View style={s.textWrap}>
              <Pressable
                onPress={() => router.push({ pathname: '/user-profile', params: { userId: item.partnerId } })}
                hitSlop={4}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' }}>
                <Text style={[s.name, { color: colors.text }, unread && { fontWeight: '800' }]} numberOfLines={1}>{item.partnerName}</Text>
                {item.partnerIsPro && <ProBadge size="xs" />}
              </Pressable>
              <View style={s.previewRow}>
                {/* What was sent, or the like that came after it */}
                {likeIsLatest
                  ? <FontAwesome name="heart" size={13} color={colors.tint} />
                  : sharedCover(item.lastMessage)
                  ? <ExpoImage source={{ uri: sharedCover(item.lastMessage)! }} style={s.previewCover} contentFit="cover" cachePolicy="disk" />
                  : null}
                <Text
                  style={[s.preview, { color: unread ? colors.text : colors.subtext }, unread && { fontWeight: '700' }]}
                  numberOfLines={1}>
                  {likeIsLatest ? 'Liked your message' : previewText(item.lastMessage)}
                </Text>
              </View>
            </View>
            <View style={s.meta}>
              <Text style={[s.time, { color: unread ? colors.tint : colors.subtext }, unread && { fontWeight: '600' }]}>
                {formatTime(likeIsLatest ? likeAt! : item.lastMessage.created_at)}
              </Text>
              {unread && <View style={[s.unreadDot, { backgroundColor: colors.tint }]} />}
            </View>
          </Pressable>
        );
      }}
    />
    </>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTime(iso: string): string {
  const date  = new Date(iso);
  const now   = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  container:    { flex: 1 },
  center:       { flex: 1, alignItems: 'center', justifyContent: 'center' },
  centerContent:{ flexGrow: 1, alignItems: 'center', justifyContent: 'center' },


  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 14,
  },

  // A new message sits on its own card.
  unread: { marginHorizontal: 8, paddingHorizontal: 8, marginVertical: 3, borderRadius: 18 },

  avatar: { width: 60, height: 60, borderRadius: 30, flexShrink: 0 },
  avatarInitial: { fontSize: 20, fontWeight: '700' },

  textWrap: { flex: 1, gap: 3 },
  name:     { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  preview:  { fontSize: 14, flexShrink: 1 },
  previewRow:   { flexDirection: 'row', alignItems: 'center', gap: 7 },
  previewCover: { width: 22, height: 22, borderRadius: 5 },

  meta:      { alignSelf: 'stretch', alignItems: 'flex-end', justifyContent: 'space-between', paddingVertical: 2 },
  time:      { fontSize: 12 },
  unreadDot: { width: 10, height: 10, borderRadius: 5, marginBottom: 4 },

  emptyWrap: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 40 },
  emptyIconRing: {
    width: 84, height: 84, borderRadius: 42,
    justifyContent: 'center', alignItems: 'center',
    marginBottom: 20,
  },
  emptyTitle: { fontSize: 18, fontWeight: '800', marginBottom: 10 },
  emptySub:   { fontSize: 14, lineHeight: 21, textAlign: 'center' },
});
