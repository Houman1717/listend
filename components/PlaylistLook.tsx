import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ColorsShape } from '@/constants/Colors';
import { useCoverColors } from '@/hooks/useCoverColors';
import { useCoverPage } from '@/hooks/useCoverPage';
import { dangerOn } from '@/lib/coverColor';
import { CoverStatusBar } from '@/components/CoverStatusBar';

// How every playlist looks — album, song and featured: a hand of three covers on
// the first one's colour, as a card in a list and as the top of its own page.

type Icon = React.ComponentProps<typeof FontAwesome>['name'];

/** The first three different covers. */
export function handCovers(urls: (string | null | undefined)[]): string[] {
  return [...new Set(urls.filter((u): u is string => !!u))].slice(0, 3);
}

/** How wide a hand gets, tilted corners included. */
const HAND_RATIO = 1.88;
const TIGHT_HAND_RATIO = 1.58;

/** Three covers held like cards: the first upright in front, one tilted out either side. */
export function CoverHand({ urls, size, tight = false }: { urls: string[]; size: number; tight?: boolean }) {
  const side = Math.round(size * 0.845);
  const x = Math.round(size * (tight ? 0.3 : 0.45));
  const y = Math.round(size * 0.035);
  const cards = urls.length >= 3
    ? [{ i: 1, x: -x, y, r: -10, w: side }, { i: 2, x, y, r: 10, w: side }, { i: 0, x: 0, y: 0, r: 0, w: size }]
    : urls.length === 2
      ? [{ i: 1, x: x * 0.7, y, r: 10, w: side }, { i: 0, x: -x * 0.4, y: 0, r: 0, w: size }]
      : [{ i: 0, x: 0, y: 0, r: 0, w: size }];
  return (
    <View style={{ height: size, alignSelf: 'stretch' }} pointerEvents="none">
      {cards.map(c => urls[c.i] ? (
        // Drawn as one picture before it's turned, or iOS leaves the tilted edges jagged.
        <View key={c.i} shouldRasterizeIOS={c.r !== 0} style={[s.handCard, { transform: [{ translateX: c.x }, { translateY: c.y }, { rotate: `${c.r}deg` }] }]}>
          <ExpoImage
            source={{ uri: urls[c.i] }}
            style={{ width: c.w, height: c.w, borderRadius: Math.max(7, Math.round(size * 0.085)), backgroundColor: 'rgba(128,128,128,0.18)' }}
            contentFit="cover"
            cachePolicy="disk"
          />
        </View>
      ) : null)}
    </View>
  );
}

/** A playlist in a square slot, for lists where other rows show one picture. */
export function PlaylistThumb({ urls, size, icon = 'list', colors }: { urls: string[]; size: number; icon?: Icon; colors: { fill: string; ink: string } }) {
  const covers = handCovers(urls);
  if (covers.length < 2) {
    const box = { width: size, height: size, borderRadius: 10, flexShrink: 0, backgroundColor: colors.fill } as const;
    return covers[0]
      ? <ExpoImage source={{ uri: covers[0] }} style={box} contentFit="cover" cachePolicy="disk" />
      : <View style={[box, { alignItems: 'center', justifyContent: 'center' }]}><FontAwesome name={icon} size={Math.round(size * 0.3)} color={colors.ink} /></View>;
  }
  return (
    <View style={{ width: size, height: size, flexShrink: 0, justifyContent: 'center' }}>
      <CoverHand urls={covers} size={Math.floor(size / TIGHT_HAND_RATIO)} tight />
    </View>
  );
}

const ROW_HAND = 82;

