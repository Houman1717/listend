import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { OfflineBanner } from '@/components/OfflineBanner';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { DarkTheme, DefaultTheme, ThemeProvider as NavThemeProvider } from '@react-navigation/native';
import { useFonts } from 'expo-font';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as SplashScreen from 'expo-splash-screen';
import * as Linking from 'expo-linking';
import { supabase } from '@/lib/supabase';
import { isAutoUsername } from '@/lib/userHandle';
import { useEffect, useRef } from 'react';
import 'react-native-reanimated';
import { PostHogProvider } from 'posthog-react-native';
import { posthog, identifyUser, resetAnalytics, capture } from '@/lib/analytics';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { navigateToReviewNotification } from '@/lib/navigateToReviewNotification';

import { useColorScheme } from '@/components/useColorScheme';
import { ThemeProvider } from '@/context/ThemeContext';
import { AlbumsProvider } from '@/context/AlbumsContext';
import { SongReviewsProvider } from '@/context/SongReviewsContext';
import { SongPlaylistsProvider } from '@/context/SongPlaylistsContext';
import { FlipProvider } from '@/context/FlipContext';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { NotificationsProvider } from '@/context/NotificationsContext';
import { LikedArtistsProvider } from '@/context/LikedArtistsContext';
import { LikedFeaturedPlaylistsProvider } from '@/context/LikedFeaturedPlaylistsContext';
import { FavoritesSyncer } from '@/components/FavoritesSyncer';
import { MonthlyRecapScheduler } from '@/components/MonthlyRecapScheduler';
import { ProProvider } from '@/context/ProContext';
import { RevenueCatProvider } from '@/context/RevenueCatContext';
import { restoreYearCard } from '@/components/YearInReviewHomeCard';
import { ProPaywallModal } from '@/components/ProPaywallModal';
import { HeaderBackButton, needsJsBackButton } from '@/components/HeaderBackButton';
import { configureGoogleSignIn } from '@/lib/auth/googleAuth';

// presentation: 'modal' screens open their own native nav controller and show
// no back button — never give them one.
const MODAL_ROUTES = new Set(['modal', 'log-album', 'album-detail', 'pick-item']);

export {
  // Catch any errors thrown by the Layout component.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Ensure that reloading on `/modal` keeps a back button present.
  initialRouteName: '(tabs)',
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
    ...FontAwesome.font,
    ...MaterialCommunityIcons.font,
  });

  useEffect(() => {
    configureGoogleSignIn();
  }, []);

  useEffect(() => {
    configureGoogleSignIn();
  }, []);

  useEffect(() => {
    configureGoogleSignIn();
  }, []);

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return <RootLayoutNav />;
}

// Handles the deep link that a password-reset email opens
// (listend://reset-password?code=...). Supabase's PKCE flow hands back a
// one-time code that has to be swapped for a session before the new password
// can be saved; the matching code verifier lives in this device's storage,
// which is why the link only works on the device that requested it.
function usePasswordRecoveryLink(
  startRecovery: () => void,
  resolveRecovery: (error?: string | null) => void,
) {
  const router = useRouter();
  const handledUrl = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function handle(url: string | null) {
      if (!url || cancelled || handledUrl.current === url) return;

      const { path, queryParams } = Linking.parse(url);
      if (!path?.replace(/^\//, '').startsWith('reset-password')) return;
      handledUrl.current = url;

      const code       = queryParams?.code as string | undefined;
      const linkError  = (queryParams?.error_description ?? queryParams?.error) as string | undefined;

      // Enter recovery mode *before* anything else, so the SIGNED_IN event the
      // exchange fires can't send AuthGate into the tabs.
      startRecovery();
      router.replace('/reset-password');

      if (linkError) {
        resolveRecovery(String(linkError));
        return;
      }
      if (!code) {
        resolveRecovery('That link was missing its reset code.');
        return;
      }

      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (cancelled) return;
      if (error) {
        console.warn('[recovery] exchangeCodeForSession failed:', error.message);
        resolveRecovery('That link has expired or was already used. Reset links also only work on the device that requested them.');
        return;
      }
      resolveRecovery(null);
    }

    Linking.getInitialURL().then(handle).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => { handle(e.url); });
    return () => { cancelled = true; sub.remove(); };
  }, []);
}

