import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAuth } from './AuthContext';
import { supabase } from '@/lib/supabase';
import { DM_NOTIFICATION_TYPES, DM_NOTIFICATION_TYPES_FILTER } from '@/lib/directMessages';
import { countOrNull } from '@/lib/supabaseQuery';
import { registerPushToken } from '@/lib/registerPushToken';

// Show alerts + play sound when a push arrives while the app is foregrounded
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

type NotificationsContextType = {
  /** Unread bell notifications — everything except DMs. */
  unreadCount: number;
  /** Unread DMs — shown on the DMs icon, never on the bell. */
  unreadDMCount: number;
  /** Mark the bell's notifications read, as far as the newest one on screen (its created_at). */
  markAllRead: (upTo: string) => Promise<void>;
  /**
   * This person's chat is on screen: their messages and message likes are read,
   * and any that land while it stays open. Returns what to call when it leaves.
   */
  openChat: (actorId: string) => () => void;
  refresh: () => void;
};

const NotificationsContext = createContext<NotificationsContextType>({
  unreadCount: 0,
  unreadDMCount: 0,
  markAllRead: async () => {},
  openChat: () => () => {},
  refresh: () => {},
});

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadDMCount, setUnreadDMCount] = useState(0);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  async function fetchUnreadCount(uid: string) {
    const [totalRes, dmsRes] = await Promise.all([
      supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', uid)
        .not('type', 'in', DM_NOTIFICATION_TYPES_FILTER)
        .eq('read', false),
      supabase
        .from('notifications')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', uid)
        .in('type', DM_NOTIFICATION_TYPES)
        .eq('read', false),
    ]);
    // A failed count must not clear the badge — keep the last known value
    // rather than telling the user nothing is waiting for them.
    const total = countOrNull(totalRes);
    const dms   = countOrNull(dmsRes);
    if (total != null) setUnreadCount(total);
    if (dms   != null) setUnreadDMCount(dms);
  }

  // Whoever's chat is on screen: their messages are being read as they arrive.
  const openChatWith = useRef<string | null>(null);
  async function recount(uid: string) {
    const actorId = openChatWith.current;
    if (actorId && AppState.currentState === 'active') {
      await supabase
        .from('notifications')
        .update({ read: true })
        .eq('user_id', uid)
        .in('type', DM_NOTIFICATION_TYPES)
        .eq('actor_id', actorId)
        .eq('read', false);
    }
    await fetchUnreadCount(uid);
  }

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      setUnreadDMCount(0);
      return;
    }

    const uid = user.id;
    fetchUnreadCount(uid);
    registerPushToken(uid).catch((e) => console.log('[Push] registration error:', e?.message ?? e));

    // Realtime: bump badge whenever a new notification arrives
    const channel = supabase
      .channel(`notifications-badge-${uid}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` },
        () => recount(uid),
      )
      .subscribe();

    channelRef.current = channel;

    // Realtime alone can miss inserts (socket dropped while backgrounded), so
    // also recount when the app comes back to the foreground or a push lands.
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') recount(uid);
    });
    const pushSub = Notifications.addNotificationReceivedListener(() => recount(uid));

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      appStateSub.remove();
      pushSub.remove();
    };
  }, [user?.id]);

  // Keep the OS home-screen badge in sync with the real unread count —
  // shouldSetBadge in the notification handler only lets iOS increment it on
  // delivery, it never decrements on its own when notifications are read.
  useEffect(() => {
    Notifications.setBadgeCountAsync(unreadCount + unreadDMCount).catch(() => {});
  }, [unreadCount, unreadDMCount]);

  // Bell only — DMs stay unread until their conversation is opened.
  async function markAllRead(upTo: string) {
    if (!user) return;
    await supabase
      .from('notifications')
      .update({ read: true })
      .eq('user_id', user.id)
      .not('type', 'in', DM_NOTIFICATION_TYPES_FILTER)
      .eq('read', false)
      .lte('created_at', upTo);
    await fetchUnreadCount(user.id);
  }

  function openChat(actorId: string) {
    openChatWith.current = actorId;
    if (user) recount(user.id);
    return () => { if (openChatWith.current === actorId) openChatWith.current = null; };
  }

  return (
    <NotificationsContext.Provider value={{
      unreadCount,
      unreadDMCount,
      markAllRead,
      openChat,
      refresh: () => user && fetchUnreadCount(user.id),
    }}>
      {children}
    </NotificationsContext.Provider>
  );
}

export function useNotifications() {
  return useContext(NotificationsContext);
}
