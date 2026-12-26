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
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { linkColor } from '@/constants/Colors';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';

// Must be present in Supabase → Authentication → URL Configuration → Redirect URLs.
// In a standalone build this resolves to listend://reset-password.
export const RESET_REDIRECT_URL = Linking.createURL('reset-password');

export default function ForgotPasswordScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];
  const link        = linkColor(colors);

  const router = useRouter();
  const [email, setEmail]     = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent]       = useState(false);

  async function handleSend() {
    if (!email.trim()) {
      Alert.alert('Missing email', 'Enter the email address on your account.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: RESET_REDIRECT_URL,
    });
    setLoading(false);

    if (error) {
      const status = (error as any).status as number | undefined;

      if (status === 429 || /rate|too many/i.test(error.message)) {
        Alert.alert('Too many requests', 'Please wait a minute and try again.');
        return;
      }

      // A 5xx means our mail provider rejected the send. That's our fault, not
      // a hint about whether the address has an account, so say so plainly —
      // telling someone to check an inbox no email is coming to is worse than
      // admitting the failure.
      if (status === undefined || status >= 500) {
        console.error('[forgot-password] send failed:', error.message);
        Alert.alert(
          'Couldn’t send the email',
          'Something went wrong on our end, not yours. Please try again in a few minutes — if it keeps failing, get in touch and we’ll sort your account out manually.',
        );
        return;
      }

      // Anything else (a 4xx — typically an unknown address) falls through to
      // the same confirmation, so this screen can't be used to probe which
      // emails have accounts.
      console.warn('[forgot-password] resetPasswordForEmail:', error.message);
    }
    setSent(true);
  }

  if (sent) {
    return (
      <View style={[s.root, s.inner, { backgroundColor: colors.background }]}>
        <View style={s.iconWrap}>
          <Ionicons name="mail" size={32} color={INK} />
        </View>
        <Text style={[s.title, { color: colors.text }]}>Check your email</Text>
        <Text style={[s.body, { color: colors.subtext }]}>
          If there's a Listend account for {email.trim()}, we've sent it a link to set a
          new password. Tap the link, choose your new password, then come back here and
          sign in with it. The link expires in an hour.
        </Text>
        <Text style={[s.body, { color: colors.subtext }]}>
          Signed up with Apple or Google? You can still set a password here — or just
          use the same button you originally signed up with.
        </Text>
        <Pressable
          style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
          onPress={() => router.replace('/login')}>
          <Text style={s.btnText}>Back to Sign In</Text>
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
          <Ionicons name="lock-open" size={32} color={INK} />
        </View>
        <Text style={[s.title, { color: colors.text }]}>Forgot your password?</Text>
        <Text style={[s.body, { color: colors.subtext }]}>
          Enter the email on your account and we'll send you a link to set a new one.
          Your reviews and album collection stay exactly where they are.
        </Text>

        <View style={s.form}>
          <TextInput
            style={[s.input, {
              backgroundColor: colors.surface,
              color:           colors.text,
            }]}
            placeholder="Email"
            placeholderTextColor={colors.subtext}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          <Pressable
            style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
            onPress={handleSend}
            disabled={loading}>
            {loading
              ? <ActivityIndicator color={INK} />
              : <Text style={s.btnText}>Send Reset Link</Text>}
          </Pressable>
        </View>

        <Pressable onPress={() => router.dismissTo('/login')} style={s.switchRow}>
          <Text style={[s.switchText, { color: colors.subtext }]}>Remembered it? </Text>
          <Text style={[s.switchText, { color: link }]}>Sign In</Text>
        </Pressable>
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
  btn: {
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    marginTop: 4,
  },
  btnText:    { color: INK, fontSize: 16, fontWeight: '700' },
  switchRow:  { flexDirection: 'row', marginTop: 16 },
  switchText: { fontSize: 15, fontWeight: '600' },
});