// Watches auth state and redirects to login or app accordingly.
function AuthGate() {
  const {
    session, loading, needsOnboarding, clearNeedsOnboarding,
    recoveryMode, startRecovery, resolveRecovery,
  } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  usePasswordRecoveryLink(startRecovery, resolveRecovery);

  // Signed in at some point since launch: signing out goes to the login form,
  // not the "what is Listend" screen.
  const hadSession = useRef(false);

  useEffect(() => {
    if (loading) return;
    if (session) hadSession.current = true;

    // A recovery link mints a real session, so the rule below would bounce the
    // user into the app before they've set a new password. Reset screens own
    // their own navigation until endRecovery() is called.
    if (recoveryMode) return;

    const inAuthScreen =
      segments[0] === 'welcome' ||
      segments[0] === 'login' ||
      segments[0] === 'signup' ||
      segments[0] === 'forgot-password' ||
      segments[0] === 'reset-password';

    if (!session && !inAuthScreen) {
      router.replace(hadSession.current ? '/login' : '/welcome');
    } else if (session && inAuthScreen) {
      // Clear the auth stack first, or "back" from Home lands on welcome again.
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(tabs)');
    }
  }, [session, loading, segments, recoveryMode]);

  // Separate from the above: ensureProfile (AuthContext) resolves asynchronously
  // after SIGNED_IN, so needsOnboarding can flip true well after the effect above
  // has already navigated off the login/signup screen. Firing this independently
  // (not gated on segments) means it still reliably pushes the profile step on
  // top of wherever the user currently is. That step also asks Apple/Google
  // accounts for the username they were never asked for.
  const onboardingOpenedFor = useRef<string | null>(null);
  useEffect(() => {
    if (needsOnboarding && session && !recoveryMode) {
      onboardingOpenedFor.current = session.user.id;
      router.push('/edit-profile?onboarding=1');
      clearNeedsOnboarding();
    }
  }, [needsOnboarding, session, recoveryMode]);

  // Accounts that signed up before the username step existed are still sitting on
  // a placeholder. Force through only the ones whose profile is genuinely
  // unusable — no real display name either, so the placeholder is all anyone can
  // see. An account with a placeholder username but a real name looks fine today
  // and gets the dismissible card on its own profile instead; interrupting those
  // would be a lot of people for a problem they can't see.
  //
  // Accounts whose username is NULL don't need catching here: ensureProfile heals
  // those on open and raises needsOnboarding, which the effect above handles.
  const usernameCheckedFor = useRef<string | null>(null);
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || recoveryMode || needsOnboarding) return;
    if (usernameCheckedFor.current === uid) return;   // once per session, not per focus
    usernameCheckedFor.current = uid;

    supabase
      .from('profiles')
      .select('username, display_name')
      .eq('id', uid)
      .maybeSingle()
      .then(({ data, error }) => {
        // A failed read is "we couldn't tell", not "no username" — never trap
        // someone behind a mandatory screen because the network blipped.
        if (error || !data) return;
        if (onboardingOpenedFor.current === uid) return;   // already on that step
        if (!isAutoUsername(data.username, uid)) return;
        const name = (data.display_name ?? '').trim();
        if (name && name !== data.username) return;
        router.push('/edit-profile?onboarding=1');
      });
  }, [session?.user?.id, recoveryMode, needsOnboarding]);

  // Navigate to the right screen when user taps a push notification
  const handledResponseId = useRef<string | null>(null);

  useEffect(() => {
    function navigateForNotification(response: Notifications.NotificationResponse) {
      const id = response.notification.request.identifier;
      if (handledResponseId.current === id) return;
      handledResponseId.current = id;

      const data = response.notification.request.content.data as any;
      // "Come back" pushes (listend-server/reengagement.js) carry `reengage`
      // and deliberately no `type`: they mostly reach people who haven't
      // opened the app in weeks and so still run an older bundle, whose
      // handler returns on a missing type (app just opens) but sends any
      // unknown type to a profile with no user id.
      if (data?.reengage) {
        capture('reengage_opened', { kind: data.reengage });
        if (data.route === 'album' && data.albumId) {
          navigateToAlbum(router, {
            id: data.albumId, title: data.title ?? '', artist: data.artist ?? '',
            artworkUrl: data.artworkUrl ?? '', year: data.year ?? undefined,
          });
        } else if (data.reengage === 'first_log') {
          // "Log your first album": the tap-to-log grid. Matched on the kind,
          // since the server still sends route 'search' for older bundles.
          router.push('/first-albums?source=push' as any);
        } else if (data.route === 'recent-activity') {
          router.push('/recent-activity');
        } else if (data.route === 'search') {
          router.push('/(tabs)/search');
        } else if (data.route === 'flip') {
          router.push('/flip-a-record');
        } else if (data.route === 'new-releases') {
          // Release Friday (listend-server/releaseFriday.js)
          router.push('/discover-new-releases' as any);
        } else if (data.route === 'year-in-review') {
          // "Your year in music is ready" (listend-server/yearInReviewPush.js):
          // Home, with the banner back in view even if they'd closed it.
          restoreYearCard(Number(data.year) || new Date().getFullYear());
          router.navigate('/(tabs)' as any);
        }
        return;
      }
      if (!data?.type) return;
      if (data.type === 'flip_cooldown') {
        router.push('/flip-a-record');
      } else if (data.type === 'month_in_review') {
        router.push({
          pathname: '/month-in-review',
          // `at` is unique per tap, so an already-open Monthly Stats still
          // jumps to this month (see the params effect in month-in-review).
          params: { year: String(data.year), month: String(data.month), at: String(Date.now()) },
        } as any);
      } else if (data.type === 'message' || data.type === 'like_message') {
        router.push({ pathname: '/dm-conversation', params: { userId: data.actorId } });
      } else if (data.type === 'follow_request') {
        // Confirm/Delete live on the notifications screen.
        router.push('/notifications');
      } else if ((data.type === 'like_review' || data.type === 'like_comment' || data.type === 'like_reply' || data.type === 'comment' || data.type === 'comment_reply') && data.targetId) {
        navigateToReviewNotification(router, data.targetId, data.type !== 'like_review', data.commentId ?? undefined);
      } else if ((data.type === 'friend_activity' || data.type === 'mention') && data.targetId) {
        navigateToReviewNotification(router, data.targetId, false);
      } else if (data.type === 'like_playlist' && data.targetId) {
        if ((data.targetId as string).startsWith('featured:')) {
          router.push({ pathname: '/discover-featured-playlist', params: { id: (data.targetId as string).replace('featured:', '') } } as any);
        } else if ((data.targetId as string).startsWith('song:')) {
          router.push({ pathname: '/song-playlist-detail', params: { id: (data.targetId as string).replace('song:', '') } } as any);
        } else {
          router.push({ pathname: '/playlist-detail', params: { id: data.targetId } } as any);
        }
      } else {
        router.push({ pathname: '/user-profile', params: { userId: data.actorId } });
      }
    }

    // Catches taps that happen while the app is already running (foreground/background).
    const sub = Notifications.addNotificationResponseReceivedListener(navigateForNotification);

    // Catches the tap that cold-launched the app — addNotificationResponseReceivedListener
    // registers too late to see that one, since the OS delivered it before this
    // listener existed. Only check once auth/session has settled so this doesn't
    // race the login-redirect effect above.
    if (!loading && session) {
      Notifications.getLastNotificationResponseAsync().then(response => {
        if (response) navigateForNotification(response);
      });
    }

    return () => sub.remove();
  }, [loading, session]);

  return null;
}

