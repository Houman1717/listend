// Username picker for existing accounts that never chose one. Apple/Google
// sign-in doesn't ask, so ensureProfile (context/AuthContext.tsx) invents a
// placeholder from the email prefix ("@s6hpjrhf7r_eb990498399b").
//
// New accounts pick theirs on the profile step of onboarding (edit-profile).
// This screen is the nudge on an account's own profile and Share Profile, so
// it is dismissible and returns where it came from.
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import {
  isAutoUsername,
  suggestUsername,
  normalizeUsername,
  validateUsername,
  checkUsernameAvailable,
  USERNAME_MIN,
  USERNAME_MAX,
} from '@/lib/userHandle';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';

export default function ChooseUsernameScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];
  const router      = useRouter();
  const { user }    = useAuth();

  const [username, setUsername] = useState('');
  const [checking, setChecking] = useState(true);
  const [saving,   setSaving]   = useState(false);
  const [error,    setError]    = useState<string | null>(null);

  // Load the current profile. An account that already picked a real username
  // has nothing to do here.
  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    supabase
      .from('profiles')
      .select('username, display_name')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (cancelled) return;
        // A failed read is not proof the username is missing — don't trap
        // someone on this screen because the network blipped.
        if (err || !data || !isAutoUsername(data.username, user.id)) {
          router.back();
          return;
        }
        setUsername(suggestUsername(data.display_name ?? ''));
        setChecking(false);
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  async function handleSave() {
    const name = normalizeUsername(username.trim());
    const invalid = validateUsername(name);
    if (invalid) { setError(invalid); return; }
    if (!user?.id) return;

    setSaving(true);
    setError(null);

    const unavailable = await checkUsernameAvailable(name, user.id);
    if (unavailable) {
      setSaving(false);
      setError(unavailable);
      return;
    }

    const { error: saveErr } = await supabase
      .from('profiles')
      .update({ username: name })
      .eq('id', user.id);

    setSaving(false);
    if (saveErr) {
      // 23505 = someone claimed the same name between the check and the write.
      setError(saveErr.code === '23505'
        ? 'That username was just taken. Try another.'
        : "Couldn't save that username. Try again.");
      return;
    }
    router.back();
  }

  if (checking) {
    return (
      <View style={[s.container, s.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={ACCENT} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[s.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.inner}>
        <Text style={[s.title, { color: colors.text }]}>Pick a username</Text>
        <Text style={[s.subtitle, { color: colors.subtext }]}>
          This is your public handle — it's how people find you in search. You can change
          it later in Edit Profile.
        </Text>

        <View style={[s.inputRow, { backgroundColor: colors.surface, borderColor: error ? '#c0392b' : colors.surface }]}>
          <Text style={[s.at, { color: colors.subtext }]}>@</Text>
          <TextInput
            style={[s.input, { color: colors.text }]}
            placeholder="username"
            placeholderTextColor={colors.subtext}
            value={username}
            onChangeText={(t) => { setUsername(normalizeUsername(t)); setError(null); }}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={USERNAME_MAX}
            textContentType="username"
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSave}
          />
        </View>

        <Text style={[s.hint, { color: error ? '#c0392b' : colors.subtext }]}>
          {error ?? `${USERNAME_MIN}–${USERNAME_MAX} characters — letters, numbers and underscores.`}
        </Text>

        <Pressable
          style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed || saving ? 0.85 : 1 }]}
          onPress={handleSave}
          disabled={saving}>
          {saving
            ? <ActivityIndicator color={INK} />
            : <Text style={s.btnText}>Save</Text>}
        </Pressable>

        <Pressable onPress={() => router.back()} hitSlop={8} style={s.cancelBtn}>
          <Text style={[s.cancelText, { color: colors.subtext }]}>Not now</Text>
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  center:    { alignItems: 'center', justifyContent: 'center' },
  inner:     { flex: 1, justifyContent: 'center', paddingHorizontal: 24, gap: 10 },
  title:     { fontSize: 28, fontWeight: '800', letterSpacing: -0.8 },
  subtitle:  { fontSize: 15, lineHeight: 21, marginBottom: 18 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    // Only seen when there's an error; otherwise it's the field's own colour.
    borderWidth: 1.5,
    borderRadius: 18,
    paddingHorizontal: 16,
  },
  at:    { fontSize: 16, marginRight: 2 },
  input: { flex: 1, height: '100%', fontSize: 16 },
  hint:  { fontSize: 13, marginTop: 2, marginBottom: 14 },
  btn: {
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnText: { color: INK, fontSize: 16, fontWeight: '700' },
  cancelBtn:  { alignItems: 'center', paddingVertical: 14 },
  cancelText: { fontSize: 15, fontWeight: '600' },
});
