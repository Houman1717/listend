import { Keyboard } from 'react-native';

// How the keyboard goes away on every page with a search bar.

/** Spread on the page's outer view: a tap nothing else wants closes the keyboard. */
export const closeKeyboardOnTap = {
  onStartShouldSetResponder: () => Keyboard.isVisible(),
  onResponderRelease: () => Keyboard.dismiss(),
};

/**
 * `keyboardShouldPersistTaps` for the list under a search bar. Before anything is typed a
 * tap on the list only closes the keyboard; once they've searched, a result opens in one tap.
 */
export const listTaps = (query: string): 'handled' | 'never' => (query.trim() ? 'handled' : 'never');
