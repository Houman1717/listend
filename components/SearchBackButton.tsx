import { Pressable } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import type { AppColors } from '@/hooks/useAppColors';

/** The round button beside a search bar at the very top of a page. */
export function SearchBackButton({ colors, onPress }: { colors: AppColors; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={({ pressed }) => ({
        width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
        backgroundColor: colors.surface, opacity: pressed ? 0.6 : 1,
      })}>
      <FontAwesome name="chevron-left" size={16} color={colors.text} style={{ marginRight: 2 }} />
    </Pressable>
  );
}