// Ties PostHog events to the logged-in user; resets on logout.
function AnalyticsIdentity() {
  const { user } = useAuth();
  const prevId = useRef<string | null>(null);

  useEffect(() => {
    if (user?.id) {
      identifyUser(user.id, { email: user.email ?? undefined });
      prevId.current = user.id;
    } else if (prevId.current) {
      resetAnalytics();
      prevId.current = null;
    }
  }, [user?.id]);

  return null;
}

// PostHog screen views + our own capture() events. No-ops if no key set.
// Taps are NOT recorded: recording every tap took the project past the free
// 1M events/month (Nov 2026), and past the limit PostHog drops everything,
// including the events we actually use.
const AUTOCAPTURE = { captureTouches: false, captureScreens: true };
function AnalyticsProvider({ children }: { children: React.ReactNode }) {
  if (!posthog) return <>{children}</>;
  return <PostHogProvider client={posthog} autocapture={AUTOCAPTURE}>{children}</PostHogProvider>;
}

function RootLayoutNav() {
  return (
    <ThemeProvider>
      <ThemedApp />
    </ThemeProvider>
  );
}

function ThemedApp() {
  const colorScheme = useColorScheme();

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <AnalyticsProvider>
    <AuthProvider>
    <RevenueCatProvider>
    <ProProvider>
    <NotificationsProvider>
    <AlbumsProvider>
    <SongReviewsProvider>
    <SongPlaylistsProvider>
    <LikedArtistsProvider>
    <LikedFeaturedPlaylistsProvider>
    <FlipProvider>
      <NavThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AuthGate />
        <AnalyticsIdentity />
        <FavoritesSyncer />
        <MonthlyRecapScheduler />
        <OfflineBanner />
        <ProPaywallModal />
        <Stack
          screenOptions={({ navigation, route }) => ({
            headerBackTitle: '',
            headerBackButtonDisplayMode: 'minimal',
            headerTitleStyle: { fontSize: 18, fontWeight: '800' },
            headerShadowVisible: false,
            // iOS 26 native back button is dead on RNScreens 4.16 — see HeaderBackButton.
            ...(needsJsBackButton && !MODAL_ROUTES.has(route.name) && {
              headerLeft: ({ canGoBack, tintColor }: { canGoBack?: boolean; tintColor?: string }) =>
                canGoBack ? <HeaderBackButton onPress={() => navigation.goBack()} tintColor={tintColor} /> : null,
            }),
          })}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ headerShown: false }} />
          <Stack.Screen name="signup" options={{ headerShown: false }} />
          <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
          <Stack.Screen name="reset-password" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="log-album" options={{ presentation: 'modal', title: 'Log Album', headerStyle: { backgroundColor: colorScheme === 'dark' ? '#0F0A07' : '#F2EBE0' } }} />
          <Stack.Screen name="album-detail" options={{ presentation: 'modal', title: 'Album' }} />
          <Stack.Screen name="pick-item" options={{ presentation: 'modal', title: 'Search', headerStyle: { backgroundColor: colorScheme === 'dark' ? '#0F0A07' : '#F2EBE0' } }} />
          <Stack.Screen name="discover-results" options={{ headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-new-releases" options={{ title: 'New Releases', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-coming-soon" options={{ title: 'Coming Soon', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-top-rated" options={{ title: 'Highest Rated Albums', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-most-popular" options={{ title: 'Most Listend Albums', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-all-time-classics" options={{ title: 'All-Time Classics', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-recommended" options={{ title: 'Based on Your Taste', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-top-artists" options={{ title: 'Top Artists', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-top-songs" options={{ title: 'Songs', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-genres" options={{ title: 'Genres', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-decades" options={{ title: 'By Decade', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-decade-grid" options={{ headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-genre-grid" options={{ headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="my-listend" options={{ title: 'My Listend', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="my-playlists" options={{ title: 'My Playlists', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="playlist-detail" options={{ title: 'Playlist', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="playlist-add-albums" options={{ title: 'Add Albums', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="my-stats" options={{ title: 'My Stats', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="want-to-listen" options={{ title: 'Want to Listen', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="recent-listens" options={{ title: 'Recent Listens', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="my-reviews" options={{ title: 'My Reviews', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="my-songs" options={{ title: 'My Songs', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="song-detail" options={{ title: 'Song', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="song-playlist-detail" options={{ title: 'Playlist', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="song-playlist-add" options={{ title: 'Add Songs', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="profile" options={{ title: 'Profile', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="edit-profile" options={{ title: 'Edit Profile', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          {/* The nudge on an account that never picked a username. */}
          <Stack.Screen name="choose-username" options={{ headerShown: false, gestureEnabled: false }} />
          <Stack.Screen name="user-profile" options={{ title: 'Profile', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="followers-following" options={{ title: '', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="first-albums" options={{ title: 'Log Albums', gestureEnabled: false }} />
          <Stack.Screen name="find-people" options={{ title: 'Find People', gestureEnabled: false }} />
          <Stack.Screen name="share-profile" options={{ title: 'Share Profile', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="artist-detail" options={{ title: '', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="dms" options={{ title: 'Messages', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="dm-conversation" options={{ title: '', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="sessions" options={{ title: 'Sessions', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="recent-activity" options={{ title: 'Recent Activity', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="notifications" options={{ title: 'Notifications', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="popular-reviews" options={{ title: 'Popular Reviews This Week', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="liked-artists" options={{ title: 'Liked Artists', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="discover-featured-playlist" options={{ headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="liked-featured-playlists" options={{ title: 'Liked Playlists', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="privacy-settings" options={{ title: 'Privacy', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="notification-settings" options={{ title: 'Notifications', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="blocked-users" options={{ title: 'Blocked Users', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="pro-settings" options={{ title: 'Listend Pro', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="profile-theme" options={{ title: 'Profile Theme', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
          <Stack.Screen name="album-theme" options={{ title: 'Pick an Album', headerStyle: { backgroundColor: '#1c1410' }, headerTintColor: '#f5e6c8' }} />
        </Stack>
      </NavThemeProvider>
    </FlipProvider>
    </LikedFeaturedPlaylistsProvider>
    </LikedArtistsProvider>
    </SongPlaylistsProvider>
    </SongReviewsProvider>
    </AlbumsProvider>
    </NotificationsProvider>
    </ProProvider>
    </RevenueCatProvider>
    </AuthProvider>
    </AnalyticsProvider>
    </GestureHandlerRootView>
  );
}
