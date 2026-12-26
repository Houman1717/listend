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
  Image,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { linkColor } from '@/constants/Colors';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { LegalConsent } from '@/components/LegalConsent';
import { isEmailNotConfirmed, resendConfirmationEmail } from '@/lib/auth/confirmationEmail';
import { capture } from '@/lib/analytics';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';

export default function LoginScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];
  const link        = linkColor(colors);

  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Straight from sign-up: don't ask for the same email twice.
  const { email: signedUpEmail } = useLocalSearchParams<{ email?: string }>();
  useEffect(() => { if (signedUpEmail) setEmail(signedUpEmail); }, [signedUpEmail]);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSignIn() {
    if (!email.trim() || !password) {
      Alert.alert('Missing fields', 'Please enter your email and password.');
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setLoading(false);
    if (error && isEmailNotConfirmed(error)) {
      // Otherwise a user whose confirmation link never arrived has no way forward.
      const address = email.trim();
      Alert.alert(
        'Confirm your email',
        `Your account isn't confirmed yet. Tap the link we emailed to ${address}, or we can send a new one.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Resend email',
            onPress: async () => {
              const problem = await resendConfirmationEmail(address);
              if (problem) {
                Alert.alert("Couldn't resend the email", problem);
                return;
              }
              capture('confirmation_email_resent', { from: 'login' });
              Alert.alert('Email sent', `We've sent a new confirmation link to ${address}. Check your spam folder if it doesn't show up.`);
            },
          },
        ],
      );
      return;
    }
    if (error) {
      Alert.alert('Sign in failed', error.message);
    }
    // On success, AuthContext updates session → _layout.tsx redirects to (tabs)
  }

  return (
    <KeyboardAvoidingView
      style={[s.root, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>

      {/* Scrolls when the keyboard, or a small phone, leaves too little room */}
      <ScrollView
        contentContainerStyle={s.inner}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}>
        <Image source={require('@/assets/images/listend-logo.png')} style={s.logo} />
        <Text style={[s.title, { color: colors.text }]}>Sign in to your account</Text>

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
            keyboardType="email-address"
            textContentType="emailAddress"
          />
          <View style={s.pwWrap}>
            <TextInput
              style={[s.input, s.pwInput, {
                backgroundColor: colors.surface,
                color:           colors.text,
              }]}
              placeholder="Password"
              placeholderTextColor={colors.subtext}
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              textContentType="password"
            />
            <Pressable
              style={s.eyeBtn}
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={8}>
              <Ionicons
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={colors.subtext}
              />
            </Pressable>
          </View>

          <Pressable
            style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
            onPress={handleSignIn}
            disabled={loading}>
            {loading
              ? <ActivityIndicator color={INK} />
              : <Text style={s.btnText}>Sign In</Text>}
          </Pressable>
        </View>

        <Pressable
          onPress={() => router.push('/forgot-password')}
          style={s.forgotRow}
          hitSlop={8}>
          <Text style={[s.forgotText, { color: link }]}>Forgot password?</Text>
        </Pressable>

        <Text style={[s.orText, { color: colors.subtext }]}>or</Text>

        <SocialAuthButtons />

        <LegalConsent verb="signing in" color={colors.subtext} />

        <Pressable onPress={() => router.push('/signup')} style={s.switchRow}>
          <Text style={[s.switchText, { color: colors.subtext }]}>Don't have an account? </Text>
          <Text style={[s.switchText, { color: link }]}>Sign Up</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  forgotRow:  { alignSelf: 'center', paddingTop: 10 },
  forgotText: { fontSize: 15, fontWeight: '600' },
  inner: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    paddingTop: 60,
    paddingBottom: 32,
    gap: 8,
  },
  logo: {
    width: 84,
    height: 84,
    borderRadius: 22,
    marginBottom: 8,
  },
  title:    { fontSize: 28, fontWeight: '800', letterSpacing: -0.8, textAlign: 'center', marginBottom: 16 },
  form:     { width: '100%', gap: 12 },
  input: {
    height: 50,
    borderRadius: 18,
    paddingHorizontal: 16,
    fontSize: 16,
  },
  pwWrap: { width: '100%', justifyContent: 'center' },
  pwInput: { paddingRight: 48 },
  eyeBtn: {
    position: 'absolute',
    right: 6,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  btn: {
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    width: '100%',
    marginTop: 4,
  },
  btnText:   { color: INK, fontSize: 16, fontWeight: '700' },
  orText:     { fontSize: 14, marginVertical: 10 },
  switchRow:  { flexDirection: 'row', marginTop: 20 },
  switchText: { fontSize: 15, fontWeight: '600' },
});
