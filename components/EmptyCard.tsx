import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { accentHero, hex, mix, rgb } from '@/lib/coverColor';

// What a page shows before there's anything on it: a picture of what will be,
// drawn from flat shapes in the page's own colours, and the button that starts it.
// Searches and filters with no match use EmptyList instead.

export type EmptyArt =
  | 'flip' | 'album' | 'want' | 'review' | 'songReview' | 'likedReview' | 'song' | 'playlist' | 'likedPlaylist'
  | 'relisten' | 'artists' | 'activity' | 'people' | 'messages' | 'notifications' | 'stats';

type Icon = React.ComponentProps<typeof FontAwesome>['name'];
type CardColors = { tint: string; background: string; surface: string; text: string; subtext: string; hero?: string };
/** `block` is the accent and `on` what's readable on it; `soft` and `faint` sit back into the card. */
type Ink = { block: string; on: string; onFaint: string; ink: string; groove: string; soft: string; faint: string; card: string };

const Bar = ({ w, h = 9, c, style }: { w: number | `${number}%`; h?: number; c: string; style?: StyleProp<ViewStyle> }) => (
  <View style={[{ width: w, height: h, borderRadius: h / 2, backgroundColor: c }, style]} />
);

function Disc({ size, k, children, style }: { size: number; k: Ink; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[s.centre, { width: size, height: size, borderRadius: size / 2, backgroundColor: k.ink }, style]}>
      {[0.88, 0.76, 0.64].map(r => (
        <View key={r} style={{ position: 'absolute', width: size * r, height: size * r, borderRadius: size, borderWidth: 1, borderColor: k.groove }} />
      ))}
      {children}
    </View>
  );
}

function Sleeve({ k, children, style }: { k: Ink; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.sleeve, s.centre, { backgroundColor: k.block }, style]}>{children}</View>;
}

/** The volume staircase every rating is drawn with. */
const Volume = ({ c }: { c: string }) => (
  <View style={s.volume}>{[5, 7, 9, 11, 13, 15].map(h => <View key={h} style={{ width: 3, height: h, backgroundColor: c }} />)}</View>
);

function Review({ k, icon }: { k: Ink; icon: Icon }) {
  return (
    <View>
      <View style={[s.review, { backgroundColor: k.block }]}>
        <View style={s.line}>
          <View style={[s.centre, { width: 46, height: 46, borderRadius: 8, backgroundColor: k.on }]}>
            <FontAwesome name={icon} size={19} color={k.block} />
          </View>
          <View style={{ gap: 9 }}><Bar w={92} c={k.on} /><Volume c={k.on} /></View>
        </View>
        <Bar w="100%" c={k.onFaint} /><Bar w="88%" c={k.onFaint} /><Bar w="56%" c={k.onFaint} />
      </View>
    </View>
  );
}

function Rows({ k, round }: { k: Ink; round?: boolean }) {
  return (
    <View style={{ gap: 9 }}>
      {[84, 112, 66].map((w, i) => {
        const first = i === 0;
        return (
          <View key={w} style={[s.row, { backgroundColor: first ? k.block : k.soft }]}>
            <View style={{ width: 28, height: 28, borderRadius: round ? 14 : 6, backgroundColor: first ? k.on : k.faint }} />
            <Bar w={w} c={first ? k.on : k.faint} />
            {!round && <View style={{ marginLeft: 'auto' }}><Volume c={first ? k.on : k.faint} /></View>}
          </View>
        );
      })}
    </View>
  );
}

function Fan({ k, icon }: { k: Ink; icon: Icon }) {
  const cover = (style: ViewStyle, c: string, child?: ReactNode) => (
    <View style={[s.fan, s.centre, { backgroundColor: c, borderColor: k.card }, style]}>{child}</View>
  );
  return (
    <View style={{ width: 208, height: 136 }}>
      {cover({ left: 0, top: 20, transform: [{ rotate: '-12deg' }] }, k.soft)}
      {cover({ right: 0, top: 20, transform: [{ rotate: '12deg' }] }, k.faint)}
      {cover({ left: 46, top: 4 }, k.block, <FontAwesome name={icon} size={38} color={k.on} />)}
    </View>
  );
}

