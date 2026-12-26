import { View, Text, Pressable, StyleSheet } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { textOn } from '@/lib/coverColor';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useAppStyles } from '@/hooks/useAppColors';

// The pieces every list page behind the main tabs shares, so they match the
// front pages: solid chips, no hairlines, and charts led by their number one.

type Tint = { tint: string; surface: string; text: string };

/** Albums / Songs / Liked switch: solid pills, the open one in the accent. */
export function FilterTabs<K extends string>({ tabs, active, onChange, colors, children }: {
  tabs: { key: K; label: string }[];
  active: K;
  onChange: (key: K) => void;
  colors: Tint;
  /** Sits at the right-hand end, e.g. a search button. */
  children?: React.ReactNode;
}) {
  const s = useAppStyles(sBase);
  return (
    <View style={s.tabs}>
      {tabs.map(t => {
        const on = t.key === active;
        return (
          <Pressable
            key={t.key}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={({ pressed }) => [s.tab, { backgroundColor: on ? colors.tint : colors.surface, opacity: pressed ? 0.8 : 1 }]}>
            <Text style={[s.tabText, { color: on ? textOn(colors.tint) : colors.text }]}>{t.label}</Text>
          </Pressable>
        );
      })}
      <View style={s.right}>{children}</View>
    </View>
  );
}

/** Round search toggle that fills with the accent while search is open. */
export function SearchToggle({ active, onPress, colors }: { active: boolean; onPress: () => void; colors: Tint }) {
  const s = useAppStyles(sBase);
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Search"
      style={({ pressed }) => [s.search, { backgroundColor: active ? colors.tint : colors.surface, opacity: pressed ? 0.8 : 1 }]}>
      <FontAwesome name="search" size={14} color={active ? textOn(colors.tint) : colors.tint} />
    </Pressable>
  );
}