/** A playlist in a list: its hand of covers, on the first one's colour. */
export function PlaylistRow({ name, covers, by, count, description, like, icon = 'list', colors, onPress, onHold, picked }: {
  name: string;
  covers: string[];
  by?: string | null;
  /** "18 albums" */
  count?: string;
  description?: string | null;
  like?: { liked: boolean; count?: number; onPress?: () => void };
  /** Shown where the covers go while there are none. */
  icon?: Icon;
  colors: ColorsShape;
  onPress: () => void;
  onHold?: () => void;
  /** Set while several are being picked: whether this one is. */
  picked?: boolean;
}) {
  const cover = useCoverColors(covers[0]);
  const c = cover ?? { bg: colors.surface, text: colors.text, subtext: colors.subtext, chip: colors.background };
  const heart = like && (
    <>
      <FontAwesome name={like.liked ? 'heart' : 'heart-o'} size={17} color={c.text} />
      {(like.count ?? 0) > 0 && <Text style={[s.rowLikes, { color: c.text }]}>{like.count}</Text>}
    </>
  );
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onHold}
      accessibilityRole="button"
      accessibilityState={picked === undefined ? undefined : { selected: picked }}
      style={({ pressed }) => [s.row, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <View style={s.rowHand}>
        {covers.length > 0
          ? <CoverHand urls={covers} size={ROW_HAND} />
          : <View style={[s.rowEmpty, { backgroundColor: c.chip }]}><FontAwesome name={icon} size={24} color={c.subtext} /></View>}
      </View>
      <View style={s.rowInfo}>
        <Text style={[s.rowName, { color: c.text }]} numberOfLines={2}>{name}</Text>
        {by ? <Text style={[s.rowBy, { color: c.text }]} numberOfLines={1}>by {by}</Text> : null}
        {count ? <Text style={[s.rowSub, { color: c.subtext }]} numberOfLines={1}>{count}</Text> : null}
        {description ? <Text style={[s.rowSub, { color: c.subtext }]} numberOfLines={by ? 1 : 2}>{description}</Text> : null}
      </View>
      {picked !== undefined ? (
        // Beside the covers, not on them: it got lost in the artwork.
        <View style={[s.rowPick, { borderColor: picked ? c.text : c.subtext, backgroundColor: picked ? c.text : 'transparent' }]}>
          {picked && <Ionicons name="checkmark-sharp" size={17} color={c.bg} />}
        </View>
      ) : like?.onPress ? (
        <Pressable
          onPress={like.onPress}
          hitSlop={14}
          accessibilityRole="button"
          accessibilityLabel={like.liked ? 'Unlike playlist' : 'Like playlist'}
          style={s.rowLike}>
          {heart}
        </Pressable>
      ) : heart ? <View style={s.rowLike}>{heart}</View> : null}
    </Pressable>
  );
}

/** "New playlist", with how much of the free plan is used underneath. */
export function NewPlaylistButton({ label, onPress, free, colors }: {
  label: string;
  onPress: () => void;
  /** Left out for Pro members. */
  free?: { used: number; limit: number; onUpgrade: () => void };
  colors: ColorsShape;
}) {
  return (
    <View style={s.newWrap}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed }) => [s.newBtn, { backgroundColor: colors.text, opacity: pressed ? 0.8 : 1 }]}>
        <FontAwesome name="plus" size={14} color={colors.background} />
        <Text style={[s.newText, { color: colors.background }]}>{label}</Text>
      </Pressable>
      {free && (
        <Pressable onPress={free.onUpgrade} hitSlop={8} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
          <Text style={[s.freeText, { color: colors.subtext }]}>
            {Math.min(free.used, free.limit)} of {free.limit} free playlists used.{' '}
            <Text style={{ fontWeight: '800', color: colors.text }}>Go unlimited</Text>
          </Text>
        </Pressable>
      )}
    </View>
  );
}

type TopColors = { bg: string; text: string; subtext: string; chip: string };

/** The colour a playlist's page starts with, or the plain theme until it has a cover. */
export function usePlaylistTop(cover: string | undefined, colors: ColorsShape) {
  const { page } = useCoverPage(cover);
  const top: TopColors = page
    ? { bg: page.bg, text: page.text, subtext: page.subtext, chip: page.card }
    : { bg: colors.surface, text: colors.text, subtext: colors.subtext, chip: colors.background };
  return { page, top };
}

/** Under the status bar. */
export const PLAYLIST_BAR_H = 56;

