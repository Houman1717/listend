import { useState } from 'react';
import { Text, StyleSheet, ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { useAppColors, useProfileColors } from '@/hooks/useAppColors';
import { FilterTabs } from '@/components/ListChrome';
import ProThemePicker from '@/components/ProThemePicker';

type Tab = 'profile' | 'app';

const TABS: { key: Tab; label: string }[] = [
  { key: 'profile', label: 'Profile' },
  { key: 'app',     label: 'App' },
];

const ABOUT: Record<Tab, string> = {
  profile: 'What everyone sees when they open your profile.',
  app:     'The rest of the app. Only you see this.',
};

/** Two colours to choose: your profile's, and the app's. Each tab wears its own. */
export default function ThemeScreen() {
  const appColors = useAppColors();
  const profileColors = useProfileColors();
  const { isPro, proLoaded } = usePro();
  const [tab, setTab] = useState<Tab>(useLocalSearchParams<{ tab?: string }>().tab === 'app' ? 'app' : 'profile');
  const colors = tab === 'profile' ? profileColors : appColors;

  return (
    <>
    <Stack.Screen options={{
      headerStyle: { backgroundColor: colors.background },
      headerTintColor: colors.text,
      headerShadowVisible: false,
    }} />
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
      <FilterTabs tabs={TABS} active={tab} onChange={setTab} colors={colors} />
      <Text style={[s.about, { color: colors.subtext }]}>{ABOUT[tab]}</Text>
      {proLoaded && !isPro && (
        <Text style={[s.proHint, { color: colors.text }]}>Unlock every colour with Listend Pro.</Text>
      )}
      <ProThemePicker key={tab} isDark={colors.isDark} forApp={tab === 'app'} />
    </ScrollView>
    </>
  );
}

const s = StyleSheet.create({
  content: { paddingBottom: 40 },
  about:   { fontSize: 14, lineHeight: 20, marginHorizontal: 16, marginTop: 4, marginBottom: 16 },
  proHint: { fontSize: 14, fontWeight: '700', marginHorizontal: 16, marginTop: -8, marginBottom: 16 },
});
