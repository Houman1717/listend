import Ionicons from '@expo/vector-icons/Ionicons';

export function ProBadge({ size = 'sm', color = '#D4A017' }: { size?: 'sm' | 'xs'; color?: string }) {
  return <Ionicons name="checkmark-circle" size={size === 'xs' ? 13 : 16} color={color} />;
}
