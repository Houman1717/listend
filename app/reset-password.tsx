import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { PASSWORD_HINT, passwordProblem, weakPasswordMessage } from '@/lib/auth/passwordRules';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';

export default function ResetPasswordScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];

  const router = useRouter();
  const { session, recoveryPending, recoveryError, endRecovery } = useAuth();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm]   = useState('');
  const [show, setShow]         = useState(false);
  const [loading, setLoading]   = useState(false);

  async function handleSave() {
    const problem = passwordProblem(password);
    if (problem) {
      Alert.alert('Choose a stronger password', problem);
      return;
    }
    if (password !== confirm) {
      Alert.alert('Passwords don’t match', 'Please type the same password twice.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      const weak = weakPasswordMessage(error, password);
      Alert.alert(weak ? 'Choose a stronger password' : 'Couldn’t update password', weak ?? error.message);
      return;
    }
    // The recovery session is already a full session, so leaving recovery mode
    // lets AuthGate drop the user straight into the app, signed in.
    endRecovery();
    Alert.alert('Password updated', 'You’re signed in.');
    router.replace('/(tabs)');
  }

  // Expo Router lands on this screen the moment the deep link arrives, which
  // is before the code has been swapped for a session. Wait that out rather
  // than flashing the failure state on every successful reset.
  if (recoveryPending) {
    return (
      <View style={[s.root, s.inner, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={ACCENT} />
        <Text style={[s.body, { color: colors.subtext }]}>Checking your link…</Text>
      </View>
    );
  }

  // The link failed to turn into a session — almost always because it was
  // opened on a different device from the one that requested it, or because it
  // had already been used or expired.
  if (recoveryError || !session) {
    return (
      <View style={[s.root, s.inner, { backgroundColor: colors.background }]}>
        <Ionicons name="alert-circle-outline" size={56} color={ACCENT} />
        <Text style={[s.title, { color: colors.text }]}>This link didn't work</Text>
        <Text style={[s.body, { color: colors.subtext }]}>
          {recoveryError ??
            'Reset links expire and can only be used once, on the same device that asked for them.'}
        </Text>
        <Pressable
          style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
          onPress={() => { endRecovery(); router.replace('/forgot-password'); }}>
          <Text style={s.btnText}>Send a New Link</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[s.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <View style={s.inner}>
        <View style={s.iconWrap}>
          <Ionicons name="key" size={32} color={INK} />
        </View>
        <Text style={[s.title, { color: colors.text }]}>Set a new password</Text>
        <Text style={[s.body, { color: colors.subtext }]}>
          For {session.user.email}. {PASSWORD_HINT}
        </Text>

        <View style={s.form}>
          <View style={s.pwWrap}>
            <TextInput
              style={[s.input, s.pwInput, {
                backgroundColor: colors.surface,
                color:           colors.text,
              }]}
              placeholder="New password"
              placeholderTextColor={colors.subtext}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!show}
              autoCapitalize="none"
              textContentType="newPassword"
            />
            <Pressable style={s.eyeBtn} onPress={() => setShow(v => !v)} hitSlop={8}>
              <Ionicons
                name={show ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={colors.subtext}
              />
            </Pressable>
          </View>

          <TextInput
            style={[s.input, {
              backgroundColor: colors.surface,
              color:           colors.text,
            }]}
            placeholder="Confirm new password"
            placeholderTextColor={colors.subtext}
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry={!show}
            autoCapitalize="none"
            textContentType="newPassword"
          />

          <Pressable
            style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
            onPress={handleSave}
            disabled={loading}>
            {loading
              ? <ActivityIndicator color={INK} />
              : <Text style={s.btnText}>Save Password</Text>}
          </Pressable>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root:  { flex: 1 },
  inner: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 12,
  },
  iconWrap: {
    width: 76, height: 76, borderRadius: 38, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.8, textAlign: 'center', marginTop: 6 },
  body:  { fontSize: 15, lineHeight: 21, textAlign: 'center' },
  form:  { width: '100%', gap: 12, marginTop: 12 },
  input: {
    height: 50,
    borderRadius: 18,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  pwWrap:  { position: 'relative', width: '100%' },
  pwInput: { paddingRight: 46 },
  eyeBtn:  {
    position: 'absolute',
    right: 0,
    top: 0,
    width: 46,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btn: {
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    marginTop: 4,
  },
  btnText: { color: INK, fontSize: 16, fontWeight: '700' },
});
