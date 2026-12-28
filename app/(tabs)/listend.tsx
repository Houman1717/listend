import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Alert,
  Dimensions,
  Modal,
  SafeAreaView,
  Linking,
  Platform,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, SharedValue } from 'react-native-reanimated';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter, useNavigation, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { holdPan } from '@/lib/holdPan';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { ColorsShape } from '@/constants/Colors';
import { useFlip } from '@/context/FlipContext';
import { ProfileStreakCoin } from '@/components/ProfileStreakCoin';
import { useAlbums, TopAlbum, TopSong, TopArtist } from '@/context/AlbumsContext';
import TopSongsCredits from '@/components/TopSongsCredits';
import Top5AlbumBlock from '@/components/Top5AlbumBlock';
import Top5EmptySlot from '@/components/Top5EmptySlot';
import TopSongsEditor from '@/components/TopSongsEditor';
import { useAuth } from '@/context/AuthContext';
import { useTheme, ThemePreference } from '@/context/ThemeContext';
import { useNotifications } from '@/context/NotificationsContext';
import { useLikedArtists } from '@/context/LikedArtistsContext';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useSongReviews } from '@/context/SongReviewsContext';
import { SongReviewCard } from '@/components/SongReviewCard';
import type { SongReview } from '@/lib/songReviews';
import { openSongPage } from '@/lib/openSong';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { SettingsIcon } from '@/components/SettingsLook';
import { RatingBreakdownSheet } from '@/components/RatingBreakdownSheet';
import { LoggedAlbum } from '@/context/AlbumsContext';

// Cached copy of the user's own profile row, so an outage shows their real name
// and avatar instead of a blank "?" placeholder.
const profileCacheKey = (uid: string) => `listend:profile:${uid}`;
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { usePro } from '@/context/ProContext';
import { ProBadge } from '@/components/ProBadge';
import { ProfilePhoto } from '@/components/ProfilePhoto';
import { ProRing } from '@/components/ProRing';
import { ProfileNavButton, ProfileNavGrid } from '@/components/ProfileNavGrid';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { accentHero, textOn } from '@/lib/coverColor';
import { SheetHeader } from '@/components/ListChrome';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { effectiveRating } from '@/lib/effectiveRating';
import { handleText, isAutoUsername, nameOrHandle } from '@/lib/userHandle';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { Top5Card, top5CardImages, top5ModesFor, TOP5_MODES, useOwnCardColors, type Top5Mode } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';
import { useProfileColors } from '@/hooks/useAppColors';

const DARK_BG   = '#0F0A07';
const CARD_BG   = '#2E2018';
const BORDER    = '#2a1e14';
const TEXT      = '#f5e6c8';
const SUBTEXT   = '#A08060';
const ACCENT    = '#D4A017';

// COVER_H removed — cover now uses aspectRatio: 16/9
const AVATAR_SIZE = 92;

// ─── Profile header ───────────────────────────────────────────────────────────