function Circles({ k, icon }: { k: Ink; icon: Icon }) {
  const side = (style: ViewStyle, c: string) => <View style={[s.circle, { width: 88, height: 88, top: 20, borderColor: k.card, backgroundColor: c }, style]} />;
  return (
    <View style={{ width: 220, height: 124 }}>
      {side({ left: 0 }, k.soft)}
      {side({ right: 0 }, k.faint)}
      <View style={[s.circle, s.centre, { width: 124, height: 124, left: 48, borderColor: k.card, backgroundColor: k.block }]}>
        <FontAwesome name={icon} size={44} color={k.on} />
      </View>
    </View>
  );
}

function Art({ kind, k }: { kind: EmptyArt; k: Ink }) {
  switch (kind) {
    case 'flip':
      return (
        <View style={{ width: 132, height: 178 }}>
          <Disc size={118} k={k} style={{ position: 'absolute', left: 7 }} />
          <Sleeve k={k} style={{ position: 'absolute', bottom: 0 }}>
            <Text allowFontScaling={false} style={[s.mark, { color: k.on }]}>?</Text>
          </Sleeve>
        </View>
      );
    case 'album':
      return (
        <View style={{ width: 188, height: 132 }}>
          <Disc size={118} k={k} style={{ position: 'absolute', right: 0, top: 7 }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: k.block }} />
          </Disc>
          <Sleeve k={k}><FontAwesome name="plus" size={50} color={k.on} /></Sleeve>
        </View>
      );
    case 'want':
      return (
        <View style={{ width: 164, height: 146 }}>
          <View style={[s.sleeve, { position: 'absolute', right: 0, top: 0, backgroundColor: k.faint }]} />
          <View style={[s.sleeve, { position: 'absolute', right: 16, top: 7, backgroundColor: k.soft, borderWidth: 3, borderColor: k.card }]} />
          <Sleeve k={k} style={{ position: 'absolute', left: 0, bottom: 0, borderWidth: 3, borderColor: k.card }}>
            <FontAwesome name="bookmark" size={58} color={k.on} />
          </Sleeve>
        </View>
      );
    case 'review':        return <Review k={k} icon="pencil" />;
    case 'songReview':    return <Review k={k} icon="music" />;
    case 'likedReview':   return <Review k={k} icon="heart" />;
    case 'song':          return <Rows k={k} />;
    case 'activity':      return <Rows k={k} round />;
    case 'playlist':      return <Fan k={k} icon="music" />;
    case 'likedPlaylist': return <Fan k={k} icon="heart" />;
    case 'artists':       return <Circles k={k} icon="heart" />;
    case 'people':        return <Circles k={k} icon="user-plus" />;
    case 'relisten':
      return (
        <Disc size={148} k={k}>
          <View style={[s.centre, { width: 68, height: 68, borderRadius: 34, backgroundColor: k.block }]}>
            <FontAwesome name="repeat" size={28} color={k.on} />
          </View>
        </Disc>
      );
    case 'messages':
      return (
        <View style={{ width: 220, gap: 10 }}>
          <View style={[s.bubble, { alignSelf: 'flex-start', borderBottomLeftRadius: 5, backgroundColor: k.soft }]}><Bar w={104} c={k.faint} /><Bar w={68} c={k.faint} /></View>
          <View style={[s.bubble, { alignSelf: 'flex-end', borderBottomRightRadius: 5, backgroundColor: k.block }]}><Bar w={118} c={k.on} /><Bar w={82} c={k.on} /></View>
        </View>
      );
    case 'notifications':
      return (
        <View style={{ width: 232, height: 112 }}>
          <View style={[s.note, { bottom: 0, left: 28, right: 28, backgroundColor: k.faint }]} />
          <View style={[s.note, { bottom: 15, left: 14, right: 14, backgroundColor: k.soft, borderWidth: 3, borderColor: k.card }]} />
          <View style={[s.note, s.line, { bottom: 32, left: 0, right: 0, paddingHorizontal: 16, backgroundColor: k.block }]}>
            <View style={[s.centre, { width: 46, height: 46, borderRadius: 23, backgroundColor: k.on }]}><FontAwesome name="bell" size={20} color={k.block} /></View>
            <View style={{ gap: 10 }}><Bar w={122} c={k.on} /><Bar w={78} c={k.onFaint} /></View>
          </View>
        </View>
      );
    case 'stats':
      return (
        <View style={[s.line, { height: 132, alignItems: 'flex-end', gap: 9 }]}>
          {[38, 62, 50, 92, 132].map((h, i) => (
            <View key={h} style={{ width: 34, height: h, borderRadius: 9, backgroundColor: i === 4 ? k.block : i % 2 ? k.faint : k.soft }} />
          ))}
        </View>
      );
  }
}

