import AsyncStorage from '@react-native-async-storage/async-storage';

// How the app looked last time, read before anything is drawn. Without it the
// app opened in the phone's light or dark, or in a Pro colour that has since
// ended, and changed in front of you once the real answer came in.

export const THEME_PREFERENCE_KEY = '@listend_theme_preference';
const APP_THEME_KEY = '@listend_last_app_theme';

export type LaunchLook = {
  /** Light, dark or system, if they ever chose. */
  preference: string | null;
  /** The Pro colour the app was in: '' for Listend's own, null if never saved. */
  appTheme: string | null;
};

const nothing: LaunchLook = { preference: null, appTheme: null };
let look = nothing;

/** Never fails, and never holds the app up for long. */
export const launchLookRead: Promise<void> = Promise.race([
  AsyncStorage.multiGet([THEME_PREFERENCE_KEY, APP_THEME_KEY])
    .then(([[, preference], [, appTheme]]) => { look = { preference, appTheme }; })
    .catch(() => {}),
  new Promise<void>(done => setTimeout(done, 2000)),
]);

export const launchLook = () => look;

export function saveAppTheme(key: string | null) {
  AsyncStorage.setItem(APP_THEME_KEY, key ?? '').catch(() => {});
}
