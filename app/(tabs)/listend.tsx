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
  RefreshControl,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withSpring, runOnJS, SharedValue } from 'react-native-reanimated';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter, useNavigation, useFocusEffect, useLocalSearchParams } from 'expo-router';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { ColorsShape } from '@/constants/Colors';
import { useFlip } from '@/context/FlipContext';
import { ProfileStreakCoin } from '@/components/ProfileStreakCoin';
import { useAlbums, TopAlbum, TopSong, TopArtist } from '@/context/AlbumsContext';
import TopSongsCredits from '@/components/TopSongsCredits';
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
import { RatingBreakdownSheet } from '@/components/RatingBreakdownSheet';
import { LoggedAlbum } from '@/context/AlbumsContext';

// Cached copy of the user's own profile row, so an outage shows their real name
// and avatar instead of a blank "?" placeholder.
const profileCacheKey = (uid: string) => `listend:profile:${uid}`;
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { usePro } from '@/context/ProContext';
import { ProBadge } from '@/components/ProBadge';
import { ProfileNavButton, ProfileNavGrid } from '@/components/ProfileNavGrid';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { accentHero } from '@/lib/coverColor';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { effectiveRating } from '@/lib/effectiveRating';
import { handleText, isAutoUsername, nameOrHandle } from '@/lib/userHandle';
import { ShareCardSheet } from '@/components/share/ShareCardSheet';
import { Top5Card, top5CardImages, top5ModesFor, TOP5_MODES, useOwnCardColors, type Top5Mode } from '@/components/share/ShareCards';
import { ShareIcon } from '@/components/share/ShareIcon';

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

  return (
    <View style={[ph.outer, { backgroundColor: hero.bg }]}>

      {/* ── Body (avatar + text + buttons) ───────────────────────────────── */}
      <View style={[ph.body, ph.bodyNoCover]}>

        <View style={[ph.avatarWrap, ph.avatarWrapNoCover, { borderColor: hero.text }]}>
          {avatarUrl
            ? <ExpoImage source={{ uri: avatarUrl }} style={ph.avatarImg} contentFit="cover" cachePolicy="disk" />
            : <View style={ph.avatarFallback}>
                <Text style={ph.avatarInitial}>{initial}</Text>
              </View>
          }
        </View>

        {/* Name + Pro badge */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[ph.name, { color: hero.text }]}>{shownName}</Text>
          {isPro && <ProBadge color={hero.text} />}
        </View>

        {/* Username */}
        {/* Username, with the Flip a Record streak coin while one is going */}
        <View style={ph.handleRow}>
          {ownHandle ? <Text style={[ph.username, { color: hero.subtext, marginTop: 0, marginBottom: 0 }]}>{ownHandle}</Text> : null}
          <ProfileStreakCoin history={flipHistory} onOpenFlip={() => router.push('/flip-a-record' as any)} name={shownName} isOwn colors={colors} />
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
  colors,
}: {
  item?: { artworkUrl?: string; title: string } | null;
  editMode?: boolean;
  onPress?: () => void;
  onRemove?: () => void;
  circular?: boolean;
  colors: ColorsShape;
}) {
  const radius = circular ? FAV_SLOT_SIZE / 2 : 3;
  const slotColors = { backgroundColor: colors.card, borderColor: colors.border };

  if (!item) {
    if (editMode) {
      return (
        <Pressable
          onPress={onPress}
          style={({ pressed }) => [s.favSlot, s.favEmptyEdit, slotColors, { borderRadius: radius, opacity: pressed ? 0.7 : 1 }]}>
          <FontAwesome name="plus" size={16} color={colors.tint} />
        </Pressable>
      );
    }
    return <View style={[s.favSlot, s.favEmpty, slotColors, { borderRadius: radius }]} />;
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

type FavItem = { artworkUrl?: string; title: string } | null;

// Per-slot component so useAnimatedStyle is called at the top level of a component (not inside .map())
function DraggableSlot({
  index,
  item,
  editMode,
  circular,
  draggingIdx,
  hoverIdx,
  dragX,
  dragY,
  onDragStart,
  onDragMove,
  onDragEnd,
  onSlotPress,
  onRemove,
  colors,
}: {
  index: number;
  item: FavItem;
  editMode: boolean;
  circular: boolean;
  draggingIdx: number;   // -1 = none
  hoverIdx: number;
  dragX: SharedValue<number>;
  dragY: SharedValue<number>;
  onDragStart: (idx: number) => void;
  onDragMove:  (x: number)   => void;
  onDragEnd:   (x: number)   => void;
  onSlotPress: () => void;
  onRemove:    () => void;
  colors: ColorsShape;
}) {
  const isDragging = draggingIdx === index;
  const isHover    = hoverIdx === index && draggingIdx !== -1 && !isDragging;

  const animStyle = useAnimatedStyle(() => {
    if (isDragging) {
      return {
        transform: [
          { translateX: dragX.value },
          { translateY: dragY.value },
          { scale: withSpring(1.1) },
        ],
        zIndex: 10,
        elevation: 8,
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 4 },
      };
    }
    return { opacity: withSpring(isHover ? 0.35 : 1), zIndex: 0 };
  });

  const canDrag = editMode && !!item;

  const longPress = Gesture.LongPress()
    .minDuration(280)
    .runOnJS(true)
    .onStart(() => { if (canDrag) onDragStart(index); });

  const pan = Gesture.Pan()
    .runOnJS(true)
    .onUpdate(e => {
      if (draggingIdx !== index) return;
      dragX.value = e.translationX;
      dragY.value = e.translationY;
      onDragMove(e.translationX);
    })
    .onEnd(e => {
      if (draggingIdx !== index) return;
      onDragEnd(e.translationX);
    });

  const gesture = Gesture.Simultaneous(longPress, pan);

  const slot = (
    <FavSlot
      item={item}
      editMode={editMode}
      onPress={onSlotPress}
      onRemove={onRemove}
      circular={circular}
      colors={colors}
    />
  );

  if (!canDrag) return slot;

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View style={animStyle}>{slot}</Animated.View>
    </GestureDetector>
  );
}