/** Back button and actions, staying put while the page scrolls under them. */
export function PlaylistBar({ page, top, children }: {
  page: { isDark: boolean } | null;
  top: TopColors;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <>
      <CoverStatusBar cover={page} />
      <View style={[s.bar, { height: insets.top + PLAYLIST_BAR_H, paddingTop: insets.top + 4, backgroundColor: top.bg }]}>
        <BarButton icon="back" label="Back" top={top} onPress={() => router.back()} />
        <View style={s.barRight}>{children}</View>
      </View>
    </>
  );
}

export function BarButton({ icon, label, top, onPress }: {
  icon: 'back' | 'plus' | 'pencil';
  label: string;
  top: TopColors;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [s.barBtn, { backgroundColor: top.chip, opacity: pressed ? 0.7 : 1 }]}>
      {icon === 'back'
        ? <Ionicons name="chevron-back" size={24} color={top.text} style={{ marginLeft: -2 }} />
        : <FontAwesome name={icon} size={18} color={top.text} />}
    </Pressable>
  );
}

/** Takes the place of the bar's buttons while the order is being changed. */
export function BarDone({ top, onPress }: { top: TopColors; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      style={({ pressed }) => [s.barDone, { backgroundColor: top.text, opacity: pressed ? 0.8 : 1 }]}>
      <Text style={[s.barDoneText, { color: top.bg }]}>Done</Text>
    </Pressable>
  );
}

