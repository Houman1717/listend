import {
  StyleSheet,
  View,
  ActivityIndicator,
  ScrollView,
  Alert,
} from 'react-native';
import { useEffect, useState } from 'react';
import { useRouter, Stack } from 'expo-router';
import { SettingsCard, SettingsRow, SettingsTop, settingsHeader } from '@/components/SettingsLook';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';

export default function PrivacySettingsScreen() {
  const colorScheme = useColorScheme();
  const router      = useRouter();
  const { user }    = useAuth();
  const { isPro, proTheme } = usePro();
  const colors      = (isPro && proTheme !== 'default') ? themeToColors(getProTheme(proTheme)) : Colors[colorScheme ?? 'light'];

  const [isPrivate,  setIsPrivate]  = useState(false);
  const [allowDms,   setAllowDms]   = useState(true);
  const [loading,    setLoading]    = useState(true);
  const [saving,     setSaving]     = useState<'private' | 'dms' | null>(null);

  useEffect(() => {
    if (!user?.id) return;
    supabase
      .from('profiles')
      .select('is_private, allow_dms')
      .eq('id', user.id)
      .single()
      .then(({ data, error }) => {
        if (error) console.error('[PrivacySettings] load error:', error);
        if (data) {
          setIsPrivate(data.is_private ?? false);
          setAllowDms(data.allow_dms ?? true);
        }
        setLoading(false);
      });
  }, [user?.id]);

  async function togglePrivate(value: boolean) {
    if (!user?.id || saving) return;
    setIsPrivate(value);
    setSaving('private');
    const { error } = await supabase
      .from('profiles')
      .update({ is_private: value })
      .eq('id', user.id);
    if (error) {
      console.error('[PrivacySettings] update is_private error:', error);
      setIsPrivate(!value);
      Alert.alert('Error', 'Could not save setting. Please try again.');
    }
    setSaving(null);
  }

  async function toggleAllowDms(value: boolean) {
    if (!user?.id || saving) return;
    setAllowDms(value);
    setSaving('dms');
    const { error } = await supabase
      .from('profiles')
      .update({ allow_dms: value })
      .eq('id', user.id);
    if (error) {
      console.error('[PrivacySettings] update allow_dms error:', error);
      setAllowDms(!value);
      Alert.alert('Error', 'Could not save setting. Please try again.');
    }
    setSaving(null);
  }

  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <Stack.Screen options={settingsHeader(colors)} />
        <ActivityIndicator color={colors.tint} />
      </View>
    );
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.content}>
      <SettingsTop
        title={isPrivate ? 'Your account is private' : 'Your account is public'}
        sub={isPrivate
          ? 'Only followers you approve can see your library, reviews and playlists.'
          : 'Anyone can see your library, reviews and playlists.'}
        colors={colors}
      />

      <SettingsCard colors={colors}>
        <SettingsRow icon="lock" title="Private account" sub="You approve who follows you."
          colors={colors} value={isPrivate} onChange={togglePrivate} disabled={saving === 'private'} />
        <SettingsRow icon="comment" title="Allow direct messages" sub="When off, no one can send you a DM."
          colors={colors} value={allowDms} onChange={toggleAllowDms} disabled={saving === 'dms'} />
        <SettingsRow icon="ban" title="Blocked users" colors={colors} onPress={() => router.push('/blocked-users')} />
      </SettingsCard>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: 40 },
  center:  { flex: 1, justifyContent: 'center', alignItems: 'center' },
});
