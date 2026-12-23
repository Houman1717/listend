import {
  StyleSheet,
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Animated,
  Dimensions,
  BackHandler,
  Keyboard,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useNavigation, useLocalSearchParams } from 'expo-router';
import { useState, useEffect, useRef, useCallback } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidKeyboardHeight } from '@/hooks/useAndroidKeyboardHeight';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  normalizeUsername,
  validateUsername,
  checkUsernameAvailable,
  isAutoUsername,
  suggestUsername,
  USERNAME_MIN,
  USERNAME_MAX,
} from '@/lib/userHandle';
import { useColorScheme } from '@/context/ThemeContext';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';

// ─── Constants ────────────────────────────────────────────────────────────────

const DARK_BG   = '#1c1410';
const CARD_BG   = '#2e2018';
const BORDER    = '#2a1e14';
const TEXT      = '#f5e6c8';
const SUBTEXT   = '#a07850';
const ACCENT    = '#D4A017';
const AVATAR_SIZE = 80;
const { width: SCREEN_W } = Dimensions.get('window');

// ─── Toast ────────────────────────────────────────────────────────────────────

function Toast({ message, visible }: { message: string; visible: boolean }) {
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.delay(1800),
        Animated.timing(opacity, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]).start();
    }
  }, [visible]);

  return (
    <Animated.View style={[t.wrap, { opacity }]} pointerEvents="none">
      <View style={t.pill}>
        <FontAwesome name="check-circle" size={14} color="#fff" />
        <Text style={t.text}>{message}</Text>
      </View>
    </Animated.View>
  );
}