/** The coloured top of a playlist's page. The panel under it overlaps its last 28pt. */
export function PlaylistHero({ name, covers, by, onByPress, description, like, icon = 'list', top }: {
  name: string;
  covers: string[];
  by?: string | null;
  onByPress?: () => void;
  description?: string | null;
  /** No `onPress` on your own playlist: it only shows how many people like it. */
  like?: { liked: boolean; count: number | null; onPress?: () => void };
  icon?: Icon;
  top: TopColors;
}) {
  return (
    <View style={[s.hero, { backgroundColor: top.bg }]}>
      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[s.heroOverscroll, { backgroundColor: top.bg }]} />
      {covers.length > 0
        ? <CoverHand urls={covers} size={HERO_HAND} />
        : <View style={[s.heroEmpty, { backgroundColor: top.chip }]}><FontAwesome name={icon} size={42} color={top.subtext} /></View>}
      <View style={s.heroRow}>
        <Text style={[s.heroName, { color: top.text }]} numberOfLines={3}>{name}</Text>
        {like && (
          <Pressable
            onPress={like.onPress}
            disabled={!like.onPress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={!like.onPress ? `${like.count} likes` : like.liked ? 'Unlike playlist' : 'Like playlist'}
            style={({ pressed }) => [s.heroLike, { backgroundColor: top.chip, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name={like.liked ? 'heart' : 'heart-o'} size={16} color={top.text} />
            {(like.count ?? 0) > 0 && <Text style={[s.heroLikes, { color: top.text }]}>{like.count}</Text>}
          </Pressable>
        )}
      </View>
      {by ? (
        <Pressable onPress={onByPress} disabled={!onByPress} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
          <Text style={[s.heroBy, { color: top.subtext }]}>by <Text style={{ color: top.text, fontWeight: '700' }}>{by}</Text></Text>
        </Pressable>
      ) : null}
      {description ? <Text style={[s.heroDesc, { color: top.subtext }]}>{description}</Text> : null}
    </View>
  );
}

const HERO_HAND = 176;

/** What the pencil opens on your own playlist. */
export function PlaylistEditMenu({ visible, onClose, onDetails, onReorder, noun, onDelete, colors }: {
  visible: boolean;
  onClose: () => void;
  onDetails: () => void;
  /** Left out while the playlist is empty. */
  onReorder?: () => void;
  noun: 'albums' | 'songs';
  onDelete: () => void;
  colors: ColorsShape;
}) {
  // Read out here: a Modal is its own tree, with no safe area of its own.
  const insets = useSafeAreaInsets();
  const [chosen, setChosen] = useState(false);
  // iOS won't open one sheet or alert while another is still closing.
  const pick = (action: () => void) => {
    if (chosen) return;
    setChosen(true);
    onClose();
    setTimeout(() => { setChosen(false); action(); }, 350);
  };
  const danger = dangerOn(colors.surface, colors.isDark, colors.text);
  const rows: { icon: Icon; label: string; color: string; action: () => void }[] = [
    { icon: 'pencil', label: 'Edit name and description', color: colors.text, action: onDetails },
    ...(onReorder ? [{ icon: 'sort' as Icon, label: `Reorder or remove ${noun}`, color: colors.text, action: onReorder }] : []),
    { icon: 'trash-o', label: 'Delete playlist', color: danger, action: onDelete },
  ];
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.menu, { backgroundColor: colors.background, paddingBottom: insets.bottom + 16 }]}>
        {rows.map(r => (
          <Pressable
            key={r.label}
            onPress={() => pick(r.action)}
            accessibilityRole="button"
            style={({ pressed }) => [s.menuRow, { backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
            <FontAwesome name={r.icon} size={18} color={r.color} style={s.menuIcon} />
            <Text style={[s.menuText, { color: r.color }]}>{r.label}</Text>
          </Pressable>
        ))}
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  handCard: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },

  row:      { flexDirection: 'row', alignItems: 'center', minHeight: 122, paddingVertical: 14, paddingLeft: 10, paddingRight: 16, borderRadius: 20 },
  rowHand:  { width: Math.round(ROW_HAND * HAND_RATIO), alignItems: 'center' },
  rowEmpty: { width: ROW_HAND, height: ROW_HAND, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rowInfo:  { flex: 1, marginLeft: 14, gap: 2 },
  rowName:  { fontSize: 18, lineHeight: 22, fontWeight: '800', letterSpacing: -0.4 },
  rowBy:    { fontSize: 13, fontWeight: '700' },
  rowSub:   { fontSize: 13, lineHeight: 17 },
  rowPick:   { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center', marginRight: 4 },
  rowLike:  { flexDirection: 'row', alignItems: 'center', gap: 5, marginLeft: 10 },
  rowLikes: { fontSize: 13, fontWeight: '700' },

  newWrap:  { marginHorizontal: 16, marginTop: 14, gap: 11 },
  newBtn:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, height: 50, borderRadius: 25 },
  newText:  { fontSize: 16, fontWeight: '700' },
  freeText: { fontSize: 14, textAlign: 'center' },

  bar:         { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  barRight:    { flexDirection: 'row', gap: 10 },
  barBtn:      { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  barDone:     { height: 44, borderRadius: 22, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  barDoneText: { fontSize: 15, fontWeight: '700' },

  hero:           { paddingHorizontal: 16, paddingTop: 6, paddingBottom: 52 },
  heroOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },
  heroEmpty:      { width: HERO_HAND, height: HERO_HAND, borderRadius: 18, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  heroRow:        { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 22 },
  heroName:       { flex: 1, fontSize: 28, lineHeight: 33, fontWeight: '900', letterSpacing: -0.9 },
  heroLike:       { flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingHorizontal: 14, borderRadius: 18 },
  heroLikes:      { fontSize: 14, fontWeight: '700' },
  heroBy:         { fontSize: 15, marginTop: 4 },
  heroDesc:       { fontSize: 15, lineHeight: 21, marginTop: 6 },

  menu:     { borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16, gap: 10, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 24, shadowOffset: { width: 0, height: -4 }, elevation: 20 },
  menuRow:  { flexDirection: 'row', alignItems: 'center', gap: 14, height: 56, paddingHorizontal: 18, borderRadius: 18 },
  menuIcon: { width: 20, textAlign: 'center' },
  menuText: { fontSize: 16, fontWeight: '700' },
});

/** The plain panel the albums or songs sit on, over the end of the coloured top. */
export const playlistPanel = { borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -28, paddingTop: 22 } as const;
