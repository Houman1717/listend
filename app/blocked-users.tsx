import {
  StyleSheet,
  View,
  Text,
  FlatList,
  Pressable,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useEffect, useState, useCallback } from 'react';
import { Stack, useFocusEffect } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { supabase } from '@/lib/supabase';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { textOn } from '@/lib/coverColor';

type BlockedUser = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
};

function avatarColor(id: string): string {
  const COLORS = ['#7C3AED', '#2563EB', '#059669', '#D97706', '#DC2626'];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  return COLORS[Math.abs(hash) % COLORS.length];
}

export default function BlockedUsersScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme } = usePro();
  const colors      = (isPro && proTheme !== 'default')
    ? themeToColors(getProTheme(proTheme))
    : Colors[colorScheme ?? 'light'];
  const { user }    = useAuth();

  const [blockedUsers, setBlockedUsers] = useState<BlockedUser[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [unblocking,   setUnblocking]   = useState<string | null>(null);

  async function load() {
    if (!user?.id) return;
    setLoading(true);
    const { data, error } = await supabase
      .from('blocked_users')
      .select('blocked_id, profiles:blocked_id(id, display_name, username, avatar_url)')
      .eq('blocker_id', user.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('[BlockedUsers] fetch error:', error);
    } else {
      setBlockedUsers(
        (data ?? [])
          .map((row: any) => row.profiles)
          .filter(Boolean) as BlockedUser[]
      );
    }
    setLoading(false);
  }

  useFocusEffect(useCallback(() => { load(); }, [user?.id]));

  async function handleUnblock(blockedId: string, name: string) {
    Alert.alert(
      'Unblock User',
      `Unblock ${name}? They will be able to see your profile and contact you again.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unblock',
          onPress: async () => {
            setUnblocking(blockedId);
            const { error } = await supabase
              .from('blocked_users')
              .delete()
              .match({ blocker_id: user!.id, blocked_id: blockedId });
            if (error) {
              console.error('[BlockedUsers] unblock error:', error);
              Alert.alert('Error', 'Could not unblock user. Please try again.');
            } else {
              setBlockedUsers(prev => prev.filter(u => u.id !== blockedId));
            }
            setUnblocking(null);
          },
        },
      ]
    );
  }

  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.tint} />
      </View>
    );
  }

  return (
    <>
    <Stack.Screen options={{
      headerStyle: { backgroundColor: colors.background },
      headerTintColor: colors.text,
      headerShadowVisible: false,
    }} />
    <FlatList
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.content}
      data={blockedUsers}
      keyExtractor={item => item.id}
      ListEmptyComponent={
        <View style={s.emptyWrap}>
          <FontAwesome name="ban" size={40} color={colors.subtext} style={{ marginBottom: 12, opacity: 0.4 }} />
          <Text style={[s.emptyText, { color: colors.subtext }]}>No blocked users</Text>
        </View>
      }
      renderItem={({ item }) => {
        const name    = nameOrHandle(item.display_name, item.username, item.id, 'Unknown');
        const initial = name.charAt(0).toUpperCase();
        const isUnblocking = unblocking === item.id;

        return (
          <View style={[s.row, { backgroundColor: colors.surface }]}>
            {/* Avatar */}
            <View style={[s.avatar, { backgroundColor: avatarColor(item.id) }]}>
              {item.avatar_url ? (
                <ExpoImage source={{ uri: item.avatar_url }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
              ) : (
                <Text style={s.avatarLetter}>{initial}</Text>
              )}
            </View>

            {/* Name */}
            <View style={s.info}>
              <Text style={[s.name, { color: colors.text }]} numberOfLines={1}>{name}</Text>
              {handleText(item.username, item.id) ? (
                <Text style={[s.username, { color: colors.subtext }]} numberOfLines={1}>{handleText(item.username, item.id)}</Text>
              ) : null}
            </View>

            {/* Unblock button */}
            <Pressable
              style={({ pressed }) => [s.unblockBtn, { backgroundColor: colors.tint, opacity: pressed || isUnblocking ? 0.6 : 1 }]}
              onPress={() => handleUnblock(item.id, name)}
              disabled={isUnblocking}>
              {isUnblocking
                ? <ActivityIndicator size="small" color={textOn(colors.tint)} />
                : <Text style={[s.unblockText, { color: textOn(colors.tint) }]}>Unblock</Text>}
            </Pressable>
          </View>
        );
      }}
    />
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  content:   { padding: 16, paddingBottom: 40, gap: 10 },
  center:    { flex: 1, justifyContent: 'center', alignItems: 'center' },

  emptyWrap: { flex: 1, alignItems: 'center', paddingTop: 80 },
  emptyText: { fontSize: 15 },

  row: {
    flexDirection: 'row', alignItems: 'center',
    padding: 12, gap: 12, borderRadius: 18,
  },

  avatar: {
    width: 44, height: 44, borderRadius: 22,
    justifyContent: 'center', alignItems: 'center', overflow: 'hidden',
  },
  avatarLetter: { color: '#fff', fontSize: 17, fontWeight: '700' },

  info:     { flex: 1 },
  name:     { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  username: { fontSize: 13, marginTop: 1 },

  unblockBtn: {
    height: 34, borderRadius: 17, paddingHorizontal: 16,
    minWidth: 88, alignItems: 'center', justifyContent: 'center',
  },
  unblockText: { fontSize: 14, fontWeight: '700' },
});