function ProfileHeader({
  displayName,
  username,
  avatarUrl,
  bio,
  isOwnProfile,
  currentUserId,
  profileUserId,
  albumCount,
  thisYearCount,
  avgRating,
  onPressAlbums,
  onPressThisYear,
  onPressAvgRating,
  colors,
  isPro,
  refreshKey,
}: {
  displayName: string;
  username: string;
  avatarUrl: string | null;
  bio: string;
  isOwnProfile: boolean;
  currentUserId: string;
  profileUserId: string;
  // null = not known yet (never loaded / load failed) → rendered as "—"
  albumCount: number | null;
  thisYearCount: number | null;
  avgRating: string;
  onPressAlbums: () => void;
  onPressThisYear: () => void;
  onPressAvgRating: () => void;
  colors: ColorsShape;
  isPro?: boolean;
  refreshKey?: number;
}) {
  const router  = useRouter();
  const { history: flipHistory } = useFlip();
  const shownName = nameOrHandle(displayName, username, profileUserId, 'Listend user');
  const ownHandle = handleText(username, profileUserId);
  // Accounts created through Apple/Google before the mandatory username step
  // existed still carry an auto-generated placeholder. Their handle is hidden
  // everywhere, so the only way they'd know is if we ask.
  const needsUsername = isOwnProfile && !!username && isAutoUsername(username, profileUserId);
  const initial   = (shownName || '?').charAt(0).toUpperCase();
  const [isFollowing,    setIsFollowing]    = useState(false);
  const [followLoading,  setFollowLoading]  = useState(false);
  // null = "not loaded yet / failed to load", rendered as "—".
  // Never show 0 for a count we couldn't actually fetch: during the 2026-08-28
  // Supabase outage this rendered "0 Following · 0 Followers" on a full account.
  const [followersCount, setFollowersCount] = useState<number | null>(null);
  const [followingCount, setFollowingCount] = useState<number | null>(null);

  // Fetch follow counts + current follow state on mount / profile change
  useEffect(() => {
    if (!profileUserId) return;

    // Followers: rows where following_id = this profile
    supabase
      .from('follows')
      .select('*', { count: 'exact', head: true })
      .eq('following_id', profileUserId)
      .then(({ count, error }) => {
        if (!error && count != null) setFollowersCount(count);
      });

    // Following: rows where follower_id = this profile
    supabase
      .from('follows')
      .select('*', { count: 'exact', head: true })
      .eq('follower_id', profileUserId)
      .then(({ count, error }) => {
        if (!error && count != null) setFollowingCount(count);
      });

    // Current user's follow state (only relevant on other profiles)
    if (!isOwnProfile && currentUserId) {
      supabase
        .from('follows')
        .select('follower_id')
        .eq('follower_id', currentUserId)
        .eq('following_id', profileUserId)
        .maybeSingle()
        .then(({ data }) => setIsFollowing(!!data));
    }
  }, [isOwnProfile, currentUserId, profileUserId, refreshKey]);

  async function handleFollow() {
    if (!currentUserId || !profileUserId || followLoading) return;
    if (currentUserId === profileUserId) return;   // can't follow yourself
    setFollowLoading(true);
    if (isFollowing) {
      await supabase
        .from('follows')
        .delete()
        .eq('follower_id', currentUserId)
        .eq('following_id', profileUserId);
      setIsFollowing(false);
      // n === null means the count never loaded — leave it unknown rather than
      // inventing a number from a follow action.
      setFollowersCount((n) => (n == null ? null : Math.max(0, n - 1)));
    } else {
      await supabase
        .from('follows')
        .insert({ follower_id: currentUserId, following_id: profileUserId });
      setIsFollowing(true);
      setFollowersCount((n) => (n == null ? null : n + 1));
    }
    setFollowLoading(false);
  }

  const hero = accentHero(colors);
  const { proTheme } = usePro();

  return (
    <View style={[ph.outer, { backgroundColor: hero.bg }]}>

      {/* ── Body (avatar + text + buttons) ───────────────────────────────── */}
      <View style={[ph.body, ph.bodyNoCover]}>

        <ProRing theme={isPro ? proTheme : null} size={AVATAR_SIZE} on={hero.bg} gap={0} style={{ marginBottom: 12 }}>
          <ProfilePhoto uri={avatarUrl} name={shownName}>
            <View style={[ph.avatarWrap, ph.avatarWrapNoCover, { borderColor: isPro ? hero.bg : hero.text }]}>
              {avatarUrl
                ? <ExpoImage source={{ uri: avatarUrl }} style={ph.avatarImg} contentFit="cover" cachePolicy="disk" />
                : <View style={ph.avatarFallback}>
                    <Text style={ph.avatarInitial}>{initial}</Text>
                  </View>
              }
            </View>
          </ProfilePhoto>
        </ProRing>

        {/* Name + Pro badge */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[ph.name, { color: hero.text }]}>{shownName}</Text>
          {isPro && <ProBadge color={hero.text} />}
        </View>

        {/* Username */}
        {/* Username, with the Flip a Record streak coin while one is going */}
        <View style={ph.handleRow}>
          {ownHandle ? <Text style={[ph.username, { color: hero.subtext, marginTop: 0, marginBottom: 0 }]}>{ownHandle}</Text> : null}
          <ProfileStreakCoin history={flipHistory} onOpenFlip={() => router.push('/flip-a-record' as any)} onSeeFlips={() => router.push('/my-flips' as any)} name={shownName} isOwn colors={colors} />
        </View>

        {/* Bio */}
        {bio ? <Text style={[ph.bio, { color: hero.subtext }]}>{bio}</Text> : null}

        {/* Username prompt — only while they're still on a placeholder */}
        {needsUsername && (
          <Pressable
            onPress={() => router.push('/choose-username?mode=settings')}
            style={({ pressed }) => [
              ph.usernamePrompt,
              { backgroundColor: colors.surface, borderColor: colors.tint, opacity: pressed ? 0.8 : 1 },
            ]}>
            <FontAwesome name="at" size={14} color={colors.tint} />
            <View style={{ flex: 1 }}>
              <Text style={[ph.usernamePromptTitle, { color: colors.text }]}>Pick a username</Text>
              <Text style={[ph.usernamePromptSub, { color: colors.subtext }]}>
                So people can find you in search.
              </Text>
            </View>
            <FontAwesome name="chevron-right" size={12} color={colors.subtext} />
          </Pressable>
        )}

        {/* Following / Followers */}
        <View style={ph.socialRow}>
          <Pressable
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, flexDirection: 'row', alignItems: 'center' })}
            onPress={() => router.push({ pathname: '/followers-following', params: { userId: profileUserId, type: 'following' } })}>
            <Text style={[ph.socialCount, { color: hero.text }]}>{followingCount ?? '—'}</Text>
            <Text style={[ph.socialLabel, { color: hero.subtext }]}> Following</Text>
          </Pressable>
          <Text style={[ph.socialDot, { color: hero.subtext }]}> · </Text>
          <Pressable
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, flexDirection: 'row', alignItems: 'center' })}
            onPress={() => router.push({ pathname: '/followers-following', params: { userId: profileUserId, type: 'followers' } })}>
            <Text style={[ph.socialCount, { color: hero.text }]}>{followersCount ?? '—'}</Text>
            <Text style={[ph.socialLabel, { color: hero.subtext }]}> Followers</Text>
          </Pressable>
        </View>

        {/* Follow button — only shown when viewing another user's profile */}
        {!isOwnProfile && (
          <Pressable
            style={({ pressed }) => [
              ph.followBtn,
              { backgroundColor: hero.text },
              isFollowing && [ph.followBtnActive, { borderColor: hero.text }],
              { opacity: pressed || followLoading ? 0.7 : 1 },
            ]}
            onPress={handleFollow}
            disabled={followLoading}>
            <Text style={[ph.followBtnText, { color: isFollowing ? hero.text : hero.bg }]}>
              {isFollowing ? 'Following' : 'Follow'}
            </Text>
          </Pressable>
        )}

        {/* Stats row */}
        <View style={ph.statsRow}>
          <Pressable
            style={({ pressed }) => [ph.statBox, { opacity: pressed ? 0.7 : 1 }]}
            onPress={onPressAlbums}>
            <Text style={[ph.statValue, { color: hero.text }]}>{albumCount ?? '—'}</Text>
            <Text style={[ph.statLabel, { color: hero.subtext }]}>Albums</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [ph.statBox, { opacity: pressed ? 0.7 : 1 }]}
            onPress={onPressThisYear}>
            <Text style={[ph.statValue, { color: hero.text }]}>{thisYearCount ?? '—'}</Text>
            <Text style={[ph.statLabel, { color: hero.subtext }]}>This year</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [ph.statBox, { opacity: pressed ? 0.7 : 1 }]}
            onPress={onPressAvgRating}>
            <Text style={[ph.statValue, { color: hero.text }]}>{avgRating}</Text>
            <Text style={[ph.statLabel, { color: hero.subtext }]}>Avg rating</Text>
          </Pressable>
        </View>

      </View>
    </View>
  );
}

