import { View, Text, Pressable, StyleSheet } from 'react-native';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Image as ExpoImage } from 'expo-image';
import { useRouter } from 'expo-router';
import { usePro, type AppThemeChoice } from '@/context/ProContext';
import { useThemeAlbum } from '@/hooks/useAlbumThemePick';
import { useCoverCard } from '@/hooks/useCoverColors';
import { albumThemeKey, getAlbumTheme, parseAlbumTheme } from '@/lib/albumTheme';
import { textOn } from '@/lib/coverColor';
import { getProTheme, PRO_THEMES, type ProTheme, type ProThemeKey } from '@/lib/proThemes';

const FAMILIES: ProThemeKey[] = ['mono', 'ocean', 'rose', 'violet', 'forest', 'ember', 'midnight'];

/** One theme, painted in its own colours. The one in use gets a ring and a tick. */
function ThemeTile({ theme, active, locked, plain, onPress }: {
  theme: ProTheme;
  active: boolean;
  locked: boolean;
  /** Without the sun or moon. */
  plain?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`${theme.name}${locked ? ', Pro only' : ''}`}
      style={({ pressed }) => [s.tile, {
        backgroundColor: theme.surface,
        borderColor: active ? theme.accent : theme.surface,
        opacity: pressed ? 0.85 : 1,
      }]}>
      <View style={s.top}>
        <View style={[s.dot, { backgroundColor: theme.accent }]}>
          {active && <FontAwesome name="check" size={13} color={textOn(theme.accent)} />}
        </View>
        {locked && <FontAwesome name="lock" size={15} color={theme.subtext} />}
      </View>
      <View style={s.bottom}>
        <Text style={[s.name, { color: theme.text }]} numberOfLines={1}>{theme.name}</Text>
        {!plain && <Ionicons name={theme.isDark ? 'moon' : 'sunny'} size={13} color={theme.subtext} />}
      </View>
    </Pressable>
  );
}

/** The theme made from an album's cover, painted in that cover's colour. */
function AlbumThemeCard({ isDark, forApp }: { isDark: boolean; forApp?: boolean }) {
  const { isPro, proTheme, setProTheme, appTheme, setAppTheme, showPaywall } = usePro();
  const router = useRouter();
  const key = forApp ? appTheme : proTheme;
  const current = isPro ? parseAlbumTheme(key) : null;
  const album = useThemeAlbum(current?.albumId, key, forApp);
  const c = useCoverCard(album?.artworkUrl, isDark);

  const modes = current
    ? (['dark', 'light'] as const).map(mode => ({ mode, theme: getAlbumTheme(albumThemeKey(mode, current.color, current.albumId))! }))
    : [];

  return (
    <View style={{ gap: 10 }}>
      <Pressable
        onPress={() => { if (isPro) router.push(`/album-theme${forApp ? '?for=app' : ''}` as any); else showPaywall(forApp ? 'app_theme' : 'album_theme'); }}
        accessibilityRole="button"
        accessibilityState={{ selected: !!current }}
        style={({ pressed }) => [s.album, { backgroundColor: c.bg, opacity: pressed ? 0.85 : 1 }]}>
        {album
          ? <ExpoImage source={{ uri: album.artworkUrl }} style={s.albumArt} contentFit="cover" cachePolicy="disk" />
          : <View style={[s.albumArt, s.albumEmpty, { backgroundColor: c.chip }]}><FontAwesome name="music" size={24} color={c.text} /></View>}
        <View style={{ flex: 1 }}>
          <Text style={[s.albumTitle, { color: c.text }]}>Album theme</Text>
          <Text style={[s.albumSub, { color: c.subtext }]} numberOfLines={2}>
            {current
              ? (album ? `${album.title}\nTap to change album` : 'Tap to change album')
              : `Pick an album and ${forApp ? 'the app' : 'your profile'} takes its colours`}
          </Text>
        </View>
        <FontAwesome name={isPro ? 'chevron-right' : 'lock'} size={15} color={c.text} />
      </Pressable>
      {current && (
        <View style={s.pair}>
          {modes.map(({ mode, theme }) => (
            <ThemeTile
              key={mode}
              theme={{ ...theme, name: mode === 'dark' ? 'Dark' : 'Light', accent: theme.hero ?? theme.accent }}
              active={current.mode === mode}
              locked={false}
              onPress={() => (forApp ? setAppTheme : setProTheme)(theme.key)}
            />
          ))}
        </View>
      )}
    </View>
  );
}

// Free users see every theme, but only the default is theirs — the rest are
// locked and open the paywall. Each colour is a dark and light pair. The app has
// the same choices as the profile, plus wearing whatever the profile does.
export default function ProThemePicker({ isDark, forApp }: { isDark: boolean; forApp?: boolean }) {
  const { isPro, proTheme, setProTheme, appTheme, setAppTheme, showPaywall } = usePro();
  const fallback = PRO_THEMES[0];
  const current = (isPro && (forApp ? appTheme : proTheme)) || fallback.key;

  const tile = (theme: ProTheme, choice: AppThemeChoice = theme.key, name = theme.name) => {
    const locked = !isPro && choice !== fallback.key;
    return (
      <ThemeTile
        key={choice}
        theme={{ ...theme, name }}
        active={current === choice}
        locked={locked}
        // Listend's own colours go by light and dark mode, so they're neither.
        plain={theme.key === fallback.key}
        onPress={() => {
          if (locked) showPaywall(forApp ? 'app_theme' : 'theme_picker');
          else if (!isPro) return;
          else if (forApp) setAppTheme(choice);
          else if (choice !== 'profile') setProTheme(choice);
        }}
      />
    );
  };

  return (
    <View style={s.grid}>
      <AlbumThemeCard isDark={isDark} forApp={forApp} />
      <View style={s.pair}>
        {forApp && tile(isPro ? getProTheme(proTheme) : fallback, 'profile', 'Same as profile')}
        {tile(fallback)}
      </View>
      {FAMILIES.map(key => (
        <View key={key} style={s.pair}>
          {PRO_THEMES.filter(t => t.key === key || t.key === `${key}-light`).map(t => tile(t))}
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { gap: 10, paddingHorizontal: 16 },
  pair: { flexDirection: 'row', gap: 10 },
  album:      { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 18, padding: 14 },
  albumArt:   { width: 84, height: 84, borderRadius: 10 },
  albumEmpty: { alignItems: 'center', justifyContent: 'center' },
  albumTitle: { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  albumSub:   { fontSize: 14, lineHeight: 19, marginTop: 3, fontWeight: '500' },
  tile: { flex: 1, minHeight: 96, borderRadius: 18, borderWidth: 3, padding: 12, justifyContent: 'space-between', gap: 14 },
  top:    { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  bottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  dot:  { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '800', letterSpacing: -0.3, flexShrink: 1 },
});
