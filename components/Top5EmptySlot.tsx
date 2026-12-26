import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { textOn } from '@/lib/coverColor';

/** An open spot in a Top 5: the next one to fill is solid with a +, the rest wait with their number. */
export default function Top5EmptySlot({ place, next, size, radius, colors }: {
  /** 1 to 5. */
  place: number;
  next: boolean;
  size: number;
  radius: number;
  colors: { tint: string; subtext: string };
}) {
  return (
    <View style={[s.slot, { width: size, height: size, borderRadius: radius, backgroundColor: next ? colors.tint : `${colors.tint}2E` }]}>
      {next ? (
        <FontAwesome name="plus" size={Math.round(size * 0.3)} color={textOn(colors.tint)} />
      ) : (
        <Text style={{ color: colors.subtext, fontSize: Math.round(size * 0.3), fontWeight: '800' }}>{place}</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  slot: { alignItems: 'center', justifyContent: 'center' },
});