const t = StyleSheet.create({
  wrap: {
    position: 'absolute',
    bottom: 40, left: 0, right: 0,
    alignItems: 'center',
    zIndex: 99,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#2a1e14',
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#3a2818',
  },
  text: { color: TEXT, fontSize: 14, fontWeight: '600' },
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

const API_URL = process.env.EXPO_PUBLIC_API_URL;

async function pickImage(): Promise<{ uri: string; base64: string } | null> {
  const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (status !== 'granted') {
    Alert.alert('Permission needed', 'Please allow access to your photo library.');
    return null;
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsEditing: true,
    quality: 0.85,
    base64: true,
  });
  if (result.canceled || !result.assets[0].base64) return null;
  return { uri: result.assets[0].uri, base64: result.assets[0].base64 };
}

async function uploadViaBackend(
  endpoint: 'upload-avatar' | 'upload-cover',
  userId: string,
  base64: string,
  token: string,
): Promise<string> {
  const url = `${API_URL}/api/${endpoint}`;
  const res = await fetch(url, {
    method:  'POST',
    headers: {
      'Content-Type':  'application/json',
      Authorization:   `Bearer ${token}`,
    },
    body:    JSON.stringify({ user_id: userId, image_base64: base64 }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? `Upload failed (${res.status})`);
  return json.url;
}

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function EditProfileScreen() {
  const router     = useRouter();
  const navigation = useNavigation();
  const insets     = useSafeAreaInsets();
  const keyboardHeight = useAndroidKeyboardHeight();
  // onboarding=1: the first sign-up step (then first-albums, then Find People).
  // No way back out of it, or people land on Home without logging anything.
  const { onboarding } = useLocalSearchParams<{ onboarding?: string }>();
  const isOnboarding = onboarding === '1';
  // The onboarding footer already includes insets.bottom.
  const keyboardPad = keyboardHeight > 0 ? keyboardHeight + (isOnboarding ? 0 : insets.bottom) : 0;
  const { user }   = useAuth();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const { isPro, proTheme } = usePro();
  const proColors = (isPro && proTheme !== 'default') ? themeToColors(getProTheme(proTheme))
    // Same palette as the onboarding steps that follow.
    : isOnboarding ? Colors[isDark ? 'dark' : 'light'] : null;

  // Dynamic colors — pro theme overrides dark/light defaults
  const bg      = proColors ? proColors.background : isDark ? DARK_BG  : '#FAF7F4';
  const cardBg  = proColors ? proColors.surface    : isDark ? CARD_BG  : '#FFFFFF';
  const border  = proColors ? proColors.border     : isDark ? BORDER   : '#e8ddd0';
  const text    = proColors ? proColors.text       : isDark ? TEXT     : '#1A0F0A';
  const subtext = proColors ? proColors.subtext    : isDark ? SUBTEXT  : '#7a5c3a';
  const accent  = proColors ? proColors.tint       : ACCENT;

  // Form state
  const [displayName, setDisplayName] = useState('');
  const [username,    setUsername]    = useState('');
  // The username exactly as it was loaded. Validation runs only when the user
  // actually edits the field: an account still on an auto-generated placeholder
  // ("s6hpjrhf7r_eb990498399b" — 24 chars) must still be able to save a bio
  // change without being blocked by rules that placeholder was never held to.
  const [loadedUsername, setLoadedUsername] = useState('');
  const [usernameError,  setUsernameError]  = useState<string | null>(null);
  const [bio,         setBio]         = useState('');



  const [avatarUri,    setAvatarUri]    = useState<string | null>(null);
  const [avatarBase64, setAvatarBase64] = useState<string | null>(null);

  const [loading,   setLoading]   = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving,    setSaving]    = useState(false);
  const [toast,     setToast]     = useState(false);

  // ── Load existing profile ─────────────────────────────────────────────────
  const loadProfile = useCallback(() => {
    if (!user) return;
    setLoading(true);
    setLoadError(false);
    supabase
      .from('profiles')
      .select('display_name, username, bio, avatar_url')
      .eq('id', user.id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) {
          // Never fall through to an editable empty form — saving it would
          // overwrite the real profile with blanks.
          console.error('[EditProfile] profile load failed:', error?.message ?? 'no row');
          setLoadError(true);
          setLoading(false);
          return;
        }
        // Apple/Google never ask for a username, so those accounts arrive with a
        // random placeholder (sometimes in the name too). Offer something usable
        // instead; it differs from loadedUsername, so saving validates it.
        const unnamed = isOnboarding && isAutoUsername(data.username, user.id);
        const name    = unnamed && data.display_name === data.username ? '' : data.display_name ?? '';
        setDisplayName(name);
        setUsername(unnamed ? suggestUsername(name) : data.username ?? '');
        setLoadedUsername(data.username  ?? '');
        setBio(        data.bio          ?? '');
        setAvatarUri(  data.avatar_url   ?? null);
        setLoading(false);
      });
  }, [user, isOnboarding]);

  useEffect(() => { loadProfile(); }, [loadProfile]);

  // Android's back button would skip the rest of onboarding too.
  useEffect(() => {
    if (!isOnboarding) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [isOnboarding]);

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    // Guard: never save before the profile has actually loaded, or after a load
    // failure — the form state would be blank and the upsert would wipe the
    // real profile (name + avatar).
    if (!user || loading || loadError) return;
    // The keyboard would cover the username error under the Continue button.
    if (isOnboarding) Keyboard.dismiss();

    const trimmedUsername = username.trim();
    if (trimmedUsername !== loadedUsername) {
      // Save lives in the header, so an inline error alone can be missed when
      // the form is scrolled — surface it both ways.
      const problem = validateUsername(trimmedUsername)
        ?? await checkUsernameAvailable(trimmedUsername, user.id);
      if (problem) {
        setUsernameError(problem);
        if (!isOnboarding) Alert.alert('Username', problem);
        return;
      }
    }
    setUsernameError(null);
    setSaving(true);

    try {
      let { data: { session } } = await supabase.auth.getSession();

      if (!session) {
        const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError || !refreshed.session) {
          Alert.alert('Not authenticated', 'Your session has expired. Please sign in again.');
          setSaving(false);
          return;
        }
        session = refreshed.session;
      }

      let finalAvatarUrl = avatarUri;
      if (avatarBase64) {
        finalAvatarUrl = await uploadViaBackend('upload-avatar', user.id, avatarBase64, session.access_token);
      }

      const { error } = await supabase
        .from('profiles')
        .upsert(
          {
            id:              user.id,
            display_name:    displayName.trim(),
            username:        trimmedUsername,
            bio:             bio.trim(),


            avatar_url:      finalAvatarUrl,
          },
          { onConflict: 'id' },
        );

      if (error) throw error;

      setLoadedUsername(trimmedUsername);
      if (finalAvatarUrl) setAvatarUri(finalAvatarUrl);
      setAvatarBase64(null);

      if (isOnboarding) {
        router.replace('/first-albums?source=onboarding');
        return;
      }

      setToast(true);
      setTimeout(() => {
        setToast(false);
        router.back();
      }, 2400);
    } catch (err: any) {
      // Claimed by someone else between the check and the write.
      if (err?.code === '23505') {
        setUsernameError('That username was just taken. Try another.');
        return;
      }
      Alert.alert('Error saving profile', err?.message ?? 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }, [user, loading, loadError, displayName, username, loadedUsername, bio, avatarUri, avatarBase64, isOnboarding]);

  // ── Inject Save button into header ───────────────────────────────────────
  useEffect(() => {
    navigation.setOptions({
      headerStyle: { backgroundColor: bg },
      headerTintColor: text,
      headerShadowVisible: false,
      ...(isOnboarding ? {
        title: 'Your Profile', headerBackVisible: false, headerLeft: () => null, gestureEnabled: false,
      } : null),
      headerRight: isOnboarding ? undefined : () =>
        saving ? (
          <ActivityIndicator color={accent} style={{ marginRight: 16 }} />
        ) : (loading || loadError) ? null : (
          <Pressable
            onPress={handleSave}
            hitSlop={10}
            style={{ paddingHorizontal: 16 }}
          >
            <Text style={{ color: accent, fontSize: 16, fontWeight: '700' }}>Save</Text>
          </Pressable>
        ),
    });
  }, [navigation, handleSave, saving, loading, loadError, bg, text, accent, isOnboarding]);

  // ── Image pickers ─────────────────────────────────────────────────────────
  async function onPickAvatar() {
    const picked = await pickImage();
    if (picked) { setAvatarUri(picked.uri); setAvatarBase64(picked.base64); }
  }

  // ── Loading state ─────────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: bg }]}>
        <ActivityIndicator color={accent} size="large" />
      </View>
    );
  }

  // ── Load failed — don't show an editable blank form ───────────────────────
  if (loadError) {
    return (
      <View style={[s.center, { backgroundColor: bg, paddingHorizontal: 32 }]}>
        <FontAwesome name="exclamation-circle" size={32} color={subtext} />
        <Text style={{ color: text, fontSize: 16, fontWeight: '600', marginTop: 16, textAlign: 'center' }}>
          Couldn't load your profile
        </Text>
        <Text style={{ color: subtext, fontSize: 14, marginTop: 8, textAlign: 'center' }}>
          Check your connection and try again — your profile hasn't changed.
        </Text>
        <Pressable
          onPress={loadProfile}
          style={{ marginTop: 20, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10, backgroundColor: accent }}
        >
          <Text style={{ color: '#fff', fontWeight: '700' }}>Retry</Text>
        </Pressable>
        {isOnboarding && (
          <Pressable
            onPress={() => router.replace('/first-albums?source=onboarding')}
            hitSlop={10}
            style={{ marginTop: 18 }}>
            <Text style={{ color: subtext, fontWeight: '600' }}>Skip for now</Text>
          </Pressable>
        )}
      </View>
    );
  }

  const avatarInitial = (displayName || username || user?.email || '?')
    .charAt(0).toUpperCase();

  return (
    <View style={[s.root, { backgroundColor: bg, paddingBottom: keyboardPad }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={88}>

        <ScrollView
          contentContainerStyle={s.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>

          {isOnboarding && (
            <View style={s.intro}>
              <Text style={[s.introTitle, { color: text }]}>Set up your profile</Text>
              <Text style={[s.introLead, { color: subtext }]}>
                This is how people will see and find you on Listend. You can change it any time.
              </Text>
            </View>
          )}

          {/* ── Avatar ─────────────────────────────────────────────────── */}
          <View style={s.photoBlock}>
            <Pressable
              style={[s.avatarWrap, { borderColor: bg, backgroundColor: isDark ? '#2a1e14' : '#e8ddd0' }]}
              onPress={onPickAvatar}
            >
              {avatarUri ? (
                <ExpoImage source={{ uri: avatarUri }} style={s.avatarImg} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.avatarPlaceholder, { backgroundColor: isDark ? '#2a1e14' : '#e8ddd0' }]}>
                  <Text style={[s.avatarInitial, { color: accent }]}>{avatarInitial}</Text>
                </View>
              )}
              <View style={[s.avatarEditBadge, { backgroundColor: accent, borderColor: bg }]}>
                <FontAwesome name="camera" size={10} color="#fff" />
              </View>
            </Pressable>
          </View>

          {/* ── Form fields ────────────────────────────────────────────── */}
          <View style={s.form}>

            {/* Display name */}
            <View style={s.fieldGroup}>
              <Text style={[s.label, { color: subtext }]}>DISPLAY NAME</Text>
              <TextInput
                style={[s.input, { backgroundColor: cardBg, borderColor: border, color: text }]}
                value={displayName}
                onChangeText={setDisplayName}
                placeholder="Your name"
                placeholderTextColor={subtext}
                autoCapitalize="words"
              />
            </View>

            {/* Username */}
            <View style={s.fieldGroup}>
              <Text style={[s.label, { color: subtext }]}>USERNAME</Text>
              <TextInput
                style={[s.input, { backgroundColor: cardBg, borderColor: usernameError ? '#c0392b' : border, color: text }]}
                value={username}
                onChangeText={(t) => { setUsername(normalizeUsername(t)); setUsernameError(null); }}
                placeholder="username"
                placeholderTextColor={subtext}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={USERNAME_MAX}
              />
              {usernameError ? (
                <Text style={[s.charCount, { color: '#c0392b', marginTop: 6 }]}>{usernameError}</Text>
              ) : isOnboarding ? (
                <Text style={[s.charCount, { color: subtext }]}>
                  {USERNAME_MIN}–{USERNAME_MAX} characters: letters, numbers and underscores.
                </Text>
              ) : null}
            </View>

            {/* Bio */}
            <View style={s.fieldGroup}>
              <View style={s.labelRow}>
                <Text style={[s.label, { color: subtext }]}>BIO</Text>
                <Text style={[s.charCount, { color: subtext }, bio.length > 140 && s.charCountWarn]}>
                  {bio.length}/150
                </Text>
              </View>
              <TextInput
                style={[s.input, s.inputMulti, { backgroundColor: cardBg, borderColor: border, color: text }]}
                value={bio}
                onChangeText={v => v.length <= 150 && setBio(v)}
                placeholder="Tell people about yourself…"
                placeholderTextColor={subtext}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
            </View>


          </View>

          <View style={{ height: 48 }} />
        </ScrollView>

        {isOnboarding && (
          <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16), borderTopColor: border, backgroundColor: bg }]}>
            <Pressable
              onPress={handleSave}
              disabled={saving}
              style={({ pressed }) => [s.continueBtn, { backgroundColor: accent, opacity: pressed || saving ? 0.8 : 1 }]}>
              {saving
                ? <ActivityIndicator color="#fff" />
                : <Text style={s.continueText}>Continue</Text>}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      <Toast message="Profile saved!" visible={toast} />
    </View>
  );
}

