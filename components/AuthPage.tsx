import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { useColorScheme } from '@/components/useColorScheme';
import Colors from '@/constants/Colors';
import { accentHero } from '@/lib/coverColor';

/**
 * The password and "check your email" pages: the same solid top as the sign-up
 * steps, with what to do in it and the form underneath. No native header here.
 */
export function AuthPage({ icon, title, sub, children }: {
  icon: ComponentProps<typeof Ionicons>['name'];
  title: string;
  sub: ReactNode;
  children?: ReactNode;
}) {
  const colors = Colors[useColorScheme() ?? 'dark'];
  const insets = useSafeAreaInsets();
  const top = accentHero(colors);
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <CoverStatusBar cover={top} />
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}>
        {/* Carries the colour on when the page is pulled down past its top. */}
        <View style={[s.overscroll, { backgroundColor: top.bg }]} />
        <View style={[s.top, { backgroundColor: top.bg, paddingTop: insets.top + 40 }]}>
          <View style={[s.icon, { backgroundColor: top.text }]}>
            <Ionicons name={icon} size={28} color={top.bg} />
          </View>
          <Text style={[s.title, { color: top.text }]}>{title}</Text>
          <Text style={[s.sub, { color: top.subtext }]}>{sub}</Text>
        </View>
        <View style={s.body}>{children}</View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function AuthButton({ label, onPress, busy }: { label: string; onPress: () => void; busy?: boolean }) {
  const top = accentHero(Colors[useColorScheme() ?? 'dark']);
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.btn, { backgroundColor: top.bg, opacity: pressed ? 0.85 : 1 }]}>
      {busy ? <ActivityIndicator color={top.text} /> : <Text style={[s.btnText, { color: top.text }]}>{label}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  overscroll: { position: 'absolute', left: 0, right: 0, top: -600, height: 600 },
  top:        { paddingHorizontal: 24, paddingBottom: 30, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 },
  icon:       { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  title:      { fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  sub:        { fontSize: 15.5, lineHeight: 22, fontWeight: '500', marginTop: 8 },
  body:       { paddingHorizontal: 20, paddingTop: 24, gap: 12 },
  btn:        { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center' },
  btnText:    { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
});