export function EmptyCard({ art, title, sub, action, onAction, colors, style }: {
  art: EmptyArt;
  title: string;
  sub?: string;
  action?: string;
  onAction?: () => void;
  colors: CardColors;
  /** For lists with their own side padding: `{ marginHorizontal: 0 }`. */
  style?: StyleProp<ViewStyle>;
}) {
  const hero = accentHero(colors);
  const blend = (a: string, b: string, amount: number) => hex(mix(rgb(a), rgb(b), amount));
  const k: Ink = {
    block: hero.bg, on: hero.text, onFaint: blend(hero.text, hero.bg, 0.55),
    ink: colors.text, groove: blend(colors.text, colors.surface, 0.22),
    soft: blend(colors.subtext, colors.surface, 0.86), faint: blend(colors.subtext, colors.surface, 0.72), card: colors.surface,
  };
  return (
    <View style={[s.card, { backgroundColor: colors.surface }, style]}>
      <View style={s.art} accessibilityElementsHidden importantForAccessibility="no-hide-descendants"><Art kind={art} k={k} /></View>
      <Text style={[s.title, { color: colors.text }]}>{title}</Text>
      {!!sub && <Text style={[s.sub, { color: colors.subtext }]}>{sub}</Text>}
      {!!action && (
        <Pressable onPress={onAction} accessibilityRole="button" style={({ pressed }) => [s.btn, { backgroundColor: hero.bg, opacity: pressed ? 0.85 : 1 }]}>
          <Text style={[s.btnText, { color: hero.text }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  centre:  { alignItems: 'center', justifyContent: 'center' },
  card:    { alignSelf: 'stretch', marginHorizontal: 16, marginTop: 18, borderRadius: 24, padding: 22, alignItems: 'center' },
  art:     { marginTop: 6, marginBottom: 22 },
  title:   { fontSize: 23, lineHeight: 28, fontWeight: '800', letterSpacing: -0.7, textAlign: 'center' },
  sub:     { fontSize: 15, lineHeight: 21, textAlign: 'center', marginTop: 5 },
  btn:     { alignSelf: 'stretch', borderRadius: 26, paddingVertical: 16, alignItems: 'center', marginTop: 18 },
  btnText: { fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  sleeve:  { width: 132, height: 132, borderRadius: 16 },
  mark:    { fontSize: 72, lineHeight: 84, fontWeight: '800', letterSpacing: -3 },
  line:    { flexDirection: 'row', alignItems: 'center', gap: 12 },
  volume:  { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  review:  { width: 224, borderRadius: 20, padding: 16, gap: 10 },
  row:     { width: 232, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 14, padding: 9, paddingRight: 13 },
  fan:     { position: 'absolute', width: 116, height: 116, borderRadius: 14, borderWidth: 3 },
  circle:  { position: 'absolute', borderRadius: 62, borderWidth: 4 },
  bubble:  { borderRadius: 20, paddingHorizontal: 16, paddingVertical: 15, gap: 9 },
  note:    { position: 'absolute', height: 80, borderRadius: 20 },
});