const ph = StyleSheet.create({
  outer: { borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },

  // ── Body ────────────────────────────────────────────────────────────────────
  body: { alignItems: 'center', paddingHorizontal: 20, paddingBottom: 22 },
  bodyNoCover: { paddingTop: 12 },

  // ── Avatar ──────────────────────────────────────────────────────────────────
  avatarWrap: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    overflow: 'hidden',
    marginTop: -(AVATAR_SIZE / 2),  // pulls avatar up so it straddles the cover edge
    marginBottom: 12,
    borderWidth: 4,
    backgroundColor: '#2a1e14',
  },
  avatarWrapNoCover: {
    marginTop: 0,  // no cover to straddle — sit flush at the top of body
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarFallback: {
    flex: 1,
    backgroundColor: '#2a1e14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: { color: ACCENT, fontSize: 36, fontWeight: '700' },

  // ── Text ────────────────────────────────────────────────────────────────────
  name: { fontSize: 30, fontWeight: '800', letterSpacing: -1, textAlign: 'center', flexShrink: 1 },
  usernamePrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    alignSelf: 'stretch',
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  usernamePromptTitle: { fontSize: 14, fontWeight: '700' },
  usernamePromptSub:   { fontSize: 12, marginTop: 1 },
  username: { fontSize: 14, fontWeight: '700' },
  handleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3, marginBottom: 6 },
  bio: {
    color: SUBTEXT,
    fontSize: 14,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 10,
    paddingHorizontal: 12,
  },

  // ── Social row ───────────────────────────────────────────────────────────────
  socialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  socialCount: { fontSize: 14, fontWeight: '800' },
  socialLabel: { fontSize: 14, fontWeight: '600' },
  socialDot: { fontSize: 14 },

  // ── Follow button ────────────────────────────────────────────────────────────
  followBtn: {
    backgroundColor: ACCENT,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 32,
    marginBottom: 16,
  },
  followBtnActive: {
    backgroundColor: 'transparent',
    borderWidth: 1.5,
    borderColor: ACCENT,
  },
  followBtnText:       { color: '#fff',  fontSize: 14, fontWeight: '700' },
  followBtnTextActive: { color: ACCENT },

  // ── Stats ────────────────────────────────────────────────────────────────────
  statsRow: { flexDirection: 'row', alignItems: 'center', width: '100%', marginTop: 4 },
  statBox: { flex: 1, alignItems: 'center', gap: 3 },
  statValue: { fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  statLabel: { fontSize: 13, fontWeight: '700' },
});

const FAV_GAP = 3;
const FAV_SLOTS = 5;
const FAV_SLOT_SIZE = Math.floor(
  (Dimensions.get('window').width - 40 - FAV_GAP * (FAV_SLOTS - 1)) / FAV_SLOTS
);
const SLOT_STEP = FAV_SLOT_SIZE + FAV_GAP;
const FAV_BADGE_SIZE = 20;

// ─── Favourite slot ───────────────────────────────────────────────────────────

function FavSlot({
  item,
  editMode = false,
  onPress,
  onRemove,
  circular = false,
  place,
  next,
  canAdd,
  colors,
}: {
  item?: { artworkUrl?: string; title: string } | null;
  editMode?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  circular?: boolean;
  place: number;
  /** The first open spot in the row. */
  next: boolean;
  /** Off until the saved Top 5 is read, or a pick could overwrite one that hasn't shown up yet. */
  canAdd: boolean;
  colors: ColorsShape;
}) {
  const radius = circular ? FAV_SLOT_SIZE / 2 : 3;

  if (!item) {
    return (
      <Pressable
        onPress={onPress}
        disabled={!canAdd}
        accessibilityRole="button"
        accessibilityLabel={`Add number ${place}`}
        style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
        <Top5EmptySlot place={place} next={next && canAdd} size={FAV_SLOT_SIZE} radius={radius} colors={colors} />
      </Pressable>
    );
  }

  // The × sits on the slot's top-right. A fixed 3px corner inset only works
  // for square covers — on a circular artist slot that corner is outside the
  // circle, and once slots get big (iPad: ~150px) the badge landed entirely
  // outside it and was clipped away, still tappable but invisible. Pull it
  // in to where the circle's edge crosses the diagonal instead; on a phone
  // that works out to the same 3px.
  const badgeInset = circular
    ? Math.max(3, Math.round(radius * (1 - Math.SQRT1_2)) + 2 - FAV_BADGE_SIZE / 2)
    : 3;

  return (
    // overflow is visible so the badge isn't cut off by the circle — the
    // artwork Pressable below does its own rounding/clipping.
    <View style={[s.favSlot, { backgroundColor: colors.card, borderRadius: radius, overflow: 'visible' }]}>
      <Pressable
        onPress={editMode ? undefined : onPress}
        disabled={editMode}
        style={({ pressed }) => [{ borderRadius: radius, overflow: 'hidden' }, !editMode && pressed && { opacity: 0.7 }]}>
        {item.artworkUrl ? (
          <ExpoImage
            source={{ uri: item.artworkUrl }}
            style={{ width: FAV_SLOT_SIZE, height: FAV_SLOT_SIZE, borderRadius: radius }}
            contentFit="cover"
            cachePolicy="disk"
          />
        ) : (
          <View style={[s.favInitialBg, { backgroundColor: colors.card, width: FAV_SLOT_SIZE, height: FAV_SLOT_SIZE, borderRadius: radius }]}>
            <Text style={s.favInitial}>{item.title.charAt(0)}</Text>
          </View>
        )}
      </Pressable>
      {editMode && (
        <Pressable
          onPress={onRemove}
          hitSlop={8}
          style={[s.favRemoveBtn, { top: badgeInset, right: badgeInset }]}>
          <FontAwesome name="times" size={9} color="#fff" />
        </Pressable>
      )}
    </View>
  );
}

// ─── Draggable Top-5 row ─────────────────────────────────────────────────────

type FavItem = { id: string; artworkUrl?: string; title: string } | null;

// Per-slot component so useAnimatedStyle is called at the top level of a component (not inside .map())
function DraggableSlot({ index, item, editMode, canAdd, circular, next, held, dragging, shift, dragX, onStart, onMove, onEnd, onSlotPress, onRemove, colors }: {
  index: number;
  item: FavItem;
  editMode: boolean;
  canAdd: boolean;
  circular: boolean;
  next: boolean;
  held: boolean;
  /** Any cover in the row is held. */
  dragging: boolean;
  shift: number;
  dragX: SharedValue<number>;
  onStart: () => void;
  onMove: (x: number) => void;
  onEnd: (success: boolean) => void;
  onSlotPress: () => void;
  onRemove: () => void;
  colors: ColorsShape;
}) {
  const style = useAnimatedStyle(() => (held
    ? { transform: [{ translateX: dragX.value }, { scale: withTiming(1.08, { duration: 120 }) }], zIndex: 10 }
    // Straight to 0 on drop: the row is re-ordered in the same moment.
    : { transform: [{ translateX: dragging ? withTiming(shift, { duration: 150 }) : 0 }, { scale: 1 }], zIndex: 0 }
  ), [held, dragging, shift]);

  const wire = (g: ReturnType<typeof Gesture.Pan>) => g
    .enabled(editMode && !!item)
    .runOnJS(true)
    .onStart(onStart)
    .onUpdate(e => onMove(e.translationX))
    .onEnd((_e, success) => onEnd(success));
  // Sideways drags at once, since the page only scrolls up and down; holding first works too.
  const gesture = Gesture.Race(
    wire(Gesture.Pan().activeOffsetX([-6, 6]).failOffsetY([-12, 12])),
    wire(holdPan(250)),
  );

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={style}>
        <FavSlot
          item={item}
          editMode={editMode}
          onPress={onSlotPress}
          onRemove={onRemove}
          circular={circular}
          place={index + 1}
          next={next}
          canAdd={canAdd}
          colors={colors}
        />
      </Animated.View>
    </GestureDetector>
  );
}

