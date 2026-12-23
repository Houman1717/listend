import { useEffect, useState } from 'react';
import {
  StyleSheet, View, Text, TextInput, Pressable, FlatList, ActivityIndicator,
} from 'react-native';
import { Stack, useRouter, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { useAuth } from '@/context/AuthContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import {
  fetchSuggestedFollows, claimInviter, INVITE_WINDOW_MS,
  type SuggestedUser, type InviteResult,
} from '@/lib/growth';
import { SuggestionRow, useFollowSuggestions } from '@/components/FollowSuggestions';
import { capture } from '@/lib/analytics';
import { textOn } from '@/lib/coverColor';

// Last onboarding step (after username + profile): say who invited you, and
// follow a few people. Accounts that follow someone are far likelier to still
// be logging a month later, and Home's friend sections are empty without it.
// Skippable — the Home "People to Follow" card catches anyone who skips.

const INVITE_MESSAGES: Record<Exclude<InviteResult, 'following' | 'requested'>, string> = {
  not_found:       "We couldn't find that username.",
  self:            "That's you!",
  already_claimed: "You've already told us who invited you.",
  too_late:        'Invites can only be added in your first two weeks.',
  error:           'Something went wrong. Try again.',
};

export default function FindPeopleScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const { isPro, proTheme } = usePro();
  const colors = (isPro && proTheme && proTheme !== 'default')
    ? themeToColors(getProTheme(proTheme))
    : Colors[colorScheme ?? 'dark'];
  const { user } = useAuth();
  // mode=browse: opened from Home's "See All", so a normal pushed screen.
  const { mode } = useLocalSearchParams<{ mode?: string }>();
  const browsing = mode === 'browse';

  const [suggestions, setSuggestions] = useState<SuggestedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const { status, follow, followedCount } = useFollowSuggestions('onboarding');

  const createdAt = user?.created_at ? new Date(user.created_at).getTime() : 0;
  const canClaimInvite = !!createdAt && Date.now() - createdAt < INVITE_WINDOW_MS;
  const [inviteName, setInviteName] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteMsg,  setInviteMsg]  = useState<{ text: string; ok: boolean } | null>(null);
  const [inviteDone, setInviteDone] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    // Onboarding: match on the albums they logged a moment ago.
    fetchSuggestedFollows(user.id, 25, !browsing)
      .then(rows => { if (!cancelled) setSuggestions(rows); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [user?.id, browsing]);

  async function submitInvite() {
    const name = inviteName.trim().replace(/^@/, '');
    if (!name || inviteBusy) return;
    setInviteBusy(true);
    setInviteMsg(null);
    const result = await claimInviter(name);
    setInviteBusy(false);
    if (result === 'following' || result === 'requested') {
      setInviteDone(true);
      setInviteMsg({
        text: result === 'following'
          ? `You're following @${name}. We've let them know you joined.`
          : `Follow request sent to @${name}. We've let them know you joined.`,
        ok: true,
      });
      setSuggestions(list => list.filter(u => u.username.toLowerCase() !== name.toLowerCase()));
      capture('invite_claimed', { result });
    } else {
      if (result === 'already_claimed' || result === 'too_late') setInviteDone(true);
      setInviteMsg({ text: INVITE_MESSAGES[result], ok: false });
    }
  }

  function finish() {
    capture('find_people_done', { followed: followedCount, invite: inviteDone, source: browsing ? 'home' : 'onboarding' });
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }

  const header = (
    <View style={s.header}>
      <Text style={[s.title, { color: colors.text }]}>Follow a few people</Text>
      <Text style={[s.lead, { color: colors.subtext }]}>
        Your Home feed fills up with what the people you follow are listening to and rating.
      </Text>

      {canClaimInvite && (
        <View style={[s.inviteBox, { backgroundColor: colors.card }]}>
          <Text style={[s.inviteTitle, { color: colors.text }]}>Did a friend invite you?</Text>
          {!inviteDone && (
            <View style={s.inviteRow}>
              <TextInput
                value={inviteName}
                onChangeText={t => { setInviteName(t); setInviteMsg(null); }}
                placeholder="Their username"
                placeholderTextColor={colors.subtext}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={submitInvite}
                style={[s.inviteInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
              />
              <Pressable
                onPress={submitInvite}
                disabled={!inviteName.trim() || inviteBusy}
                style={({ pressed }) => [
                  s.inviteBtn,
                  { backgroundColor: colors.tint, opacity: !inviteName.trim() ? 0.4 : pressed ? 0.75 : 1 },
                ]}>
                {inviteBusy
                  ? <ActivityIndicator size="small" color={textOn(colors.tint)} />
                  : <Text style={[s.inviteBtnText, { color: textOn(colors.tint) }]}>Add</Text>}
              </Pressable>
            </View>
          )}
          {inviteMsg && (
            <View style={s.inviteMsgRow}>
              <FontAwesome
                name={inviteMsg.ok ? 'check-circle' : 'info-circle'}
                size={13}
                color={inviteMsg.ok ? colors.tint : colors.subtext}
              />
              <Text style={[s.inviteMsg, { color: inviteMsg.ok ? colors.text : colors.subtext }]}>
                {inviteMsg.text}
              </Text>
            </View>
          )}
        </View>
      )}

      <Text style={[s.sectionLabel, { color: colors.text }]}>Suggested for you</Text>
    </View>
  );

  return (
    <View style={[s.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{
        title: 'Find People',
        // Onboarding: no back (beats the iOS 26 JS back button too) — Skip/Continue
        // is the way out. Browsing from Home: an ordinary back button.
        ...(browsing ? { gestureEnabled: true } : { headerBackVisible: false, headerLeft: () => null }),
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
      }} />

      <FlatList
        data={suggestions}
        keyExtractor={u => u.id}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <SuggestionRow
            user={item}
            status={status[item.id] ?? 'idle'}
            onFollow={() => follow(item)}
            onOpen={() => router.push({ pathname: '/user-profile', params: { userId: item.id } })}
            colors={colors}
          />
        )}
        ListEmptyComponent={
          loading
            ? <ActivityIndicator color={colors.tint} style={{ marginTop: 32 }} />
            : <Text style={[s.empty, { color: colors.subtext }]}>
                No suggestions right now. You can find people from Search any time.
              </Text>
        }
        contentContainerStyle={{ paddingBottom: 24 }}
      />

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16), borderTopColor: colors.border, backgroundColor: colors.background }]}>
        <Pressable
          onPress={finish}
          style={({ pressed }) => [
            s.doneBtn,
            browsing || followedCount > 0 || inviteDone
              ? { backgroundColor: colors.tint }
              : { backgroundColor: colors.surface },
            { opacity: pressed ? 0.8 : 1 },
          ]}>
          <Text style={[s.doneText, { color: browsing || followedCount > 0 || inviteDone ? textOn(colors.tint) : colors.text }]}>
            {browsing ? 'Done' : followedCount > 0 || inviteDone ? 'Continue' : 'Skip for now'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container:   { flex: 1 },
  header:      { paddingHorizontal: 16, paddingTop: 8 },
  title:       { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  lead:        { fontSize: 14, lineHeight: 20, marginTop: 6 },
  inviteBox:   { marginTop: 18, padding: 14, borderRadius: 18 },
  inviteTitle: { fontSize: 14.5, fontWeight: '700' },
  inviteRow:   { flexDirection: 'row', gap: 8, marginTop: 10 },
  inviteInput: { flex: 1, height: 40, borderRadius: 18, paddingHorizontal: 14, fontSize: 15 },
  inviteBtn:   { width: 64, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  inviteBtnText: { color: '#1A0F0A', fontSize: 14, fontWeight: '700' },
  inviteMsgRow:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  inviteMsg:     { fontSize: 13, flex: 1, lineHeight: 18 },
  sectionLabel: { fontSize: 17, fontWeight: '800', letterSpacing: -0.4, marginTop: 22, marginBottom: 4 },
  empty:       { textAlign: 'center', marginTop: 32, paddingHorizontal: 32, fontSize: 14, lineHeight: 20 },
  footer:      { paddingHorizontal: 16, paddingTop: 12 },
  doneBtn:     { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  doneText:    { fontSize: 16, fontWeight: '700' },
});
