import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { useCallback, useState } from 'react';
import { useRouter, Stack, useFocusEffect } from 'expo-router';
import { Image as ExpoImage } from 'expo-image';
import { SettingsCard, SettingsHeading, SettingsIcon, SettingsRow, SettingsTop, settingsHeader } from '@/components/SettingsLook';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { nameOrHandle } from '@/lib/userHandle';
import { setFriendActivityBell, BELL_OFF, type BellPrefs } from '@/lib/friendActivity';
import { accentHero } from '@/lib/coverColor';

type BelledFriend = {
  id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  prefs: BellPrefs;
};

/** "Every listen" covers the other two, so it's the whole summary when on. */
function prefsSummary(p: BellPrefs): string {
  if (p.listens) return 'Every listen';
  return [p.reviews && 'Reviews', p.ratings && 'Ratings'].filter(Boolean).join(' · ');
}

export default function NotificationSettingsScreen() {
  const colorScheme = useColorScheme();
  const router      = useRouter();
  const { user }    = useAuth();
  const { isPro, proTheme } = usePro();
  const colors      = (isPro && proTheme !== 'default') ? themeToColors(getProTheme(proTheme)) : Colors[colorScheme ?? 'light'];

  const [friends,  setFriends]  = useState<BelledFriend[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [removing, setRemoving] = useState<string | null>(null);
  // null = unknown (not loaded, or the column isn't there yet) → row hidden
  const [reminders, setReminders] = useState<boolean | null>(null);
  const [releaseFriday, setReleaseFriday] = useState<boolean | null>(null);

  // On focus, so bells rung on a profile and then coming back show up here.
  useFocusEffect(useCallback(() => {
    if (!user?.id) return;
    const uid = user.id;
    (async () => {
      // Never block the bells on this: a failed read just hides the row.
      supabase.from('profiles').select('reminder_pushes, release_pushes').eq('id', uid).maybeSingle()
        .then(({ data, error }) => {
          if (!error && data && typeof data.reminder_pushes === 'boolean') setReminders(data.reminder_pushes);
          // Column added with Release Friday; missing (or unreadable) just hides that row.
          if (!error && data && typeof (data as any).release_pushes === 'boolean') setReleaseFriday((data as any).release_pushes);
        });

      const { data: subs, error: subsErr } = await supabase
        .from('friend_activity_subscriptions')
        .select('target_id, reviews, ratings, listens')
        .eq('subscriber_id', uid)
        .order('created_at', { ascending: false });
      if (subsErr) {
        console.error('[NotificationSettings] bells load error:', subsErr.message);
      } else {
        const prefsById = new Map<string, BellPrefs>((subs ?? []).map((r: any) => [
          r.target_id as string,
          { reviews: !!r.reviews, ratings: !!r.ratings, listens: !!r.listens },
        ]));
        const ids = [...prefsById.keys()];
        if (ids.length === 0) {
          setFriends([]);
        } else {
          const { data: profiles, error } = await supabase
            .from('profiles')
            .select('id, display_name, username, avatar_url')
            .in('id', ids);
          if (error) console.error('[NotificationSettings] profiles load error:', error.message);
          else {
            const byId = new Map((profiles ?? []).map((p: any) => [p.id, p]));
            setFriends(ids
              .filter(id => byId.has(id))
              .map(id => ({ ...byId.get(id), prefs: prefsById.get(id)! }) as BelledFriend));
          }
        }
      }
      setLoading(false);
    })();
  }, [user?.id]));

  async function removeBell(friend: BelledFriend) {
    if (!user?.id || removing) return;
    setRemoving(friend.id);
    if (await setFriendActivityBell(user.id, friend.id, BELL_OFF)) {
      setFriends(prev => prev.filter(f => f.id !== friend.id));
    } else {
      Alert.alert('Error', 'Could not update notifications. Please try again.');
    }
    setRemoving(null);
  }

  async function toggleReleaseFriday(value: boolean) {
    if (!user?.id) return;
    setReleaseFriday(value);
    const { error } = await supabase.from('profiles').update({ release_pushes: value }).eq('id', user.id);
    if (error) {
      setReleaseFriday(!value);
      Alert.alert('Error', 'Could not update notifications. Please try again.');
    }
  }

  async function toggleReminders(value: boolean) {
    if (!user?.id) return;
    setReminders(value);
    const { error } = await supabase.from('profiles').update({ reminder_pushes: value }).eq('id', user.id);
    if (error) {
      setReminders(!value);
      Alert.alert('Error', 'Could not update notifications. Please try again.');
    }
  }

  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={settingsHeader(colors)} />
        <ActivityIndicator color={colors.tint} />
      </View>
    );
  }

  const accent = accentHero(colors);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.content}>
      <SettingsTop
        title="What reaches your phone"
        sub="Pick the reminders you want, and the friends you hear from."
        colors={colors}
      />

      {reminders !== null && (
        <>
          <SettingsHeading label="Reminders" colors={colors} />
          <SettingsCard colors={colors}>
            <SettingsRow icon="headphones" title="Listening reminders"
              sub="At most once a week, when you haven't logged anything in a while."
              colors={colors} value={reminders} onChange={toggleReminders} />
            {releaseFriday !== null && (
              <SettingsRow icon="calendar" title="Release Friday"
                sub="The week's new albums, with artists you love first."
                colors={colors} value={releaseFriday && !!reminders} onChange={toggleReleaseFriday} disabled={!reminders} />
            )}
          </SettingsCard>
        </>
      )}

      <SettingsHeading label="Friend activity" colors={colors} />
      <SettingsCard colors={colors}>
        {friends.length === 0 ? (
          <View style={s.row}>
            <SettingsIcon name="bell" colors={colors} />
            <View style={{ flex: 1 }}>
              <Text style={[s.rowTitle, { color: colors.text }]}>No one yet</Text>
              <Text style={[s.rowSub, { color: colors.subtext }]}>
                Tap the bell on a friend's profile to hear about their reviews, ratings or every album they log.
              </Text>
            </View>
          </View>
        ) : friends.map(f => {
          const name = nameOrHandle(f.display_name, f.username, f.id, 'Unknown');
          return (
            <View key={f.id}>
              <Pressable
                style={({ pressed }) => [s.row, { opacity: pressed ? 0.6 : 1 }]}
                onPress={() => router.push({ pathname: '/user-profile', params: { userId: f.id } })}>
                <View style={[s.avatar, { backgroundColor: colors.border }]}>
                  {f.avatar_url ? (
                    <ExpoImage source={{ uri: f.avatar_url }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
                  ) : (
                    <Text style={[s.avatarLetter, { color: colors.text }]}>{name.charAt(0).toUpperCase()}</Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[s.rowTitle, { color: colors.text }]} numberOfLines={1}>{name}</Text>
                  <Text style={[s.rowSub, { color: colors.subtext }]} numberOfLines={1}>{prefsSummary(f.prefs)}</Text>
                </View>
                <Pressable
                  onPress={() => removeBell(f)}
                  disabled={removing === f.id}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`Stop notifications from ${name}`}
                  style={({ pressed }) => [s.bellBtn, { backgroundColor: accent.bg, opacity: pressed || removing === f.id ? 0.6 : 1 }]}>
                  <FontAwesome name="bell" size={13} color={accent.text} />
                </Pressable>
              </Pressable>
            </View>
          );
        })}
      </SettingsCard>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: 40 },
  center:  { flex: 1, justifyContent: 'center', alignItems: 'center' },

  row:      { flexDirection: 'row', alignItems: 'center', gap: 13, paddingHorizontal: 14, paddingVertical: 11 },
  rowTitle: { fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  rowSub:   { fontSize: 13, marginTop: 2, lineHeight: 18 },

  avatar:       { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  avatarLetter: { fontSize: 17, fontWeight: '700' },
  bellBtn:      { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
});
