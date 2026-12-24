import { View, Text, Pressable } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { usePro } from '@/context/ProContext';
import type { LoggedAlbum } from '@/context/AlbumsContext';
import { CoverFan, fanCovers } from '@/components/CoverFan';

const ACCENT = '#D4A017';
const CARD   = '#241811';

/**
 * Wraps the part of a recap that only Pro users get. Free users see the real
 * content, clamped and faded behind a scrim, with an unlock CTA underneath —
 * a tease rather than a wall, so a push notification that opens the screen
 * still delivers something.
 *
 * Renders children untouched when `locked` is false, so Pro users pay nothing
 * for this being in the tree.
 */
export function ProLockedSection({
  locked,
  colors,
  title,
  sub,
  albums,
  source,
  children,
}: {
  locked: boolean;
  /** Analytics name for the screen this sits on, e.g. 'year_in_review'. */
  source: string;
  colors: { background: string; text: string; subtext: string };
  title: string;
  sub: string;
  /** The listener's albums: the unlock block shows their covers. */
  albums?: LoggedAlbum[];
  children: React.ReactNode;
}) {
  if (!locked) return <>{children}</>;

  return (
    <View style={{ gap: 16 }}>
      {/* Clamped so the locked run doesn't become a mile of faded scroll */}
      <View style={{ maxHeight: 300, overflow: 'hidden' }}>
        {/* gap mirrors the parent ScrollView's, which children lose in here */}
        <View style={{ opacity: 0.26, gap: 16 }} pointerEvents="none">
          {children}
        </View>
        <LinearGradient
          // Not 'transparent': that's clear black, which goes grey over light themes
          colors={[`${colors.background}00`, colors.background]}
          style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 190 }}
          pointerEvents="none"
        />
      </View>

      <UnlockCard title={title} sub={sub} albums={albums} source={source} />
    </View>
  );
}

/**
 * The pitch under a locked preview: title, line, and "Unlock with Pro", with
 * the listener's own covers when they have enough. Shared by the recaps and the My Stats free view.
 */
export function UnlockCard({
  title,
  sub,
  albums,
  source,
}: {
  title: string;
  sub: string;
  albums?: LoggedAlbum[];
  /** Analytics name for where this card is, e.g. 'my_stats'. */
  source: string;
}) {
  const { showPaywall } = usePro();
  const covers = albums ? fanCovers(albums) : [];

  return (
    <View style={{ alignItems: 'center', gap: 6, borderRadius: 20, padding: 18, paddingTop: 22, backgroundColor: CARD }}>
      {covers.length === 3 && <CoverFan covers={covers} size={74} ring={CARD} style={{ marginBottom: 6 }} />}
      <Text style={{ color: '#F5ECD8', fontSize: 20, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 }}>
        {title}
      </Text>
      <Text style={{ color: '#C0A080', fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 8 }}>
        {sub}
      </Text>
      <Pressable
        onPress={() => showPaywall(source)}
        accessibilityRole="button"
        style={({ pressed }) => ({ alignSelf: 'stretch', marginTop: 10, opacity: pressed ? 0.85 : 1 })}>
        <View style={{ backgroundColor: ACCENT, borderRadius: 25, height: 50, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#1A0F0A', fontSize: 16, fontWeight: '800', letterSpacing: -0.2 }}>
            Unlock with Pro
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
