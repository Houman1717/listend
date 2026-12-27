import { StyleSheet, View, Text, TextInput, Pressable, ActivityIndicator, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import { AuthButton, AuthPage } from '@/components/AuthPage';
import Colors from '@/constants/Colors';
import { PASSWORD_HINT, passwordProblem, weakPasswordMessage } from '@/lib/auth/passwordRules';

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
      <AuthPage icon="key" title="Checking your link" sub="One moment.">
        <ActivityIndicator size="large" color={colors.tint} style={{ marginTop: 24 }} />
      </AuthPage>
    );
  }

  // The link failed to turn into a session — almost always because it was
  // opened on a different device from the one that requested it, or because it
  // had already been used or expired.
  if (recoveryError || !session) {
    return (
      <AuthPage
        icon="alert"
        title="This link didn't work"
        sub={recoveryError ?? 'Reset links expire and can only be used once, on the same device that asked for them.'}>
        <AuthButton label="Send a New Link" onPress={() => { endRecovery(); router.replace('/forgot-password'); }} />
      </AuthPage>
    );
  }

  return (
    <AuthPage
      icon="key"
      title="Set a new password"
      sub={<>For <Text style={{ fontWeight: '800' }}>{session.user.email}</Text></>}>
      <View style={s.pwWrap}>
        <TextInput
          style={[s.input, s.pwInput, { backgroundColor: colors.surface, color: colors.text }]}
          placeholder="New password"
          placeholderTextColor={colors.subtext}
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!show}
          autoCapitalize="none"
          textContentType="newPassword"
        />
        <Pressable
          style={s.eyeBtn}
          onPress={() => setShow(v => !v)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={show ? 'Hide password' : 'Show password'}>
          <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={20} color={colors.subtext} />
        </Pressable>
      </View>
      <TextInput
        style={[s.input, { backgroundColor: colors.surface, color: colors.text }]}
        placeholder="Confirm new password"
        placeholderTextColor={colors.subtext}
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry={!show}
        autoCapitalize="none"
        textContentType="newPassword"
      />
      <Text style={[s.hint, { color: colors.subtext }]}>{PASSWORD_HINT}</Text>
      <AuthButton label="Save Password" onPress={handleSave} busy={loading} />
    </AuthPage>
  );
}

const s = StyleSheet.create({
  input:   { height: 52, borderRadius: 18, paddingHorizontal: 16, fontSize: 16 },
  pwWrap:  { justifyContent: 'center' },
  pwInput: { paddingRight: 48 },
  eyeBtn:  { position: 'absolute', right: 0, top: 0, bottom: 0, width: 48, alignItems: 'center', justifyContent: 'center' },
  hint:    { fontSize: 13, lineHeight: 18, paddingHorizontal: 4, marginTop: -2 },
});