// ─── Link input row ───────────────────────────────────────────────────────────


// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  root:   { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { paddingBottom: 16 },

  // ── Onboarding (matches first-albums / Find People) ──────────────────────
  intro:        { paddingHorizontal: 20, paddingTop: 8, gap: 6 },
  introTitle:   { fontSize: 24, fontWeight: '800', letterSpacing: -0.5 },
  introLead:    { fontSize: 14, lineHeight: 20 },
  footer:       { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: StyleSheet.hairlineWidth },
  continueBtn:  { height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  continueText: { color: '#fff', fontSize: 16, fontWeight: '700' },

  // ── Photo block ──────────────────────────────────────────────────────────
  photoBlock: {
    position: 'relative',
    marginBottom: 0,
  },
  avatarWrap: {
    alignSelf: 'center',
    marginTop: 20,
    marginBottom: 8,
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    borderWidth: 3,
  },
  // The photo rounds itself: clipping the wrap would cut the camera badge off.
  avatarImg: { width: '100%', height: '100%', borderRadius: AVATAR_SIZE / 2 },
  avatarPlaceholder: {
    flex: 1,
    borderRadius: AVATAR_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { color: ACCENT, fontSize: 28, fontWeight: '700' },
  avatarEditBadge: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    backgroundColor: ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // ── Form ──────────────────────────────────────────────────────────────────
  form: { paddingHorizontal: 20, gap: 20 },
  fieldGroup: { gap: 6 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  charCount: { fontSize: 12 },
  charCountWarn: { color: '#FF6B6B' },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 15,
  },
  inputMulti: {
    minHeight: 90,
    paddingTop: 13,
  },
  linkGroup: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 12,
    overflow: 'hidden',
  },
  linkSep: {
    height: StyleSheet.hairlineWidth,
    marginLeft: 48,
  },
});
