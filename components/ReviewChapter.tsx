import { useState, type ReactNode } from 'react';
import { StyleSheet, View, Text } from 'react-native';

/**
 * One part of Month or Year in Review under a big heading. The writing and
 * song cards hide themselves when there's too little to show, so the heading
 * goes too when nothing under it rendered.
 */
export function ReviewChapter({ title, color, children }: { title: string; color: string; children: ReactNode }) {
  const [empty, setEmpty] = useState(false);
  return (
    <View style={empty && s.empty}>
      {!empty && <Text style={[s.title, { color }]} accessibilityRole="header">{title}</Text>}
      <View style={s.body} onLayout={e => setEmpty(e.nativeEvent.layout.height < 1)}>{children}</View>
    </View>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.8, marginTop: 14, marginBottom: 12 },
  body:  { gap: 14 },
  // Cancels the page's gap, so a missing part leaves no hole.
  empty: { marginTop: -14 },
});
