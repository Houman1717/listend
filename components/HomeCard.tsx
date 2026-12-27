import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { hex, mix, rgb } from '@/lib/coverColor';

/** A solid block and what's written on it. */
export type HomeCardColors = { bg: string; text: string; subtext?: string };

/**
 * The card at the top of Home, whichever one it is: a block of colour with a
 * heading, a line, one button, and a picture on the right. The whole card
 * presses, not just the button.
 */
export function HomeCard({ c, big, title, sub, action, icon, art, below, onPress, onDismiss }: {
  c: HomeCardColors;
  /** A word or year in huge type over the title. */
  big?: string;
  title: string;
  sub: string;
  /** The button. */
  action: string;
  icon?: React.ComponentProps<typeof FontAwesome>['name'];
  art?: ReactNode;
  /** Full width, between the words and the button. */
  below?: ReactNode;
  onPress: () => void;
  /** Leave out for a card that goes away by itself. */
  onDismiss?: () => void;
}) {
  const subtext = c.subtext ?? hex(mix(rgb(c.text), rgb(c.bg), 0.18));
  const button = (
    <View style={[s.button, !!below && s.wide, { backgroundColor: c.text }]}>
      {icon && <FontAwesome name={icon} size={12} color={c.bg} />}
      <Text style={[s.buttonText, { color: c.bg }]}>{action}</Text>
    </View>
  );
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${big ? `${big}, ` : ''}${title}. ${sub} ${action}`}
      style={({ pressed }) => [s.card, { backgroundColor: c.bg, opacity: pressed ? 0.9 : 1 }]}>
      <View style={s.row}>
        <View style={s.words}>
          {!!big && <Text style={[s.big, { color: c.text }]} numberOfLines={1}>{big}</Text>}
          <Text style={[s.title, { color: c.text }, !art && s.clear]} numberOfLines={3}>{title}</Text>
          <Text style={[s.sub, { color: subtext }]}>{sub}</Text>
          {!below && button}
        </View>
        {art}
      </View>
      {below}
      {!!below && button}
      {onDismiss && (
        <Pressable onPress={onDismiss} hitSlop={12} accessibilityRole="button" accessibilityLabel="Dismiss" style={({ pressed }) => [s.close, { opacity: pressed ? 0.5 : 1 }]}>
          <FontAwesome name="times" size={14} color={subtext} />
        </Pressable>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  card:       { marginHorizontal: 16, marginTop: 14, marginBottom: 2, padding: 18, borderRadius: 24 },
  row:        { flexDirection: 'row', alignItems: 'center', gap: 14 },
  words:      { flex: 1 },
  big:        { fontSize: 54, lineHeight: 58, fontWeight: '800', letterSpacing: -3 },
  title:      { fontSize: 21, lineHeight: 25, fontWeight: '800', letterSpacing: -0.6 },
  clear:      { paddingRight: 24 },
  sub:        { fontSize: 14, lineHeight: 19, fontWeight: '500', marginTop: 4 },
  button:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, alignSelf: 'flex-start', height: 38, paddingHorizontal: 17, borderRadius: 19, marginTop: 14 },
  wide:       { alignSelf: 'stretch', height: 46, borderRadius: 23, marginTop: 16 },
  buttonText: { fontSize: 14.5, fontWeight: '800', letterSpacing: -0.2 },
  close:      { position: 'absolute', top: 10, right: 10, width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
});
