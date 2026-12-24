import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useAuth } from '@/context/AuthContext';
import { usePro } from '@/context/ProContext';
import { contrast, hex, mix, rgb } from '@/lib/coverColor';
import { getProTheme } from '@/lib/proThemes';
import { useProRingTheme } from '@/lib/proRings';

const GOLD = '#D4A017';

/** The theme's colour, lightened or darkened until it shows up on `on`. */
function ringColor(theme: string, on: string): string {
  let c = rgb(theme === 'default' ? GOLD : getProTheme(theme).accent);
  const bg = rgb(on);
  const white = rgb('#FFFFFF'), ink = rgb('#1A0F0A');
  const end = contrast(white, bg) > contrast(ink, bg) ? white : ink;
  for (let i = 0; i < 20 && contrast(c, bg) < 2.2; i++) c = mix(c, end, 0.08);
  return hex(c);
}

/**
 * Wraps a round profile picture and draws a ring in the person's theme colour
 * if they're Pro. The ring sits outside the picture without taking up space, so
 * lists line up the same for everyone.
 */
export function ProRing({ who, theme, size, on, gap: ownGap, style, children }: {
  /** The person's id or username. */
  who?: string | null;
  /** Their theme, where the screen already knows it (null = not Pro). */
  theme?: string | null;
  size: number;
  /** The colour behind the picture. Defaults to the page background. */
  on?: string;
  /** Space between picture and ring; 0 where the picture brings its own border. */
  gap?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const scheme = useColorScheme();
  const { user } = useAuth();
  const { isPro, proTheme } = usePro();
  const mine = !!user && who === user.id;
  const found = useProRingTheme(theme !== undefined || mine ? null : who);
  const key = theme !== undefined ? theme : mine ? (isPro ? proTheme : null) : found;

  const width = size >= 80 ? 4 : size >= 44 ? 2.5 : 2;
  const gap = ownGap ?? (size >= 80 ? 3 : size >= 44 ? 2 : 1.5);
  const out = width + gap;

  return (
    <View style={[{ width: size, height: size, flexShrink: 0 }, style]}>
      {children}
      {key && (
        <View
          pointerEvents="none"
          style={[s.ring, {
            top: -out, left: -out, width: size + out * 2, height: size + out * 2,
            borderRadius: size / 2 + out, borderWidth: width,
            borderColor: ringColor(key, on ?? Colors[scheme ?? 'light'].background),
          }]}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({ ring: { position: 'absolute' } });