function DraggableFavRow({ items, editMode, canAdd, circular = false, onReorder, onRemove, onSlotPress, onDragActive, colors }: {
  items: FavItem[];
  editMode: boolean;
  canAdd: boolean;
  circular?: boolean;
  onReorder: (from: number, to: number) => void;
  onRemove:    (index: number) => void;
  onSlotPress: (index: number) => void;
  /** The page must not scroll while a cover is held. */
  onDragActive: (active: boolean) => void;
  colors: ColorsShape;
}) {
  const [order, setOrder] = useState<FavItem[]>(items);
  const [from, setFrom]   = useState(-1);   // -1 = nothing held
  const [to, setTo]       = useState(-1);
  const drag  = useRef({ from: -1, to: -1 });
  const dragX = useSharedValue(0);

  useEffect(() => { setOrder(items); }, [JSON.stringify(items)]);

  function start(index: number) {
    drag.current = { from: index, to: index };
    dragX.value = 0;
    setFrom(index);
    setTo(index);
    onDragActive(true);
  }

  function move(x: number) {
    if (drag.current.from < 0) return;
    dragX.value = x;
    const next = Math.max(0, Math.min(FAV_SLOTS - 1, Math.round(drag.current.from + x / SLOT_STEP)));
    if (next !== drag.current.to) { drag.current.to = next; setTo(next); }
  }

  function end(success: boolean) {
    const { from: a, to: b } = drag.current;
    if (a < 0) return;
    drag.current = { from: -1, to: -1 };
    setFrom(-1);
    setTo(-1);
    onDragActive(false);
    if (!success || a === b) return;
    // Reorder local display immediately
    setOrder(prev => {
      const next = [...prev];
      const [moved] = next.splice(a, 1);
      next.splice(b, 0, moved);
      return next;
    });
    onReorder(a, b);
  }

  // Covers between the old and new spot step aside by one place.
  function shiftOf(i: number) {
    if (from < 0 || i === from) return 0;
    if (i > from && i <= to) return -SLOT_STEP;
    if (i < from && i >= to) return SLOT_STEP;
    return 0;
  }

  return (
    <View style={s.favRow}>
      {order.map((item, i) => (
        <DraggableSlot
          key={item ? item.id : `empty:${i}`}
          index={i}
          item={item}
          editMode={editMode}
          canAdd={canAdd}
          circular={circular}
          next={i === order.findIndex(x => !x)}
          held={from === i}
          dragging={from >= 0}
          shift={shiftOf(i)}
          dragX={dragX}
          onStart={() => start(i)}
          onMove={move}
          onEnd={end}
          onSlotPress={() => onSlotPress(i)}
          onRemove={() => onRemove(i)}
          colors={colors}
        />
      ))}
    </View>
  );
}

// ─── Navigation row ───────────────────────────────────────────────────────────

// ─── Settings sheet ───────────────────────────────────────────────────────────

function SettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const { signOut, user } = useAuth();
  const { preference, setPreference } = useTheme();
  const { isPro, proLoaded, showPaywall, appThemeKey } = usePro();
  const colors = useProfileColors();
  const accent   = colors.tint;
  const onAccent = textOn(accent);
  const danger   = colors.isDark ? '#E07A6E' : '#8B1A1A';

  const insets = useSafeAreaInsets();
  const THEME_OPTIONS: { label: string; value: ThemePreference }[] = [
    { label: 'On',     value: 'dark'   },
    { label: 'Off',    value: 'light'  },
    { label: 'System', value: 'system' },
  ];

  const go = (path: string) => () => { onClose(); router.push(path as any); };
  const row = (icon: React.ReactNode, label: string, onPress?: () => void, right?: React.ReactNode, color = colors.text) => (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}>
      {icon}
      <Text style={[ss.rowLabel, { color }]} numberOfLines={1}>{label}</Text>
      {right}
    </Pressable>
  );
  const fa = (name: React.ComponentProps<typeof FontAwesome>['name'], color?: string) => <SettingsIcon name={name} colors={colors} color={color} />;
  const chevron = <FontAwesome name="chevron-right" size={12} color={colors.subtext} />;

  async function handleSignOut() {
    onClose();
    setTimeout(() => {
      Alert.alert('Sign Out', 'Are you sure you want to sign out?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Sign Out', style: 'destructive', onPress: () => signOut() },
      ]);
    }, 300);
  }

  function handleDeleteAccount() {
    onClose();
    setTimeout(() => {
      // Deleting the account can't cancel a store subscription — Apple/Google
      // keep billing it — so Pro users get pointed at the store first.
      const storeName = Platform.OS === 'ios' ? 'App Store' : 'Google Play';
      const subscriptionsUrl = Platform.OS === 'ios'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions?package=com.houman.listend';
      const baseMessage = 'This is permanent and cannot be undone. All your listens, reviews, playlists, and profile data will be deleted immediately.';
      Alert.alert(
        'Delete Account',
        isPro
          ? `${baseMessage}\n\nDeleting your account does NOT cancel Listend Pro. If you have a subscription, cancel it in ${storeName} first or you'll keep being charged.`
          : baseMessage,
        [
          { text: 'Cancel', style: 'cancel' },
          ...(isPro
            ? [{ text: 'Manage Subscription', onPress: () => { Linking.openURL(subscriptionsUrl); } }]
            : []),
          {
            text: 'Delete My Account',
            style: 'destructive',
            onPress: confirmDeleteAccount,
          },
        ],
      );
    }, 300);
  }

  async function confirmDeleteAccount() {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) throw new Error('Not authenticated');

      const API_URL = process.env.EXPO_PUBLIC_API_URL ?? '';
      const res = await fetch(`${API_URL}/api/user/delete-account`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? `Server error ${res.status}`);
      }

      await signOut();
    } catch (err: any) {
      Alert.alert('Error', err.message ?? 'Something went wrong. Please try again.');
    }
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={ss.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[ss.sheet, { backgroundColor: colors.background }]}>
          <SheetHeader title="Settings" onClose={onClose} colors={colors} />
          <ScrollView
            contentContainerStyle={[ss.content, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}
            showsVerticalScrollIndicator={false}>

            {/* Listend Pro */}
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [ss.pro, { backgroundColor: accent, opacity: pressed ? 0.85 : 1 }]}
              onPress={() => {
                onClose();
                setTimeout(() => { if (isPro) router.push('/pro-settings'); else showPaywall('settings'); }, 300);
              }}>
              <View style={[ss.proIcon, { backgroundColor: onAccent }]}>
                <FontAwesome name="star" size={17} color={accent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[ss.proTitle, { color: onAccent }]}>{isPro ? 'Listend Pro' : 'Upgrade to Pro'}</Text>
                <Text style={[ss.proSub, { color: onAccent }]} numberOfLines={1}>
                  {isPro ? "See what's included" : 'My Stats, themes and unlimited playlists'}
                </Text>
              </View>
              <FontAwesome name="chevron-right" size={13} color={onAccent} />
            </Pressable>

            <View style={[ss.card, { backgroundColor: colors.surface }]}>
              {row(fa('user'), 'Edit Profile', go('/edit-profile'), chevron)}
              {/* Free users see the picker with locked themes */}
              {proLoaded && row(
                <SettingsIcon colors={colors}>{ink => <Ionicons name="color-palette" size={18} color={ink} />}</SettingsIcon>,
                'Theme',
                go('/profile-theme'),
                isPro ? chevron : (
                  <View style={[ss.proPill, { backgroundColor: accent }]}>
                    <Text style={[ss.proPillText, { color: onAccent }]}>Pro</Text>
                  </View>
                ),
              )}
              {row(fa('lock'), 'Privacy', go('/privacy-settings'), chevron)}
              {row(fa('bell'), 'Notifications', go('/notification-settings'), chevron)}
              {/* A theme is dark or light itself, so there's nothing to switch. */}
              {appThemeKey ? row(fa('moon-o'), 'Dark Mode', go('/profile-theme?tab=app'), (
                <>
                  <Text style={[ss.rowNote, { color: colors.subtext }]}>Set by your theme</Text>
                  {chevron}
                </>
              )) : row(fa('moon-o'), 'Dark Mode', undefined, (
                <View style={[ss.segmented, { backgroundColor: colors.background }]}>
                  {THEME_OPTIONS.map(opt => {
                    const on = preference === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        style={[ss.segment, on && { backgroundColor: accent }]}
                        onPress={() => setPreference(opt.value)}>
                        <Text style={[ss.segmentText, { color: on ? onAccent : colors.subtext }]}>{opt.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              ))}
            </View>

            <View style={[ss.card, { backgroundColor: colors.surface }]}>
              {row(fa('question'), 'Help & Feedback', () => Linking.openURL('https://listend.uk/feedback'), chevron)}
              {/* For records missing from the catalog (licensing) */}
              {row(fa('music'), 'Suggest an Album', () => Linking.openURL('https://listend.uk/suggest'), chevron)}
              {row(fa('star'), Platform.OS === 'ios' ? 'Rate Us on the App Store' : 'Rate Us on Google Play', () => Linking.openURL(
                Platform.OS === 'ios'
                  ? 'https://apps.apple.com/app/id6768100093?action=write-review'
                  : 'market://details?id=com.houman.listend',
              ), chevron)}
            </View>

            <View style={[ss.card, { backgroundColor: colors.surface }]}>
              {row(fa('sign-out', danger), 'Sign Out', handleSignOut, undefined, danger)}
              {row(fa('trash', danger), 'Delete Account', handleDeleteAccount, undefined, danger)}
            </View>

            <View style={ss.about}>
              <ExpoImage
                source={require('../../assets/images/apple-music-logo.png')}
                style={ss.amLogo}
                contentFit="contain"
              />
              <Text style={[ss.aboutText, { color: colors.subtext }]}>Music data provided by Apple Music</Text>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const ss = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet:   { maxHeight: '92%', borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden' },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 12 },

  pro:      { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 18, padding: 14 },
  proIcon:  { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  proTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  proSub:   { fontSize: 13, fontWeight: '500', marginTop: 1 },

  card:     { borderRadius: 18, paddingVertical: 4 },
  row:      { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 14, gap: 13 },
  rowNote:  { fontSize: 14 },
  rowLabel: { flex: 1, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  proPill:     { height: 24, borderRadius: 12, paddingHorizontal: 10, justifyContent: 'center' },
  proPillText: { fontSize: 13, fontWeight: '800' },

  segmented:   { flexDirection: 'row', borderRadius: 16, padding: 2 },
  segment:     { height: 28, borderRadius: 14, paddingHorizontal: 11, justifyContent: 'center' },
  segmentText: { fontSize: 13, fontWeight: '700' },

  about:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, marginTop: 4 },
  amLogo:    { width: 18, height: 18, borderRadius: 4 },
  aboutText: { fontSize: 12 },
});


// ─── Screen ───────────────────────────────────────────────────────────────────

export default function ListendScreen() {
  const { history: flipHistory, isLoaded: flipsLoaded, libraryLoggedIds } = useFlip();
  const colorScheme = useColorScheme();
  const { isPro, proTheme, showPaywall } = usePro();
  const colors = (isPro && proTheme !== 'default')
    ? themeToColors(getProTheme(proTheme))
    : Colors[colorScheme ?? 'dark'];
  const isDark = colors.isDark;
  const router = useRouter();
  const navigation = useNavigation();
  const { user } = useAuth();
  const { unreadCount, unreadDMCount } = useNotifications();
  const { likedArtists } = useLikedArtists();
  const { topAlbums, topSongs, topArtists, removeTopAlbum, removeTopSong, removeTopArtist, reorderTopAlbums, reorderTopSongs, reorderTopArtists, loggedAlbums, wantToListen, isRemoteLoaded, topFavouritesLoaded } = useAlbums();
  const [ratingModalVisible, setRatingModalVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [top5EditMode, setTop5EditMode] = useState(false);
  const hasTop5 = top5ModesFor({ albums: topAlbums, artists: topArtists, songs: topSongs }).length > 0;
  // Home's "Start your Top 5" card lands here with a fresh editTop5 value: open
  // the editor and bring it to the top of the screen.
  const { editTop5 } = useLocalSearchParams<{ editTop5?: string }>();
  const scrollRef     = useRef<ScrollView>(null);
  const [top5Dragging, setTop5Dragging] = useState(false);
  const top5Y         = useRef<number | null>(null);
  const scrollToTop5  = useRef(false);
  const revealTop5 = useCallback(() => {
    if (!scrollToTop5.current || top5Y.current === null) return;
    scrollToTop5.current = false;
    scrollRef.current?.scrollTo({ y: Math.max(0, top5Y.current - 12), animated: true });
  }, []);
  useEffect(() => {
    if (!editTop5) return;
    setTop5EditMode(true);
    scrollToTop5.current = true;
    revealTop5();   // first visit: the section isn't laid out yet, its onLayout does it
  }, [editTop5, revealTop5]);
  const [top5ShareOpen, setTop5ShareOpen] = useState(false);
  const [top5ShareMode, setTop5ShareMode] = useState<Top5Mode>('albums');
  const top5CardColors = useOwnCardColors();
  const [selectedTopAlbum, setSelectedTopAlbum] = useState<LoggedAlbum | null>(null);

  // Profile data — re-fetched each time the tab comes into focus
  // so updates from edit-profile are reflected immediately
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileUsername,    setProfileUsername]    = useState('');
  const [profileAvatarUrl,   setProfileAvatarUrl]   = useState<string | null>(null);
  const [profileBio,         setProfileBio]         = useState('');
  const [refreshKey,         setRefreshKey]         = useState(0);

  // "This Year" count — derived from loggedAlbums so it updates live when new albums are logged
  const thisYearCount = loggedAlbums.filter(a => {
    const d = new Date(a.dateLogged);
    return !isNaN(d.getTime()) && d.getFullYear() === new Date().getFullYear();
  }).length;

  // Restore the cached profile first so a backend outage shows the user's real
  // name and picture instead of a blank "?" avatar. Only ever overwritten by a
  // successful fetch.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    AsyncStorage.getItem(profileCacheKey(user.id))
      .then(raw => {
        if (cancelled || !raw) return;
        const c = JSON.parse(raw);
        // Don't clobber a fresh fetch that already landed.
        setProfileDisplayName(prev => prev || (c.display_name ?? ''));
        setProfileUsername(   prev => prev || (c.username     ?? ''));
        setProfileAvatarUrl(  prev => prev ?? (c.avatar_url   ?? null));
        setProfileBio(        prev => prev || (c.bio          ?? ''));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id]);

  useFocusEffect(
    useCallback(() => {
      if (!user) return;
      supabase
        .from('profiles')
        .select('display_name, username, avatar_url, bio')
        .eq('id', user.id)
        .maybeSingle()
        .then(({ data, error }) => {
          if (error || !data) return;   // keep whatever we already show
          setProfileDisplayName(data.display_name ?? '');
          setProfileUsername(   data.username     ?? '');
          setProfileAvatarUrl(  data.avatar_url   ?? null);
          setProfileBio(        data.bio          ?? '');
          AsyncStorage.setItem(profileCacheKey(user.id), JSON.stringify(data)).catch(() => {});
        });
    }, [user])
  );

  const pull = usePullRefresh(async () => {
    if (!user) return;
    try {
      const { data } = await supabase
        .from('profiles')
        .select('display_name, username, avatar_url, bio')
        .eq('id', user.id)
        .single();
      if (data) {
        setProfileDisplayName(data.display_name ?? '');
        setProfileUsername(   data.username     ?? '');
        setProfileAvatarUrl(  data.avatar_url    ?? null);
        setProfileBio(        data.bio           ?? '');
      }
    } finally {
      setRefreshKey(k => k + 1);
    }
  });

  // Inject DMs + bell + hamburger into the tab header, and sync header bg to the active pro theme
  const openSettings = useCallback(() => setSettingsVisible(true), []);
  const openShareProfile = useCallback(() => {
    router.push({
      pathname: '/share-profile',
      params: {
        username: profileUsername,
        displayName: nameOrHandle(profileDisplayName, profileUsername, user?.id, 'Listend user'),
        avatarUrl: profileAvatarUrl ?? '',
      },
    });
  }, [router, profileUsername, profileDisplayName, profileAvatarUrl, user?.id]);
  const hero = useMemo(() => accentHero(colors), [colors]);
  const headerIconColor = hero.text;
  const headerBtnStyle = { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' } as const;
  // Grows to the right from the icon's corner, so two figures don't cover it.
  const headerCount = (n: number) => n > 0 && (
    // Two circles, not a border: the dark one shows through a border's outer edge.
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: n > 99 ? 9 : 18, borderRadius: 9, padding: 1.5, backgroundColor: hero.bg }}>
      <View style={{ minWidth: 15, height: 15, borderRadius: 7.5, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', backgroundColor: hero.text }}>
        <Text allowFontScaling={false} style={{ fontSize: 10, lineHeight: 13, fontWeight: '800', color: hero.bg }}>{n > 99 ? '99+' : n}</Text>
      </View>
    </View>
  );
  useEffect(() => {
    // Whose profile this is, under the wordmark, so a screenshot of it carries
    // the name. The handle is what people search for; accounts that never
    // picked one (Apple / Google sign-up) show their display name instead.
    const ownerLabel = handleText(profileUsername, user?.id) ?? (profileDisplayName.trim() || null);
    navigation.setOptions({
      headerStyle: { backgroundColor: hero.bg },
      headerShadowVisible: false,
      headerTintColor: hero.text,
      headerTitle: () => (
        <View>
          <Text style={{ fontSize: 21, lineHeight: 24, fontWeight: '800', letterSpacing: -0.7, color: hero.text }}>Listend</Text>
          {ownerLabel ? (
            <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontWeight: '600', color: hero.subtext }}>
              {ownerLabel}
            </Text>
          ) : null}
        </View>
      ),
      headerRight: () => (
        // Equal 34×36 boxes, no gap — four icons must still clear the title
        // and handle on 375pt iPhones. Equal boxes so the glyphs (different natural widths)
        // sit on an even rhythm; counts anchor to the box, not the glyph.
        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 8 }}>
          {/* Share profile (QR card + share sheet) — each platform's own share glyph */}
          <Pressable onPress={openShareProfile} hitSlop={6} style={headerBtnStyle}>
            <Ionicons name={Platform.OS === 'ios' ? 'share-outline' : 'share-social-outline'} size={21} color={headerIconColor} />
          </Pressable>
          {/* DMs icon with unread badge */}
          <Pressable onPress={() => router.push('/dms')} accessibilityRole="button" accessibilityLabel={unreadDMCount > 0 ? `DMs, ${unreadDMCount} unread` : 'DMs'} hitSlop={6} style={headerBtnStyle}>
            <FontAwesome name="paper-plane-o" size={18} color={headerIconColor} />
            {headerCount(unreadDMCount)}
          </Pressable>
          {/* Bell icon with unread badge */}
          <Pressable onPress={() => router.push('/notifications')} accessibilityRole="button" accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'} hitSlop={6} style={headerBtnStyle}>
            <FontAwesome name="bell-o" size={20} color={headerIconColor} />
            {headerCount(unreadCount)}
          </Pressable>
          {/* Hamburger */}
          <Pressable onPress={openSettings} hitSlop={6} style={headerBtnStyle}>
            <FontAwesome name="bars" size={20} color={headerIconColor} />
          </Pressable>
        </View>
      ),
    });
  }, [navigation, openSettings, openShareProfile, unreadCount, unreadDMCount, router, hero, profileUsername, profileDisplayName, user?.id]);

  const reviewCount = loggedAlbums.filter((a) => !!(a.lastReview ?? a.review)).length;
  const { songReviews, songsLoaded, getSongReview } = useSongReviews();
  const reListendAlbumCount = loggedAlbums.filter(a => a.isRelistened).length;
  const reListendSongCount  = songReviews.filter(x => (x.reListenCount ?? 0) > 0).length;
  const [cardSong, setCardSong] = useState<SongReview | null>(null);
  // A Top 5 song you've rated opens your review card (like an album in My
  // Listend); one you haven't goes straight to its Song page.
  function openTopSong(song: { id: string; title: string; artist: string; artworkUrl: string; releaseDate?: string }) {
    const mine = getSongReview(song);
    if (mine) { setCardSong(mine); return; }
    openSongPage(router, { id: song.id, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, releaseDate: song.releaseDate });
  }

  // ── Profile stats ────────────────────────────────────────────────────────────
  // "Do we actually know this user's library?" — true once we have rows from
  // either the offline cache or a remote sync. While false we render "—" rather
  // than "0", so a backend outage never claims the account is empty.
  const statsKnown = loggedAlbums.length > 0 || isRemoteLoaded;
  // Re-listens replace the score, so aggregate on the latest rating — not the
  // frozen original in user_albums.rating.
  const ratedAlbums = loggedAlbums.filter((a) => effectiveRating(a) > 0);
  const avgRating = ratedAlbums.length > 0
    ? (ratedAlbums.reduce((sum, a) => sum + effectiveRating(a), 0) / ratedAlbums.length).toFixed(1)
    : '—';

  // Gold text is too faint on the light theme's cream.
  const editColor = colors.tint === ACCENT && !isDark ? '#805E00' : colors.tint;

  return (
    <>
    <ScrollView
      scrollEnabled={!top5Dragging}
      ref={scrollRef}
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      refreshControl={pullControl(pull, colors.tint)}>

      <CoverStatusBar cover={hero} />
      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[s.heroOverscroll, { backgroundColor: hero.bg }]} />
      <PullRecord refreshing={pull.refreshing} disc={hero.text} label={hero.bg} />

      {/* Profile header */}
      <ProfileHeader
        displayName={profileDisplayName}
        username={profileUsername}
        avatarUrl={profileAvatarUrl}
        bio={profileBio}
        isOwnProfile={true}
        currentUserId={user?.id ?? ''}
        profileUserId={user?.id ?? ''}
        albumCount={statsKnown ? loggedAlbums.length : null}
        thisYearCount={statsKnown ? thisYearCount : null}
        avgRating={avgRating}
        onPressAlbums={() => router.push('/my-listend')}
        onPressThisYear={() => router.push('/sessions')}
        onPressAvgRating={() => setRatingModalVisible(true)}
        colors={colors}
        isPro={isPro}
        refreshKey={refreshKey}
      />

      <RatingBreakdownSheet
        visible={ratingModalVisible}
        onClose={() => setRatingModalVisible(false)}
        avgRating={avgRating}
        albums={ratedAlbums.map(a => ({
          id: a.id, title: a.title, artist: a.artist, artworkUrl: a.artworkUrl, year: a.year,
          rating: effectiveRating(a), listenedAt: a.dateLogged,
        }))}
        whose="your"
        onAlbumPress={a => {
          setRatingModalVisible(false);
          navigateToAlbum(router, { id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl });
        }}
        colors={colors}
      />

      <SettingsSheet
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
      />

      {/* Top 5 — one Edit for all three rows */}
      <View
        style={s.section}
        onLayout={e => { top5Y.current = e.nativeEvent.layout.y; revealTop5(); }}>
        <View style={s.sectionHeader}>
          <Text style={[s.top5Title, { color: colors.text }]}>My Top 5</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            {!top5EditMode && hasTop5 && (
              <Pressable
                onPress={() => {
                  const modes = top5ModesFor({ albums: topAlbums, artists: topArtists, songs: topSongs });
                  setTop5ShareMode(modes.includes('all') ? 'all' : modes[0]);
                  setTop5ShareOpen(true);
                }}
                hitSlop={10}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, marginTop: -2 })}>
                <ShareIcon size={17} color={editColor} />
              </Pressable>
            )}
            {(top5EditMode || hasTop5) && (
              <Pressable
                onPress={() => setTop5EditMode(v => !v)}
                hitSlop={10}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                <Text style={[s.editLabel, { color: editColor }]}>{top5EditMode ? 'Done' : 'Edit'}</Text>
              </Pressable>
            )}
          </View>
        </View>
        <ShareCardSheet
          visible={top5ShareOpen}
          onClose={() => setTop5ShareOpen(false)}
          kind={`top5_${top5ShareMode}`}
          images={top5CardImages(top5ShareMode, { albums: topAlbums, artists: topArtists, songs: topSongs })}
          options={TOP5_MODES.filter(m => top5ModesFor({ albums: topAlbums, artists: topArtists, songs: topSongs }).includes(m.key))}
          selected={top5ShareMode}
          onSelect={k => setTop5ShareMode(k as Top5Mode)}
          renderCard={handle => (
            <Top5Card mode={top5ShareMode} data={{ albums: topAlbums, artists: topArtists, songs: topSongs }} colors={top5CardColors} handle={handle} />
          )}
        />
        {top5EditMode && hasTop5 && <Text style={[s.top5Hint, { color: colors.subtext }]}>Drag to reorder</Text>}
        <Text style={[s.top5Label, { color: colors.text }]}>Albums</Text>
        <Top5AlbumBlock
          colors={colors}
          items={topAlbums.map(a => a ? { id: a.id, artworkUrl: a.artworkUrl, title: a.title } : null)}
          editMode={top5EditMode}
          canAdd={topFavouritesLoaded}
          onDragActive={setTop5Dragging}
          onReorder={spots => reorderTopAlbums(spots.map(i => topAlbums[i]))}
          onRemove={i => { const a = topAlbums[i]; if (a) removeTopAlbum(a.id); }}
          onPress={i => {
            const a = topAlbums[i];
            if (!a) {
              router.push({ pathname: '/pick-item', params: { type: 'album', slotIndex: String(i) } });
            } else {
              if (!top5EditMode) {
                const logged = loggedAlbums.find(la => la.id === a.id);
                if (logged) {
                  setSelectedTopAlbum(logged);
                } else {
                  navigateToAlbum(router, { id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl });
                }
              }
            }
          }}
        />
      </View>

      {/* Top 5 Artists */}
      <View style={s.section}>
        <Text style={[s.top5Label, { color: colors.text }]}>Artists</Text>
        <DraggableFavRow
          colors={colors}
          circular
          items={topArtists.map(a => a ? { id: a.id, artworkUrl: a.artworkUrl, title: a.name } : null)}
          editMode={top5EditMode}
          canAdd={topFavouritesLoaded}
          onDragActive={setTop5Dragging}
          onReorder={(from, to) => {
            const next = [...topArtists];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            reorderTopArtists(next);
          }}
          onRemove={i => { const a = topArtists[i]; if (a) removeTopArtist(a.id); }}
          onSlotPress={i => {
            const artist = topArtists[i];
            if (!artist) {
              router.push({ pathname: '/pick-item', params: { type: 'artist', slotIndex: String(i) } });
            } else {
              if (!top5EditMode) router.push({ pathname: '/artist-detail', params: { id: artist.id, name: artist.name, artworkUrl: artist.artworkUrl } });
            }
          }}
        />
      </View>

      {/* Top 5 Songs */}
      <View style={s.section}>
        <Text style={[s.top5Label, { color: colors.text }]}>Songs</Text>
        {/* A song's cover doesn't say which song it is, so this stays a list while editing */}
        {!top5EditMode ? (
          <TopSongsCredits
            songs={topSongs}
            colors={colors}
            onSongPress={i => {
              const song = topSongs[i];
              if (song) openTopSong(song);
            }}
            onAddPress={topFavouritesLoaded ? i => router.push({ pathname: '/pick-item', params: { type: 'song', slotIndex: String(i) } }) : undefined}
          />
        ) : (
          <TopSongsEditor
            songs={topSongs}
            colors={colors}
            onReorder={reorderTopSongs}
            onRemove={song => removeTopSong(song.id)}
            canAdd={topFavouritesLoaded}
            onAdd={i => router.push({ pathname: '/pick-item', params: { type: 'song', slotIndex: String(i) } })}
            onDragActive={setTop5Dragging}
          />
        )}
      </View>

      {/* ── Everything else ─────────────────────────────────────────────────── */}
      <ProfileNavGrid>
        <ProfileNavButton colors={colors} icon="music" label="My Listend" count={statsKnown ? loggedAlbums.length : null} onPress={() => router.push('/my-listend')} />
        <ProfileNavButton colors={colors} icon="calendar" label="Sessions" onPress={() => router.push('/sessions')} />
        <ProfileNavButton colors={colors} icon="bookmark-o" label="Want to Listen" count={wantToListen.length} onPress={() => router.push('/want-to-listen')} />
        <ProfileNavButton colors={colors} icon="quote-left" label="My Reviews" count={statsKnown ? reviewCount : null} onPress={() => router.push('/my-reviews')} />
        <ProfileNavButton colors={colors} icon="play-circle-o" label="My Songs" count={songsLoaded ? songReviews.length : null} onPress={() => router.push('/my-songs')} />
        <ProfileNavButton colors={colors} icon="list" label="My Playlists" onPress={() => router.push('/my-playlists')} />
        <ProfileNavButton colors={colors} icon="repeat" label="Re-Listend" count={statsKnown ? reListendAlbumCount + reListendSongCount : null} onPress={() => router.push('/re-listened')} />
        <ProfileNavButton colors={colors} icon="clock-o" label="Recent Activity" onPress={() => router.push('/recent-activity')} />
        <ProfileNavButton colors={colors} icon="heart" label="Liked Artists" count={likedArtists.length} onPress={() => router.push('/liked-artists')} />
        <ProfileNavButton colors={colors} icon="record" label="My Flips" count={flipsLoaded ? new Set(flipHistory.filter(f => f.status === 'logged' || libraryLoggedIds.has(f.id)).map(f => f.id)).size : null} onPress={() => router.push('/my-flips' as any)} />
        {/* Always navigate — my-stats renders its own tease for free users, which
            sells better than firing the paywall straight off this button. */}
        <ProfileNavButton colors={colors} icon="bar-chart" label="My Stats" wide onPress={() => router.push('/my-stats')} />
      </ProfileNavGrid>

    </ScrollView>

    {selectedTopAlbum && (
      <AlbumReviewModal
        album={selectedTopAlbum}
        reviewUserId={user!.id}
        username={profileUsername}
        displayName={profileDisplayName}
        avatarUrl={profileAvatarUrl}
        onClose={() => setSelectedTopAlbum(null)}
        onAlbumPress={() => {
          const a = selectedTopAlbum;
          setSelectedTopAlbum(null);
          navigateToAlbum(router, a);
        }}
        isDark={isDark}
        colors={colors}
        isOwner
        onEdit={() => {
          const a = selectedTopAlbum;
          setSelectedTopAlbum(null);
          navigateToAlbum(router, a, { edit: true });
        }}
      />
    )}
    <SongReviewCard
      userId={user?.id}
      review={cardSong}
      onClose={() => setCardSong(null)}
      isDark={isDark}
      colors={colors}
    />
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: DARK_BG },
  content: { paddingBottom: 48 },
  heroOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },

  section: { paddingHorizontal: 20, paddingTop: 20 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3 },
  top5Title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  top5Hint:  { fontSize: 13, marginTop: -8, marginBottom: 12 },
  top5Label: { fontSize: 15, fontWeight: '700', marginBottom: 8 },
  editLabel: { fontSize: 14, fontWeight: '700' },

  favRow: { flexDirection: 'row', gap: FAV_GAP },
  favSlot: {
    width: FAV_SLOT_SIZE,
    height: FAV_SLOT_SIZE,
    borderRadius: 3,
    overflow: 'hidden',
  },
  favInitialBg: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  favInitial: { color: '#6B4C35', fontSize: 16, fontWeight: '700' },
  favRemoveBtn: {
    position: 'absolute',
    width: FAV_BADGE_SIZE,
    height: FAV_BADGE_SIZE,
    borderRadius: FAV_BADGE_SIZE / 2,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },


});

// ─── Rating modal styles ──────────────────────────────────────────────────────

