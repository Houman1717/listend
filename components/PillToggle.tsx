import { StyleSheet, View, Text, Pressable } from 'react-native';
import { textOn } from '@/lib/coverColor';

/** The small two-way switch in the corner of a stats card. */
export function PillToggle<T extends string>({ options, value, onChange, colors }: {
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
  colors: { tint: string; track: string; subtext: string };
}) {
  return (
    <View style={[s.track, { backgroundColor: colors.track }]}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={[s.btn, on && { backgroundColor: colors.tint }]}>
            <Text style={[s.text, { color: on ? textOn(colors.tint) : colors.subtext }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 999, padding: 3 },
  btn:   { paddingHorizontal: 11, paddingVertical: 5, borderRadius: 999 },
  text:  { fontSize: 12.5, fontWeight: '700' },
});
