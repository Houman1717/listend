import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import createIconSet from '@expo/vector-icons/createIconSet';

// The speaker next to every Volume rating. Drawn for Listend and shipped as a
// small icon font: the app has no SVG library, and adding one would need a new
// store build.
const Glyph = createIconSet({ full: 0xe001, low: 0xe002, outer: 0xe003 }, 'ListendIcons', require('../assets/fonts/ListendIcons.ttf'));

/** For useFonts, so the icon is there on the first frame. */
export const speakerFont = Glyph.font;

/**
 * One wave is lit below 6 and both from 6 up. Leave `rating` out for a plain
 * speaker, or when nothing is rated yet (0).
 */
export function SpeakerIcon({ size, color, rating = 0, offColor, style }: {
  size: number;
  color: string;
  rating?: number;
  /** The unlit wave, as the unlit bars. Otherwise a faded `color`. */
  offColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  if (!(rating > 0 && rating < 6)) return <Glyph name="full" size={size} color={color} style={style as StyleProp<TextStyle>} />;
  return (
    <View style={style}>
      <Glyph name="low" size={size} color={color} />
      <Glyph name="outer" size={size} color={offColor ?? color} style={[StyleSheet.absoluteFill, !offColor && { opacity: 0.35 }]} />
    </View>
  );
}
