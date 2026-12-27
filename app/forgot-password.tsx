import { StyleSheet, View, Text, TextInput, Pressable, Alert } from 'react-native';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useColorScheme } from '@/components/useColorScheme';
import { AuthButton, AuthPage } from '@/components/AuthPage';
import Colors, { linkColor } from '@/constants/Colors';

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
      <AuthPage
        icon="mail"
        title="Check your email"
        sub={<>If there's a Listend account for <Text style={{ fontWeight: '800' }}>{email.trim()}</Text>, we've sent it a link to set a new password.</>}>
        <View style={[s.card, { backgroundColor: colors.surface }]}>
          <Text style={[s.cardText, { color: colors.text }]}>
            Tap the link, choose a new password, then come back here and sign in. The link lasts an hour.
          </Text>
        </View>
        <View style={[s.card, { backgroundColor: colors.surface }]}>
          <Text style={[s.cardText, { color: colors.text }]}>
            Signed up with Apple or Google? You can still set a password, or just use that button to sign in.
          </Text>
        </View>
        <AuthButton label="Back to Sign In" onPress={() => router.replace('/login')} />
      </AuthPage>
    );
  }

  return (
    <AuthPage
      icon="lock-open"
      title="Forgot your password?"
      sub="Enter your email and we'll send you a link to set a new one. Your albums and reviews are safe.">
      <TextInput
        style={[s.input, { backgroundColor: colors.surface, color: colors.text }]}
        placeholder="Email"
        placeholderTextColor={colors.subtext}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="emailAddress"
      />
      <AuthButton label="Send Reset Link" onPress={handleSend} busy={loading} />
      <Pressable onPress={() => router.dismissTo('/login')} hitSlop={8} style={s.switchRow}>
        <Text style={[s.switchText, { color: colors.subtext }]}>Remembered it? </Text>
        <Text style={[s.switchText, { color: link }]}>Sign In</Text>
      </Pressable>
    </AuthPage>
  );
}

const s = StyleSheet.create({
  input:      { height: 52, borderRadius: 18, paddingHorizontal: 16, fontSize: 16 },
  card:       { borderRadius: 22, padding: 18 },
  cardText:   { fontSize: 15, lineHeight: 21, fontWeight: '500' },
  switchRow:  { flexDirection: 'row', justifyContent: 'center', marginTop: 12 },
  switchText: { fontSize: 15, fontWeight: '600' },
});