/** A page with nothing in it yet: what goes here, and the button that starts it. */
export function EmptyList({ icon, title, sub, action, onAction, colors }: {
  icon: React.ComponentProps<typeof FontAwesome>['name'];
  title: string;
  sub?: string;
  action?: string;
  onAction?: () => void;
  colors: Tint & { subtext: string };
}) {
  return (
    <View style={sBase.empty}>
      <View style={[sBase.emptyIcon, { backgroundColor: colors.surface }]}>
        <FontAwesome name={icon} size={28} color={colors.tint} />
      </View>
      <Text style={[sBase.emptyTitle, { color: colors.text }]}>{title}</Text>
      {!!sub && <Text style={[sBase.emptySub, { color: colors.subtext }]}>{sub}</Text>}
      {!!action && (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          style={({ pressed }) => [sBase.emptyBtn, { backgroundColor: colors.tint, opacity: pressed ? 0.85 : 1 }]}>
          <Text style={[sBase.emptyBtnText, { color: textOn(colors.tint) }]}>{action}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** Title row of a full-screen "See more" page, in line with the tab headers. */
export function SheetHeader({ title, onClose, colors }: { title: string; onClose: () => void; colors: Tint }) {
  const s = useAppStyles(sBase);
  return (
    <View style={s.header}>
      <Text style={[s.headerTitle, { color: colors.text }]}>{title}</Text>
      <Pressable
        onPress={onClose}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Close"
        style={({ pressed }) => [s.close, { backgroundColor: colors.surface, opacity: pressed ? 0.6 : 1 }]}>
        <FontAwesome name="times" size={16} color={colors.text} />
      </Pressable>
    </View>
  );
}

/** How much of a list you've heard: a line of text over a solid bar. */
export function ListendProgress({ done, total, text, subtext, fill, track }: {
  done: number; total: number; text: string; subtext: string; fill: string; track: string;
}) {
  const s = useAppStyles(sBase);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <View style={{ gap: 8 }}>
      <View style={s.progressRow}>
        <Text style={[s.progressText, { color: subtext }]}>
          <Text style={{ color: text, fontWeight: '800' }}>{done.toLocaleString()}</Text> of {total.toLocaleString()} {total === 1 ? 'album' : 'albums'} listend
        </Text>
        <Text style={[s.progressText, { color: text, fontWeight: '800' }]}>{pct}%</Text>
      </View>
      <View style={[s.progressTrack, { backgroundColor: track }]}>
        <View style={[s.progressFill, { backgroundColor: fill, width: `${done > 0 ? Math.max(pct, 2) : 0}%` }]} />
      </View>
    </View>
  );
}

/** Chart position, tucked into a cover's bottom-left corner. */
export function RankCorner({ rank, round }: { rank: number; /** On a circular photo: a free-standing dot. */ round?: boolean }) {
  const s = useAppStyles(sBase);
  return (
    <View style={[s.rank, round && s.rankRound]}>
      <Text style={s.rankText}>{rank}</Text>
    </View>
  );
}

/** A chart's number one: a wide card in the colour of its own cover. */
export function ChartHero({ title, subtitle, artworkUrl, circle, isDark, onPress }: {
  title: string;
  subtitle?: string | null;
  artworkUrl?: string | null;
  circle?: boolean;
  isDark: boolean;
  onPress: () => void;
}) {
  const s = useAppStyles(sBase);
  const c = useCoverCard(artworkUrl, isDark);
  const radius = circle ? 52 : 10;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.hero, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
      <View>
        {artworkUrl
          ? <ExpoImage source={{ uri: artworkUrl }} style={[s.heroArt, { borderRadius: radius }]} contentFit="cover" cachePolicy="disk" transition={200} />
          : <View style={[s.heroArt, { borderRadius: radius, backgroundColor: c.chip }]} />}
        <RankCorner rank={1} round={circle} />
      </View>
      <View style={s.heroInfo}>
        <Text style={[s.heroTitle, { color: c.text }]} numberOfLines={3}>{title}</Text>
        {!!subtitle && <Text style={[s.heroSub, { color: c.subtext }]} numberOfLines={1}>{subtitle}</Text>}
      </View>
    </Pressable>
  );
}

const sBase = StyleSheet.create({
  empty:        { alignItems: 'center', marginTop: 72, paddingHorizontal: 32 },
  emptyIcon:    { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle:   { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, textAlign: 'center' },
  emptySub:     { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  emptyBtn:     { height: 46, borderRadius: 23, paddingHorizontal: 26, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  emptyBtnText: { fontSize: 15, fontWeight: '700' },
  tabs:    { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10 },
  tab:     { height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center' },
  tabText: { fontSize: 14, fontWeight: '700' },
  right:   { flex: 1, flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10 },
  search:  { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },

  header:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8 },
  headerTitle: { flex: 1, fontSize: 22, lineHeight: 27, fontWeight: '800', letterSpacing: -0.6 },
  close:       { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },

  rank: {
    position: 'absolute', left: 0, bottom: 0,
    minWidth: 28, height: 28, paddingHorizontal: 6,
    borderBottomLeftRadius: 10, borderTopRightRadius: 10,
    backgroundColor: '#D4A017',
    alignItems: 'center', justifyContent: 'center',
  },
  rankRound: { borderRadius: 14 },
  rankText:  { color: '#1A0F0A', fontSize: 15, fontWeight: '800' },

  progressRow:   { flexDirection: 'row', justifyContent: 'space-between' },
  progressText:  { fontSize: 14 },
  progressTrack: { height: 8, borderRadius: 4, overflow: 'hidden' },
  progressFill:  { height: 8, borderRadius: 4 },

  hero:      { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18 },
  heroArt:   { width: 104, height: 104 },
  heroInfo:  { flex: 1, gap: 4 },
  heroTitle: { fontSize: 20, lineHeight: 25, fontWeight: '800', letterSpacing: -0.5 },
  heroSub:   { fontSize: 14, fontWeight: '500' },
});
