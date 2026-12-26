import { Platform } from 'react-native';
import { useIsFocused, useNavigationState, useRoute } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';

// The root Stack's `presentation: 'modal'` screens (see app/_layout.tsx).
const SHEETS = new Set(['modal', 'log-album', 'album-detail', 'pick-item']);

/** On an iOS sheet, or a screen pushed inside one: its top isn't the phone's top. */
export function useInSheet(): boolean {
  const { key } = useRoute();
  return useNavigationState(state => {
    const upToHere = state.routes.slice(0, state.routes.findIndex(r => r.key === key) + 1);
    return Platform.OS === 'ios' && upToHere.some(r => SHEETS.has(r.name));
  });
}

// The clock and battery sit on the cover's colour, which can be light in dark
// mode and the other way round. Not on an iOS sheet, or a screen pushed inside
// one: there the clock is above the sheet, on the dimmed page behind it. And
// only while the screen is in front — it stays mounted under whatever is opened
// on top of it.
export function CoverStatusBar({ cover }: { cover: { isDark: boolean } | null }) {
  const focused = useIsFocused();
  const inSheet = useInSheet();
  return cover && focused && !inSheet ? <StatusBar style={cover.isDark ? 'light' : 'dark'} /> : null;
}
