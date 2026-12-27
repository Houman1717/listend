import { createContext, useContext, useMemo, useState } from 'react';
import { useColorScheme as useSystemColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { launchLook, THEME_PREFERENCE_KEY } from '@/lib/launchLook';

export type ThemePreference = 'dark' | 'light' | 'system';


interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  colorScheme: 'dark' | 'light';
}

const ThemeContext = createContext<ThemeContextValue>({
  preference: 'system',
  setPreference: () => {},
  colorScheme: 'dark',
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useSystemColorScheme() ?? 'dark';
  const [preference, setPreferenceState] = useState<ThemePreference>(() => {
    // Already read: the app isn't drawn until it is (app/_layout).
    const saved = launchLook().preference;
    return saved === 'dark' || saved === 'light' ? saved : 'system';
  });

  function setPreference(p: ThemePreference) {
    setPreferenceState(p);
    AsyncStorage.setItem(THEME_PREFERENCE_KEY, p);
  }

  const colorScheme: 'dark' | 'light' =
    preference === 'system' ? systemScheme : preference;

  return (
    <ThemeContext.Provider value={{ preference, setPreference, colorScheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

/** Puts everything inside in dark or light, for a Pro app colour that is one or the other. */
export function SchemeOverride({ scheme, children }: { scheme: 'dark' | 'light' | null; children: React.ReactNode }) {
  const theme = useContext(ThemeContext);
  const value = useMemo(() => (scheme ? { ...theme, colorScheme: scheme } : theme), [theme, scheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

// Drop-in replacement for react-native's useColorScheme — returns the
// user's explicit preference (or system default when set to "system").
export function useColorScheme() {
  return useContext(ThemeContext).colorScheme;
}
