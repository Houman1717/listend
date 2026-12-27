import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from './AuthContext';
import { getProTheme, type ProThemeKey } from '@/lib/proThemes';
import { SchemeOverride } from './ThemeContext';
import { capture } from '@/lib/analytics';
import { launchLook, saveAppTheme } from '@/lib/launchLook';

/** What a Pro member picked for the app: a theme, or whatever their profile has. */
export type AppThemeChoice = ProThemeKey | 'profile';

// Kept on the phone, like light and dark mode: only its owner ever sees it.
const appThemeStorage = (userId: string) => `app_theme:${userId}`;
// The profile's theme as last seen, so an app that follows it opens in colour.
const lastThemeStorage = (userId: string) => `last_pro_theme:${userId}`;

interface ProContextValue {
  isPro: boolean;
  /** False until the profile row has been read. Upsell UI must wait on this,
   *  otherwise a paying user is treated as free for the length of the query. */
  proLoaded: boolean;
  proTheme: ProThemeKey;
  setProTheme: (theme: ProThemeKey) => Promise<void>;
  /** Null until they pick one. */
  appTheme: AppThemeChoice | null;
  setAppTheme: (theme: AppThemeChoice) => void;
  /** The theme the app is in now, or null for Listend's own colours, which follow light and dark mode. */
  appThemeKey: ProThemeKey | null;
  paywallVisible: boolean;
  /** Which screen opened the paywall, for the funnel in PostHog. */
  paywallSource: string;
  /** `source` names the screen or button that opened it, e.g. 'my_stats'. */
  showPaywall: (source: string) => void;
  hidePaywall: () => void;
  refreshPro: () => void;
  markProActive: () => void;
}

const ProContext = createContext<ProContextValue>({
  isPro: false,
  proLoaded: false,
  proTheme: 'default',
  setProTheme: async () => {},
  appTheme: null,
  setAppTheme: () => {},
  appThemeKey: null,
  paywallVisible: false,
  paywallSource: 'unknown',
  showPaywall: () => {},
  hidePaywall: () => {},
  refreshPro: () => {},
  markProActive: () => {},
});

export function ProProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [isPro,           setIsPro]           = useState(false);
  const [proLoaded,       setProLoaded]       = useState(false);
  const [proTheme,        setProThemeState]   = useState<ProThemeKey>('default');
  const [appTheme,        setAppThemeState]   = useState<AppThemeChoice | null>(null);
  // Whether their profile has said if they're Pro, and whether their saved
  // choices are in. Until both, or offline, the app keeps the colour it had.
  const [profileKnown,    setProfileKnown]    = useState(false);
  const [choicesRead,     setChoicesRead]     = useState(false);
  // The colour the app opened in. Null once it no longer applies.
  const [openedIn,        setOpenedIn]        = useState(() => launchLook().appTheme);
  const [paywallVisible,  setPaywallVisible]  = useState(false);
  const [paywallSource,   setPaywallSource]   = useState('unknown');
  const loadedFor = useRef<string | null>(null);

  const showPaywall = useCallback((source: string) => {
    // Guard against `onPress={showPaywall}`, which would pass the press event.
    const src = typeof source === 'string' ? source : 'unknown';
    capture('paywall_shown', { source: src });
    setPaywallSource(src);
    setPaywallVisible(true);
  }, []);

  const loadPro = useCallback(() => {
    if (!user) return;
    supabase
      .from('profiles')
      .select('is_pro, pro_theme')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {
        if (data) {
          setIsPro(data.is_pro ?? false);
          setProThemeState((data.pro_theme as ProThemeKey) ?? 'default');
          setProfileKnown(true);
          loadedFor.current = user.id;
          AsyncStorage.setItem(lastThemeStorage(user.id), data.pro_theme ?? 'default').catch(() => {});
        }
        // Mark loaded even when the row is missing or the query failed, so a
        // free user isn't left staring at permanently suppressed upsells.
        setProLoaded(true);
      });
  }, [user?.id]);

  useEffect(() => {
    // Auth restores the stored session asynchronously, so `user` is null for a
    // moment on every cold start. Treating that as "signed out" marked Pro as
    // loaded-and-false and flashed the upsells at paying users.
    if (authLoading) return;
    // Genuinely signed out — nothing to wait for.
    if (!user) { loadedFor.current = null; setProLoaded(true); setOpenedIn(null); return; }
    if (loadedFor.current !== user.id) loadPro();
  }, [user?.id, authLoading, loadPro]);

  useEffect(() => {
    setAppThemeState(null);
    setProfileKnown(false);
    setChoicesRead(false);
    if (!user?.id) return;
    let cancelled = false;
    AsyncStorage.multiGet([appThemeStorage(user.id), lastThemeStorage(user.id)])
      .then(([[, app], [, last]]) => {
        if (cancelled) return;
        if (app) setAppThemeState(app as AppThemeChoice);
        if (last && loadedFor.current !== user.id) setProThemeState(last as ProThemeKey);
      })
      .catch(() => {})
      .finally(() => { if (!cancelled) setChoicesRead(true); });
    return () => { cancelled = true; };
  }, [user?.id]);

  function setAppTheme(theme: AppThemeChoice) {
    if (!user) return;
    setOpenedIn(null);
    setAppThemeState(theme);
    AsyncStorage.setItem(appThemeStorage(user.id), theme).catch(() => {});
  }

  const settled = !authLoading && (!user || (profileKnown && choicesRead));
  const appPick = !user || !appTheme || (profileKnown && !isPro) ? 'default' : appTheme === 'profile' ? proTheme : appTheme;
  const ownTheme = appPick === 'default' ? null : appPick;
  const appThemeKey = settled || openedIn === null ? ownTheme : (openedIn || null) as ProThemeKey | null;

  useEffect(() => { if (settled) saveAppTheme(appThemeKey); }, [settled, appThemeKey]);

  async function setProTheme(theme: ProThemeKey) {
    if (!user) return;
    setProThemeState(theme);
    AsyncStorage.setItem(lastThemeStorage(user.id), theme).catch(() => {});
    await supabase.from('profiles').update({ pro_theme: theme }).eq('id', user.id);
  }

  return (
    <ProContext.Provider value={{
      isPro,
      proLoaded,
      proTheme,
      setProTheme,
      appTheme,
      setAppTheme,
      appThemeKey,
      paywallVisible,
      paywallSource,
      showPaywall,
      hidePaywall:  () => setPaywallVisible(false),
      refreshPro:   loadPro,
      // RevenueCat's own purchase/restore result is already ground truth —
      // set it immediately instead of racing the fire-and-forget Supabase
      // mirror write that syncCustomerInfo kicks off in RevenueCatContext.
      markProActive: () => { loadedFor.current = user?.id ?? null; setIsPro(true); setProfileKnown(true); setProLoaded(true); },
    }}>
      <SchemeOverride scheme={appThemeKey && (getProTheme(appThemeKey).isDark ? 'dark' : 'light')}>
        {children}
      </SchemeOverride>
    </ProContext.Provider>
  );
}

export function usePro() {
  return useContext(ProContext);
}

export function useProGate(source: string): () => boolean {
  const { isPro, showPaywall } = usePro();
  return () => {
    if (!isPro) { showPaywall(source); return false; }
    return true;
  };
}