function DraggableFavRow({
  items,
  editMode,
  circular = false,
  onReorder,
  onRemove,
  onSlotPress,
  colors,
}: {
  items: FavItem[];
  editMode: boolean;
  circular?: boolean;
  onReorder: (from: number, to: number) => void;
  onRemove:    (index: number) => void;
  onSlotPress: (index: number) => void;
  colors: ColorsShape;
}) {
  const [order, setOrder]             = useState<FavItem[]>(items);
  const [draggingIdx, setDraggingIdx] = useState(-1);
  const [hoverIdx,    setHoverIdx]    = useState(-1);
  const dragX     = useSharedValue(0);
  const dragY     = useSharedValue(0);
  const startSlot = useRef(0);

  useEffect(() => { setOrder(items); }, [JSON.stringify(items)]);

  function calcTarget(x: number) {
    return Math.max(0, Math.min(4, Math.round(startSlot.current + x / SLOT_STEP)));
  }

  function handleDragStart(idx: number) {
    startSlot.current = idx;
    setDraggingIdx(idx);
    setHoverIdx(idx);
  }

  function handleDragMove(x: number) {
    setHoverIdx(calcTarget(x));
  }

  function handleDragEnd(x: number) {
    const from = startSlot.current;
    const to   = calcTarget(x);
    dragX.value = 0;
    dragY.value = 0;
    setDraggingIdx(-1);
    setHoverIdx(-1);
    if (from === to) return;
    // Reorder local display immediately
    setOrder(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    onReorder(from, to);
  }

  return (
    <View style={s.favRow}>
      {order.map((item, i) => (
        <DraggableSlot
          key={i}
          index={i}
          item={item}
          editMode={editMode}
          circular={circular}
          draggingIdx={draggingIdx}
          hoverIdx={hoverIdx}
          dragX={dragX}
          dragY={dragY}
          onDragStart={handleDragStart}
          onDragMove={handleDragMove}
          onDragEnd={handleDragEnd}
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
  const { isPro, proLoaded, showPaywall, proTheme: activeProTheme } = usePro();
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';

  const proColors = (isPro && activeProTheme !== 'default')
    ? themeToColors(getProTheme(activeProTheme))
    : null;

  const sheetBg      = proColors ? proColors.surface    : isDark ? '#161616' : '#ffffff';
  const labelColor   = proColors ? proColors.text       : isDark ? '#f5e6c8' : '#1A0F0A';
  const sepColor     = proColors ? proColors.border     : isDark ? '#2a1e14' : '#e8e8e8';
  const segBg        = proColors ? proColors.elevated   : isDark ? '#2a1e14' : '#e8e8e8';
  const segTextColor = proColors ? proColors.subtext    : isDark ? '#6B4C35' : '#7a5535';
  const accentColor  = proColors ? proColors.tint       : '#D4A017';

  const insets = useSafeAreaInsets();
  const THEME_OPTIONS: { label: string; value: ThemePreference }[] = [
    { label: 'On',     value: 'dark'   },
    { label: 'Off',    value: 'light'  },
    { label: 'System', value: 'system' },
  ];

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
        <SafeAreaView style={[ss.sheet, { backgroundColor: sheetBg, borderTopColor: sepColor }]}>
          {/* Drag handle */}
          <View style={[ss.handle, { backgroundColor: proColors ? proColors.border : isDark ? '#4a3020' : '#d0d0d0' }]} />

          {/* Edit Profile */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => { onClose(); router.push('/edit-profile'); }}>
            <View style={ss.iconWrap}>
              <FontAwesome name="user-o" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Edit Profile</Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Profile Theme — free users see the picker with locked themes */}
          {proLoaded && (
            <>
              <Pressable
                style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
                onPress={() => { onClose(); router.push('/profile-theme'); }}>
                <View style={ss.iconWrap}>
                  <Ionicons name="color-palette-outline" size={17} color={accentColor} />
                </View>
                <Text style={[ss.rowLabel, { color: labelColor }]}>Profile Theme</Text>
                {isPro
                  ? <FontAwesome name="chevron-right" size={13} color={segTextColor} />
                  : <View style={[ss.proBadgeInline, { backgroundColor: accentColor }]}><Text style={ss.proBadgeText}>PRO</Text></View>
                }
              </Pressable>
            </>
          )}

          {/* Privacy */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => { onClose(); router.push('/privacy-settings'); }}>
            <View style={ss.iconWrap}>
              <FontAwesome name="lock" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Privacy</Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Notifications */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => { onClose(); router.push('/notification-settings'); }}>
            <View style={ss.iconWrap}>
              <FontAwesome name="bell-o" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Notifications</Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Listend Pro / Subscription */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => {
              onClose();
              if (isPro) {
                setTimeout(() => router.push('/pro-settings'), 300);
              } else {
                setTimeout(() => showPaywall('settings'), 300);
              }
            }}>
            <View style={ss.iconWrap}>
              <FontAwesome name={isPro ? 'star' : 'star-o'} size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>
              {isPro ? 'Listend Pro' : 'Upgrade to Pro'}
            </Text>
            {isPro
              ? <View style={[ss.proBadgeInline, { backgroundColor: accentColor }]}><Text style={ss.proBadgeText}>PRO</Text></View>
              : <FontAwesome name="chevron-right" size={13} color={segTextColor} />
            }
          </Pressable>

          {/* Help & Feedback */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => Linking.openURL('https://listend.uk/feedback')}>
            <View style={ss.iconWrap}>
              <FontAwesome name="question-circle-o" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Help &amp; Feedback</Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Suggest an Album — for records missing from the catalog (licensing) */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => Linking.openURL('https://listend.uk/suggest')}>
            <View style={ss.iconWrap}>
              <FontAwesome name="music" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Suggest an Album</Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Rate Us */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => {
              const url = Platform.OS === 'ios'
                ? 'https://apps.apple.com/app/id6768100093?action=write-review'
                : 'market://details?id=com.houman.listend';
              Linking.openURL(url);
            }}>
            <View style={ss.iconWrap}>
              <FontAwesome name="star-o" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>
              {Platform.OS === 'ios' ? 'Rate Us on the App Store' : 'Rate Us on Google Play'}
            </Text>
            <FontAwesome name="chevron-right" size={13} color={segTextColor} />
          </Pressable>

          {/* Dark Mode */}
          <View style={ss.row}>
            <View style={ss.iconWrap}>
              <FontAwesome name="moon-o" size={16} color={accentColor} />
            </View>
            <Text style={[ss.rowLabel, { color: labelColor }]}>Dark Mode</Text>
            <View style={[ss.segmented, { backgroundColor: segBg }]}>
              {THEME_OPTIONS.map(opt => (
                <Pressable
                  key={opt.value}
                  style={[ss.segment, preference === opt.value && [ss.segmentActive, { backgroundColor: accentColor }]]}
                  onPress={() => setPreference(opt.value)}>
                  <Text style={[ss.segmentText, { color: segTextColor }, preference === opt.value && ss.segmentTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Sign Out */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={handleSignOut}>
            <View style={ss.iconWrap}>
              <FontAwesome name="sign-out" size={16} color="#FF4444" />
            </View>
            <Text style={[ss.rowLabel, ss.signOutLabel]}>Sign Out</Text>
          </Pressable>

          {/* Delete Account */}
          <Pressable
            style={({ pressed }) => [ss.row, { opacity: pressed ? 0.6 : 1 }]}
            onPress={handleDeleteAccount}>
            <View style={ss.iconWrap}>
              <FontAwesome name="trash-o" size={16} color="#FF4444" />
            </View>
            <Text style={[ss.rowLabel, ss.signOutLabel]}>Delete Account</Text>
          </Pressable>

          {/* About */}
          <View style={ss.about}>
            <ExpoImage
              source={require('../../assets/images/apple-music-logo.png')}
              style={ss.amLogo}
              contentFit="contain"
            />
            <Text style={[ss.aboutText, { color: segTextColor }]}>Music data provided by Apple Music</Text>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}

const ss = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    backgroundColor: '#161616',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  handle: {
    width: 36, height: 4, borderRadius: 2,
    backgroundColor: '#4a3020',
    alignSelf: 'center',
    marginTop: 10, marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 15,
    gap: 14,
  },
  iconWrap: { width: 24, alignItems: 'center' },
  rowLabel: { flex: 1, color: TEXT, fontSize: 16, fontWeight: '600' },
  signOutLabel: { color: '#FF4444' },
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#2a1e14',
    borderRadius: 8,
    overflow: 'hidden',
  },
  segment: {
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  segmentActive: {
    backgroundColor: '#D4A017',
    borderRadius: 7,
  },
  segmentText: {
    fontSize: 13,
    color: '#6B4C35',
    fontWeight: '500',
  },
  segmentTextActive: {
    color: '#0F0A07',
    fontWeight: '600',
  },
  about: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 18,
    marginBottom: 4,
    paddingHorizontal: 20,
  },
  amLogo: { width: 18, height: 18, borderRadius: 4 },
  aboutText: { color: '#5a4535', fontSize: 12 },
  proBadgeInline: {
    backgroundColor: '#D4A017',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  proBadgeText: {
    color: '#0F0A07',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
});


// ─── Screen ───────────────────────────────────────────────────────────────────

export default function ListendScreen() {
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
  const { topAlbums, topSongs, topArtists, removeTopAlbum, removeTopSong, removeTopArtist, reorderTopAlbums, reorderTopSongs, reorderTopArtists, loggedAlbums, wantToListen, isRemoteLoaded } = useAlbums();
  const [ratingModalVisible, setRatingModalVisible] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);
  const [top5EditMode, setTop5EditMode] = useState(false);
  // Home's "Start your Top 5" card lands here with a fresh editTop5 value: open
  // the editor and bring it to the top of the screen.
  const { editTop5 } = useLocalSearchParams<{ editTop5?: string }>();
  const scrollRef     = useRef<ScrollView>(null);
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
  const [refreshing,         setRefreshing]         = useState(false);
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

  const onRefresh = useCallback(async () => {
    if (!user) return;
    setRefreshing(true);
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
      setRefreshing(false);
    }
  }, [user]);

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
  const hero = useMemo(() => accentHero(colors), [colors.tint, colors.background, colors.text]);
  const headerIconColor = hero.text;
  const headerBtnStyle = { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' } as const;
  const headerDotStyle = {
    position: 'absolute', top: 3, right: 3,
    width: 11, height: 11, borderRadius: 6,
    backgroundColor: hero.text, borderWidth: 2, borderColor: hero.bg,
  } as const;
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
        // sit on an even rhythm; dots anchor to the box, not the glyph.
        <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 8 }}>
          {/* Share profile (QR card + share sheet) — each platform's own share glyph */}
          <Pressable onPress={openShareProfile} hitSlop={6} style={headerBtnStyle}>
            <Ionicons name={Platform.OS === 'ios' ? 'share-outline' : 'share-social-outline'} size={21} color={headerIconColor} />
          </Pressable>
          {/* DMs icon with unread badge */}
          <Pressable onPress={() => router.push('/dms')} hitSlop={6} style={headerBtnStyle}>
            <FontAwesome name="paper-plane-o" size={18} color={headerIconColor} />
            {unreadDMCount > 0 && <View style={headerDotStyle} />}
          </Pressable>
          {/* Bell icon with unread badge */}
          <Pressable onPress={() => router.push('/notifications')} hitSlop={6} style={headerBtnStyle}>
            <FontAwesome name="bell-o" size={20} color={headerIconColor} />
            {unreadCount > 0 && <View style={headerDotStyle} />}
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
      ref={scrollRef}
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={hero.text} colors={[colors.tint]} />
      }>

      <CoverStatusBar cover={hero} />
      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[s.heroOverscroll, { backgroundColor: hero.bg }]} />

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

      {/* Top 5 Albums */}
      <View
        style={s.section}
        onLayout={e => { top5Y.current = e.nativeEvent.layout.y; revealTop5(); }}>
        <View style={s.sectionHeader}>
          <Text style={[s.sectionTitle, { color: colors.text }]}>My Top 5 Albums</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
            {!top5EditMode && top5ModesFor({ albums: topAlbums, artists: topArtists, songs: topSongs }).length > 0 && (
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
            <Pressable
              onPress={() => setTop5EditMode(v => !v)}
              style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
              <Text style={[s.editLabel, { color: editColor }]}>{top5EditMode ? 'Done' : 'Edit'}</Text>
            </Pressable>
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
        <DraggableFavRow
          colors={colors}
          items={topAlbums.map(a => a ? { artworkUrl: a.artworkUrl, title: a.title } : null)}
          editMode={top5EditMode}
          onReorder={(from, to) => {
            const next = [...topAlbums];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            reorderTopAlbums(next);
          }}
          onRemove={i => { const a = topAlbums[i]; if (a) removeTopAlbum(a.id); }}
          onSlotPress={i => {
            const a = topAlbums[i];
            if (top5EditMode) {
              if (!a) router.push({ pathname: '/pick-item', params: { type: 'album', slotIndex: String(i) } });
            } else {
              if (a) {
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
        <View style={s.sectionHeader}>
          <Text style={[s.sectionTitle, { color: colors.text }]}>My Top 5 Artists</Text>
          <Pressable
            onPress={() => setTop5EditMode(v => !v)}
            hitSlop={8}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Text style={[s.editLabel, { color: editColor }]}>{top5EditMode ? 'Done' : 'Edit'}</Text>
          </Pressable>
        </View>
        <DraggableFavRow
          colors={colors}
          circular
          items={topArtists.map(a => a ? { artworkUrl: a.artworkUrl, title: a.name } : null)}
          editMode={top5EditMode}
          onReorder={(from, to) => {
            const next = [...topArtists];
            const [moved] = next.splice(from, 1);
            next.splice(to, 0, moved);
            reorderTopArtists(next);
          }}
          onRemove={i => { const a = topArtists[i]; if (a) removeTopArtist(a.id); }}
          onSlotPress={i => {
            const artist = topArtists[i];
            if (top5EditMode) {
              if (!artist) router.push({ pathname: '/pick-item', params: { type: 'artist', slotIndex: String(i) } });
            } else {
              if (artist) router.push({ pathname: '/artist-detail', params: { id: artist.id, name: artist.name, artworkUrl: artist.artworkUrl } });
            }
          }}
        />
      </View>

      {/* Top 5 Songs */}
      <View style={s.section}>
        <View style={s.sectionHeader}>
          <Text style={[s.sectionTitle, { color: colors.text }]}>My Top 5 Songs</Text>
          <Pressable
            onPress={() => setTop5EditMode(v => !v)}
            hitSlop={8}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
            <Text style={[s.editLabel, { color: editColor }]}>{top5EditMode ? 'Done' : 'Edit'}</Text>
          </Pressable>
        </View>
        {/* Songs read as a pressable list; the cover row only appears for editing */}
        {!top5EditMode ? (
          <TopSongsCredits
            songs={topSongs}
            colors={colors}
            onSongPress={i => {
              const song = topSongs[i];
              if (song) openTopSong(song);
            }}
            onAddPress={() => {
              // Land back in edit mode so the other four slots are ready to fill
              setTop5EditMode(true);
              router.push({ pathname: '/pick-item', params: { type: 'song', slotIndex: '0' } });
            }}
          />
        ) : (
          <DraggableFavRow
            colors={colors}
            items={topSongs.map(s => s ? { artworkUrl: s.artworkUrl, title: s.title } : null)}
            editMode={top5EditMode}
            onReorder={(from, to) => {
              const next = [...topSongs];
              const [moved] = next.splice(from, 1);
              next.splice(to, 0, moved);
              reorderTopSongs(next);
            }}
            onRemove={i => { const s = topSongs[i]; if (s) removeTopSong(s.id); }}
            onSlotPress={i => {
              const song = topSongs[i];
              if (top5EditMode) {
                if (!song) router.push({ pathname: '/pick-item', params: { type: 'song', slotIndex: String(i) } });
              } else {
                if (song) openTopSong(song);
              }
            }}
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
        <ProfileNavButton colors={colors} icon="paper-plane-o" label="DMs" badge={unreadDMCount} onPress={() => router.push('/dms')} />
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
  editLabel: { fontSize: 14, fontWeight: '700' },

  favRow: { flexDirection: 'row', gap: FAV_GAP },
  favSlot: {
    width: FAV_SLOT_SIZE,
    height: FAV_SLOT_SIZE,
    borderRadius: 3,
    overflow: 'hidden',
  },
  favEmpty: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  favInitialBg: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  favInitial: { color: '#6B4C35', fontSize: 16, fontWeight: '700' },
  favEmptyEdit: {
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
  },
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

