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
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { linkColor } from '@/constants/Colors';
import { SocialAuthButtons } from '@/components/SocialAuthButtons';
import { LegalConsent } from '@/components/LegalConsent';
import { capture } from '@/lib/analytics';
import { checkUsernameAvailable, normalizeUsername, validateUsername } from '@/lib/userHandle';
import { PASSWORD_HINT, passwordProblem, weakPasswordMessage } from '@/lib/auth/passwordRules';
import {
  RESEND_COOLDOWN_SECONDS,
  isConfirmationSendFailure,
  isExistingAccount,
  resendConfirmationEmail,
} from '@/lib/auth/confirmationEmail';

const ACCENT = '#D4A017';
const INK    = '#1A0F0A';

export default function SignUpScreen() {
  const colorScheme = useColorScheme();
  const colors      = Colors[colorScheme ?? 'dark'];
  const link        = linkColor(colors);

  const router = useRouter();
  const [email, setEmail]               = useState('');
  const [password, setPassword]         = useState('');
  const [username, setUsername]         = useState('');
  const [loading, setLoading]           = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  // True when signUp created the account but the confirmation email didn't send.
  const [sendFailed, setSendFailed]     = useState(false);
  const [resending, setResending]       = useState(false);
  const [cooldown, setCooldown]         = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleResend() {
    setResending(true);
    const problem = await resendConfirmationEmail(email);
    setResending(false);
    if (problem) {
      Alert.alert("Couldn't resend the email", problem);
      return;
    }
    setSendFailed(false);
    setCooldown(RESEND_COOLDOWN_SECONDS);
    capture('confirmation_email_resent', { from: 'signup' });
  }

  async function handleSignUp() {
    if (!email.trim() || !password || !username.trim()) {
      Alert.alert('Missing fields', 'Please fill in all fields.');
      return;
    }
    const problem = passwordProblem(password);
    if (problem) {
      Alert.alert('Choose a stronger password', problem);
      return;
    }
    const trimmedUsername = normalizeUsername(username);
    const badName = validateUsername(trimmedUsername);
    if (badName) {
      Alert.alert('Choose another username', badName);
      return;
    }
    setLoading(true);

    const unavailable = await checkUsernameAvailable(trimmedUsername);
    if (unavailable) {
      setLoading(false);
      Alert.alert('Choose another username', unavailable, [
        { text: 'Sign in instead', onPress: () => router.dismissTo('/login') },
        { text: 'OK', style: 'cancel' },
      ]);
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      // Stash the chosen username in user metadata so it survives email
      // confirmation — ensureProfile (AuthContext) reads it on first sign-in,
      // falling back to the username for display_name too (set properly on
      // the mandatory edit-profile screen that follows right after).
      options: { data: { username: trimmedUsername } },
    });

    if (error) {
      setLoading(false);
      if (isConfirmationSendFailure(error)) {
        setSendFailed(true);
        setAwaitingConfirmation(true);
        return;
      }
      const weak = weakPasswordMessage(error, password);
      Alert.alert(weak ? 'Choose a stronger password' : 'Sign up failed', weak ?? error.message);
      return;
    }

    setLoading(false);

    if (isExistingAccount(data.user)) {
      capture('sign_up_existing_account', { method: 'email' });
      Alert.alert(
        'You already have an account',
        `${email.trim()} is already registered, so no new email was sent. Sign in with your password — or reset it if you've forgotten it.`,
        [
          { text: 'Reset password', onPress: () => router.replace('/forgot-password') },
          { text: 'Sign In', style: 'cancel', onPress: () => router.dismissTo('/login') },
        ],
      );
      return;
    }

    if (data.user) {
      capture('sign_up', { method: 'email' });
    }

    // With email confirmation off, signUp() returns a live session —
    // ensureProfile (AuthContext) creates the profiles row on the resulting
    // SIGNED_IN event and AuthGate redirects into the app. Confirmation is ON,
    // so normally no session comes back and we show "check your email".
    if (!data.session) {
      setAwaitingConfirmation(true);
      // Supabase just sent the first email — same wait before a resend.
      setCooldown(RESEND_COOLDOWN_SECONDS);
    }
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
        {!awaitingConfirmation && <Image source={require('@/assets/images/listend-logo.png')} style={s.logo} />}

        {awaitingConfirmation ? (
          <View style={s.confirmBox}>
            <View style={[s.iconWrap, { marginBottom: 16 }]}>
              <Ionicons name="mail-unread" size={32} color={INK} />
            </View>
            <Text style={[s.confirmTitle, { color: colors.text }]}>
              {sendFailed ? 'Almost there' : 'Check your email'}
            </Text>
            {sendFailed ? (
              <Text style={[s.confirmText, { color: colors.subtext }]}>
                Your account was created, but we couldn't send the confirmation link to{' '}
                <Text style={{ color: colors.text, fontWeight: '600' }}>{email.trim()}</Text>.
                {'\n'}Tap Resend email below to try again.
              </Text>
            ) : (
              <Text style={[s.confirmText, { color: colors.subtext }]}>
                We've sent a confirmation link to{' '}
                <Text style={{ color: colors.text, fontWeight: '600' }}>{email.trim()}</Text>.
                {'\n'}Tap it to verify your account, then sign in.
              </Text>
            )}
            <Pressable
              style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1, width: '100%' }]}
              onPress={() => router.dismissTo({ pathname: '/login', params: { email: email.trim() } })}>
              <Text style={s.btnText}>Back to Sign In</Text>
            </Pressable>
            <Text style={[s.confirmHint, { color: colors.subtext }]}>
              Didn't get it? Check your spam folder.
            </Text>
            <Pressable
              onPress={handleResend}
              disabled={resending || cooldown > 0}
              hitSlop={8}
              style={s.resendBtn}>
              {resending
                ? <ActivityIndicator color={ACCENT} />
                : (
                  <Text style={[s.resendText, { color: cooldown > 0 ? colors.subtext : link }]}>
                    {cooldown > 0 ? `Resend email in ${cooldown}s` : 'Resend email'}
                  </Text>
                )}
            </Pressable>
          </View>
        ) : (
          <>
            <Text style={[s.title, { color: colors.text }]}>Create your account</Text>

            <View style={s.form}>
              <TextInput
                style={[s.input, {
                  backgroundColor: colors.surface,
                  color:           colors.text,
                }]}
                placeholder="Username"
                placeholderTextColor={colors.subtext}
                value={username}
                onChangeText={t => setUsername(normalizeUsername(t))}
                autoCapitalize="none"
                autoCorrect={false}
                textContentType="username"
              />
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
                  textContentType="newPassword"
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
              <Text style={[s.pwHint, { color: colors.subtext }]}>{PASSWORD_HINT}</Text>

              <Pressable
                style={({ pressed }) => [s.btn, { backgroundColor: ACCENT, opacity: pressed ? 0.85 : 1 }]}
                onPress={handleSignUp}
                disabled={loading}>
                {loading
                  ? <ActivityIndicator color={INK} />
                  : <Text style={s.btnText}>Sign Up</Text>}
              </Pressable>
            </View>

            <Text style={[s.orText, { color: colors.subtext }]}>or</Text>

            <SocialAuthButtons />

            <LegalConsent verb="signing up" color={colors.subtext} />

            <Pressable onPress={() => router.dismissTo('/login')} style={s.switchRow}>
              <Text style={[s.switchText, { color: colors.subtext }]}>Already have an account? </Text>
              <Text style={[s.switchText, { color: link }]}>Sign In</Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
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
  pwHint:  { fontSize: 12, lineHeight: 17, marginTop: -4, paddingHorizontal: 4 },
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
  btnText:    { color: INK, fontSize: 16, fontWeight: '700' },
  orText:     { fontSize: 14, marginVertical: 10 },
  switchRow:  { flexDirection: 'row', marginTop: 20 },
  switchText: { fontSize: 15, fontWeight: '600' },

  // Email-confirmation screen
  iconWrap: {
    width: 76, height: 76, borderRadius: 38, backgroundColor: ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  confirmBox: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  confirmTitle: { fontSize: 28, fontWeight: '800', letterSpacing: -0.8, marginBottom: 10 },
  confirmText:  { fontSize: 15, textAlign: 'center', lineHeight: 22, marginBottom: 28 },
  confirmHint:  { fontSize: 13, textAlign: 'center', marginTop: 16 },
  resendBtn:    { marginTop: 12, minHeight: 24, justifyContent: 'center' },
  resendText:   { fontSize: 14, fontWeight: '600' },
});
