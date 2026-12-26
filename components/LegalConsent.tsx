import { View, Text, StyleSheet, Linking } from 'react-native';
import { useColorScheme } from '@/components/useColorScheme';
import { linkColor } from '@/constants/Colors';

const TERMS_URL   = 'https://listend.uk/terms';
const PRIVACY_URL = 'https://listend.uk/privacy';

/**
 * Inline EULA / terms consent shown on the signup & login screens.
 * Required by App Store guideline 1.2 (user-generated content): users must
 * agree to terms with a no-tolerance policy before registering or logging in.
 */
export function LegalConsent({ verb = 'continuing', color }: { verb?: string; color: string }) {
  const link = [s.link, { color: linkColor({ isDark: useColorScheme() === 'dark' }) }];
  return (
    <View style={s.wrap}>
      <Text style={[s.text, { color }]}>
        By {verb}, you agree to our{' '}
        <Text style={link} onPress={() => Linking.openURL(TERMS_URL)}>Terms of Use</Text>
        {' '}and{' '}
        <Text style={link} onPress={() => Linking.openURL(PRIVACY_URL)}>Privacy Policy</Text>.
        {' '}Listend has zero tolerance for objectionable content or abusive behavior.
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { width: '100%', marginTop: 16, paddingHorizontal: 4 },
  text: { fontSize: 12, lineHeight: 17, textAlign: 'center' },
  link: { textDecorationLine: 'underline' },
});
