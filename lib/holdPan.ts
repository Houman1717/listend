import { Gesture } from 'react-native-gesture-handler';

/**
 * A drag that only starts by holding still. The minimum distance is out of
 * reach on purpose: without one, a quick flick on iOS starts the drag as well
 * and the page underneath can't be scrolled from there.
 */
export const holdPan = (ms: number) => Gesture.Pan().activateAfterLongPress(ms).minDistance(10000);
