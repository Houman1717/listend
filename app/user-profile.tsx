import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Dimensions,
  Modal,
  SafeAreaView,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { PullRecord, pullControl, usePullRefresh } from '@/components/PullRefresh';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { SongReviewCard } from '@/components/SongReviewCard';
import { SONG_REVIEW_COLUMNS, rowToSongReview, songKey, applySongReListens, fetchUserSongReListens, type SongReview } from '@/lib/songReviews';
import { poolLoggedIds } from '@/context/FlipContext';
import { countOrNull, displayCount, fetchAllRows } from '@/lib/supabaseQuery';
import { openSongPage } from '@/lib/openSong';
import Colors, { type ColorsShape } from '@/constants/Colors';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { RatingBreakdownSheet, type RatedAlbum } from '@/components/RatingBreakdownSheet';
import { handleText, nameOrHandle } from '@/lib/userHandle';
import { reportContent } from '@/lib/reports';
import { ProBadge } from '@/components/ProBadge';
import { ProfilePhoto } from '@/components/ProfilePhoto';
import { ProRing } from '@/components/ProRing';
import { ProfileNavButton, ProfileNavGrid } from '@/components/ProfileNavGrid';
import { CoverStatusBar } from '@/components/CoverStatusBar';
import { accentHero } from '@/lib/coverColor';
import { ProfileStreakCoin } from '@/components/ProfileStreakCoin';
import { ProAttributionSheet } from '@/components/ProAttributionSheet';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { TOP5_LEAD, top5Frame, top5Size } from '@/lib/top5Layout';
import TopSongsCredits from '@/components/TopSongsCredits';
import { LoggedAlbum } from '@/context/AlbumsContext';
import { fetchFriendActivityBell, setFriendActivityBell, bellIsOn, BELL_OFF, type BellPrefs } from '@/lib/friendActivity';
import { FriendActivityMenu } from '@/components/FriendActivityMenu';
import { useHeaderHeight } from '@react-navigation/elements';
import { useAppColors } from '@/hooks/useAppColors';
import { closeKeyboardOnTap, listTaps } from '@/lib/keyboard';

// ─── Constants ────────────────────────────────────────────────────────────────

const API_URL     = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
const ACCENT      = '#D4A017';
const AVATAR_SIZE = 92;
// Upper bound for paging a user's library (20 × 1000 rows), same as My Listend.
const MAX_LIBRARY_PAGES = 20;

const FAV_GAP      = 3;
const FAV_SLOTS    = 5;
const FAV_SLOT_SIZE = Math.floor(
  (Dimensions.get('window').width - 40 - FAV_GAP * (FAV_SLOTS - 1)) / FAV_SLOTS
);

// ─── Types ────────────────────────────────────────────────────────────────────

type ColorsType = ColorsShape;

type FavAlbum  = { id: string; title: string; artist: string; artworkUrl: string; year?: number };
type FavSong   = { id: string; title: string; artist: string; artworkUrl: string; releaseDate?: string };
type FavArtist = { id: string; name: string; artworkUrl: string };

type Profile = {
  id: string;
  display_name: string | null;
  username: string | null;
  bio: string | null;
  avatar_url: string | null;
  is_private: boolean;
  allow_dms: boolean;
  is_pro: boolean;
  pro_theme: string | null;
  top_albums:  FavAlbum[];
  top_songs:   FavSong[];
  top_artists: FavArtist[];
};

// ─── JSONB normalisers ────────────────────────────────────────────────────────

function normaliseTopAlbums(raw: any): FavAlbum[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(Boolean).map((item: any) => ({
    id:         String(item.id         ?? ''),
    title:      String(item.title      ?? ''),
    artist:     String(item.artist     ?? ''),
    artworkUrl: item.artworkUrl || item.artwork_url || '',
  }));
}

function normaliseTopSongs(raw: any): FavSong[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(Boolean).map((item: any) => ({
    id:         String(item.id         ?? ''),
    title:      String(item.title      ?? ''),
    artist:     String(item.artist     ?? ''),
    artworkUrl: item.artworkUrl || item.artwork_url || '',
  }));
}

function normaliseTopArtists(raw: any): FavArtist[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(Boolean).map((item: any) => ({
    id:         String(item.id         ?? ''),
    name:       String(item.name ?? item.title ?? ''),
    artworkUrl: item.artworkUrl || item.artwork_url || '',
  }));
}

// ─── Read-only fav slot ───────────────────────────────────────────────────────

function FavSlotReadOnly({
  item,
  circular = false,
  onPress,
  leadIndex,
  colors: colorsProp,
}: {
  item?: { artworkUrl?: string; title: string };
  circular?: boolean;
  onPress?: () => void;
  /** Its spot, 0 to 4, when the row is laid out with number 1 big. */
  leadIndex?: number;
  colors?: ColorsShape;
}) {
  const systemC     = useAppColors();
  const colors      = colorsProp ?? systemC;
  const lead        = leadIndex !== undefined;
  const size        = lead ? top5Size(leadIndex) : FAV_SLOT_SIZE;
  const radius      = circular ? size / 2 : lead ? 6 : 3;

  let inner: React.ReactNode;
  if (item?.artworkUrl) {
    inner = (
      <View style={[s.favSlot, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
        <ExpoImage
          source={{ uri: item.artworkUrl }}
          style={{ width: size, height: size, borderRadius: radius }}
          contentFit="cover"
          cachePolicy="disk"
        />
      </View>
    );
  } else if (item) {
    inner = (
      <View style={[s.favSlot, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
        <View style={[s.favInitialBg, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
          <Text style={[s.favInitial, { color: colors.subtext }]}>{item.title.charAt(0)}</Text>
        </View>
      </View>
    );
  } else {
    inner = <View style={[s.favSlot, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]} />;
  }

  return (
    <View style={lead && top5Frame(leadIndex)}>
      {onPress
        ? <Pressable style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })} onPress={onPress}>{inner}</Pressable>
        : inner}
    </View>
  );
}

// ─── Edit fav slot ────────────────────────────────────────────────────────────

function FavSlotEdit({
  item,
  circular = false,
  onPress,
  leadIndex,
}: {
  item?: { artworkUrl?: string; title: string };
  circular?: boolean;
  onPress: () => void;
  /** Its spot, 0 to 4, when the row is laid out with number 1 big. */
  leadIndex?: number;
}) {
  const colors      = useAppColors();
  const lead        = leadIndex !== undefined;
  const size        = lead ? top5Size(leadIndex) : FAV_SLOT_SIZE;
  const radius      = circular ? size / 2 : lead ? 6 : 3;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [lead && top5Frame(leadIndex), { opacity: pressed ? 0.65 : 1 }]}>
      {item?.artworkUrl ? (
        <View style={[s.favSlot, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
          <ExpoImage
            source={{ uri: item.artworkUrl }}
            style={{ width: size, height: size, borderRadius: radius }}
            contentFit="cover"
            cachePolicy="disk"
          />
          <View style={[s.favEditOverlay, { borderRadius: radius }]}>
            <FontAwesome name="pencil" size={10} color="#fff" />
          </View>
        </View>
      ) : item ? (
        <View style={[s.favSlot, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
          <View style={[s.favInitialBg, { width: size, height: size, borderRadius: radius, backgroundColor: colors.surface }]}>
            <Text style={[s.favInitial, { color: colors.subtext }]}>{item.title.charAt(0)}</Text>
          </View>
          <View style={[s.favEditOverlay, { borderRadius: radius }]}>
            <FontAwesome name="pencil" size={10} color="#fff" />
          </View>
        </View>
      ) : (
        <View style={[s.favSlot, { width: size, height: size,
          borderRadius: radius,
          borderWidth: 1.5,
          borderColor: colors.border,
          borderStyle: 'dashed',
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: 'transparent',
        }]}>
          <FontAwesome name="plus" size={14} color={colors.subtext} />
        </View>
      )}
    </Pressable>
  );
}

// ─── Slot picker modal ────────────────────────────────────────────────────────

function SlotPickerModal({
  visible,
  type,
  onSelect,
  onClose,
}: {
  visible: boolean;
  type: 'album' | 'song' | 'artist';
  onSelect: (item: FavAlbum | FavSong | FavArtist) => void;
  onClose: () => void;
}) {
  const colors      = useAppColors();

  const [query,     setQuery]     = useState('');
  const [results,   setResults]   = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!visible) { setQuery(''); setResults([]); }
  }, [visible]);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const apiType = type === 'song' ? 'track' : type;
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`${API_URL}/search?q=${encodeURIComponent(query.trim())}&type=${apiType}&typing=1`);
        if (res.ok) setResults(await res.json());
      } catch { } finally {
        setSearching(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [query, type]);

  function handleSelect(raw: any) {
    let item: FavAlbum | FavSong | FavArtist;
    if (type === 'artist') {
      item = { id: raw.id, name: raw.name ?? raw.title ?? '', artworkUrl: raw.artworkUrl ?? '' };
    } else {
      item = { id: raw.id, title: raw.title ?? '', artist: raw.artist ?? '', artworkUrl: raw.artworkUrl ?? '' };
    }
    onSelect(item);
    onClose();
  }

  const placeholder = type === 'artist' ? 'Search artists…' : type === 'song' ? 'Search songs…' : 'Search albums…';
  const modalTitle  = type === 'artist' ? 'Choose Artist'  : type === 'song' ? 'Choose Song'    : 'Choose Album';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        {...closeKeyboardOnTap}
        style={[{ flex: 1 }, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* Header */}
          <View style={[sp.header, { borderBottomColor: colors.border }]}>
            <Pressable onPress={onClose} hitSlop={12}>
              <FontAwesome name="times" size={18} color={colors.subtext} />
            </Pressable>
            <Text style={[sp.title, { color: colors.text }]}>{modalTitle}</Text>
            <View style={{ width: 18 }} />
          </View>

          {/* Search bar */}
          <View style={[sp.searchBar, { backgroundColor: colors.surface }]}>
            <FontAwesome name="search" size={13} color={colors.subtext} />
            <TextInput
              style={[sp.searchInput, { color: colors.text }]}
              value={query}
              onChangeText={setQuery}
              placeholder={placeholder}
              placeholderTextColor={colors.subtext}
              autoFocus
              clearButtonMode="while-editing"
              returnKeyType="search"
            />
          </View>

          {/* Results */}
          {searching ? (
            <ActivityIndicator color={colors.tint} style={{ marginTop: 32 }} />
          ) : (
            <FlatList
              data={results}
              keyExtractor={(_, i) => String(i)}
              contentContainerStyle={{ paddingBottom: 40 }}
              keyboardShouldPersistTaps={listTaps(query)}
              keyboardDismissMode="on-drag"
              renderItem={({ item }) => {
                const title    = type === 'artist' ? (item.name ?? '') : (item.title ?? '');
                const sub      = type === 'artist' ? (item.genre ?? '') : (item.artist ?? '');
                const artwork  = item.artworkUrl ?? '';
                const circular = type === 'artist';
                return (
                  <Pressable
                    style={({ pressed }) => [sp.resultRow, { opacity: pressed ? 0.6 : 1 }]}
                    onPress={() => handleSelect(item)}>
                    {artwork ? (
                      <ExpoImage
                        source={{ uri: artwork }}
                        style={[sp.resultArt, circular && { borderRadius: 22 }, { backgroundColor: colors.surface }]}
                        contentFit="cover"
                        cachePolicy="disk"
                      />
                    ) : (
                      <View style={[sp.resultArt, { backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center' }, circular && { borderRadius: 22 }]}>
                        <Text style={{ color: colors.subtext, fontSize: 14 }}>{title.charAt(0)}</Text>
                      </View>
                    )}
                    <View style={sp.resultText}>
                      <Text style={[sp.resultTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
                      {sub ? <Text style={[sp.resultSub, { color: colors.subtext }]} numberOfLines={1}>{sub}</Text> : null}
                    </View>
                  </Pressable>
                );
              }}
            />
          )}

        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ─── Nav row ──────────────────────────────────────────────────────────────────

// ─── Screen ───────────────────────────────────────────────────────────────────

export default function UserProfileScreen() {
  const systemColors = useAppColors();

  const { userId }     = useLocalSearchParams<{ userId: string }>();
  const viewedUserId   = userId;
  const { user }       = useAuth();
  const navigation     = useNavigation();
  const router         = useRouter();
  const headerHeight   = useHeaderHeight();

  const isOwnProfile = !!user?.id && user.id === viewedUserId;
  const showsTop5 = (list: unknown[]) => isOwnProfile || list.some(Boolean);

  // A Top 5 song this person has rated opens their review card (like their
  // albums do); one they haven't goes straight to its Song page.
  const [cardSong, setCardSong] = useState<SongReview | null>(null);
  async function openTopSong(song: { id: string; title: string; artist: string; artworkUrl: string; releaseDate?: string }) {
    if (viewedUserId) {
      // Any version of the song (single vs album track) counts.
      const { data } = await supabase
        .from('song_reviews')
        .select(SONG_REVIEW_COLUMNS)
        .eq('user_id', viewedUserId)
        .eq('song_key', songKey(song.title, song.artist))
        .order('listened_at', { ascending: false })
        .limit(1);
      if (data?.[0]) {
        // Show their current take if they've re-listened to it.
        const key = songKey(song.title, song.artist);
        const rls = await fetchUserSongReListens(viewedUserId, [key]);
        setCardSong(applySongReListens([rowToSongReview(data[0])], rls ?? [])[0]);
        return;
      }
    }
    openSongPage(router, { id: song.id, title: song.title, artist: song.artist, artworkUrl: song.artworkUrl, releaseDate: song.releaseDate });
  }

  const [profile,        setProfile]        = useState<Profile | null>(null);
  const [loading,        setLoading]        = useState(true);

  // Viewer's own Pro state — drives whether the gold tick is an upsell or just a badge
  const { isPro: viewerIsPro, proLoaded, showPaywall } = usePro();
  const [proSheetVisible, setProSheetVisible] = useState(false);

  // Apply the viewed user's pro theme if they have one (default theme respects system light/dark)
  const colors = (profile?.is_pro && profile.pro_theme && profile.pro_theme !== 'default')
    ? themeToColors(getProTheme(profile.pro_theme))
    : systemColors;

  const [top5EditMode,    setTop5EditMode]    = useState(false);
  const [isSaving,        setIsSaving]        = useState(false);
  const [draftTopAlbums,  setDraftTopAlbums]  = useState<FavAlbum[]>([]);
  const [draftTopSongs,   setDraftTopSongs]   = useState<FavSong[]>([]);
  const [draftTopArtists, setDraftTopArtists] = useState<FavArtist[]>([]);
  const [slotPicker, setSlotPicker] = useState<{ type: 'album' | 'song' | 'artist'; index: number } | null>(null);

  const [isFollowing,    setIsFollowing]    = useState(false);
  // Pending follow request to a private account — the follow only exists once
  // they accept, so the private wall stays up until then.
  const [isRequested,    setIsRequested]    = useState(false);
  const [isMutual,       setIsMutual]       = useState(false);
  const [followLoading,  setFollowLoading]  = useState(false);
  // Bell = push me when they log/rate/review, per the menu's options.
  // null = unknown (not following / load failed), bell hidden.
  const [bellPrefs,      setBellPrefs]      = useState<BellPrefs | null>(null);
  const [bellSaving,     setBellSaving]     = useState(false);
  const [bellMenuOpen,   setBellMenuOpen]   = useState(false);
  // null = unknown (never loaded / load failed) → rendered as "—", never as 0.
  const [followersCount, setFollowersCount] = useState<number | null>(null);
  const [followingCount, setFollowingCount] = useState<number | null>(null);

  const [isBlockedByMe,   setIsBlockedByMe]   = useState(false);
  const [isBlockedByThem, setIsBlockedByThem] = useState(false);
  const [blockLoading,    setBlockLoading]    = useState(false);

  const [albumCount,    setAlbumCount]    = useState(0);
  const [thisYearCount, setThisYearCount] = useState(0);
  const [avgRating,     setAvgRating]     = useState('—');
  const [ratedAlbums,   setRatedAlbums]   = useState<RatedAlbum[]>([]);
  const [relistenLatest, setRelistenLatest] = useState<Map<string, { rating?: number; review?: string }>>(new Map());
  const [reviewCount,   setReviewCount]   = useState(0);
  const [wantCount,     setWantCount]     = useState<number | null>(null);
  const [songCount,     setSongCount]     = useState<number | null>(null);
  const [flipCount,     setFlipCount]     = useState<number | null>(null);
  const [loadError,     setLoadError]     = useState(false);
  const [reloadKey,     setReloadKey]     = useState(0);
  const [ratingModalVisible, setRatingModalVisible] = useState(false);
  const [userAlbums, setUserAlbums] = useState<any[]>([]);
  const [selectedTopAlbum, setSelectedTopAlbum] = useState<LoggedAlbum | null>(null);

  const reload = useRef<() => Promise<void>>(async () => {});
  const pull = usePullRefresh(() => reload.current());

  // ── Load all data ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!userId) return;

    const currentUserId = user?.id ?? null;

    // Quiet: a pull to refresh, with the page still up and staying up if it fails.
    async function load(quiet = false) {
      if (!quiet) { setLoading(true); setLoadError(false); }
      try {
        const { data: prof, error: profErr } = await supabase
          .from('profiles')
          .select('id, display_name, username, bio, avatar_url, is_private, allow_dms, is_pro, pro_theme')
          .eq('id', viewedUserId)
          .maybeSingle();

        // A failed fetch is NOT "user not found" — surface it as a retryable
        // error instead of leaving the screen on a dead spinner.
        if (profErr) {
          console.error('[UserProfile] profile fetch error:', profErr);
          if (!quiet) setLoadError(true);
          return;
        }
        if (prof) {
          const { data: favData, error: favErr } = await supabase
            .from('profiles')
            .select('top_albums, top_songs, top_artists')
            .eq('id', viewedUserId)
            .maybeSingle();
          if (quiet && favErr) return;

          setProfile({
            ...prof,
            is_private: prof.is_private ?? false,
            allow_dms:  prof.allow_dms  ?? true,
            is_pro:     prof.is_pro     ?? false,
            pro_theme:  prof.pro_theme  ?? null,
            top_albums:  normaliseTopAlbums(favData?.top_albums),
            top_songs:   normaliseTopSongs(favData?.top_songs),
            top_artists: normaliseTopArtists(favData?.top_artists),
          });
          navigation.setOptions({ title: nameOrHandle(prof.display_name, prof.username, viewedUserId, 'Profile') });
        }

        const [followersRes, followingRes] =
          await Promise.all([
            supabase.from('follows').select('*', { count: 'exact', head: true }).eq('following_id', viewedUserId),
            supabase.from('follows').select('*', { count: 'exact', head: true }).eq('follower_id', viewedUserId),
          ]);
        // countOrNull, not `?? 0` — a failed count must stay unknown ("—")
        // rather than claiming this user has no followers.
        const followers = countOrNull(followersRes);
        const following = countOrNull(followingRes);
        if (followers != null) setFollowersCount(followers);
        if (following != null) setFollowingCount(following);

        if (currentUserId) {
          const { data: outgoing, error: outErr } = await supabase
            .from('follows')
            .select('id')
            .match({ follower_id: currentUserId, following_id: viewedUserId })
            .single();
          // PGRST116 is "no such row"; anything else is a failed read, not an unfollow.
          if (quiet && outErr && outErr.code !== 'PGRST116') return;
          const currentFollowsViewed = !!outgoing && !outErr;
          setIsFollowing(currentFollowsViewed);
          if (!quiet) setBellPrefs(null);
          // Not awaited — the bell is a small extra, it shouldn't hold up the profile.
          if (currentFollowsViewed) fetchFriendActivityBell(currentUserId, viewedUserId).then(setBellPrefs);

          if (currentFollowsViewed) {
            setIsRequested(false);
          } else {
            const { data: request } = await supabase
              .from('follow_requests')
              .select('id')
              .match({ requester_id: currentUserId, target_id: viewedUserId })
              .maybeSingle();
            setIsRequested(!!request);
          }

          const { data: incoming, error: inErr } = await supabase
            .from('follows')
            .select('id')
            .match({ follower_id: viewedUserId, following_id: currentUserId })
            .single();
          const viewedFollowsCurrent = !!incoming && !inErr;
          setIsMutual(currentFollowsViewed && viewedFollowsCurrent);

          // Block status — both directions
          const [{ data: blockedByMe }, { data: blockedByThem }] = await Promise.all([
            supabase.from('blocked_users').select('blocker_id').match({ blocker_id: currentUserId, blocked_id: viewedUserId }).maybeSingle(),
            supabase.from('blocked_users').select('blocker_id').match({ blocker_id: viewedUserId, blocked_id: currentUserId }).maybeSingle(),
          ]);
          setIsBlockedByMe(!!blockedByMe);
          setIsBlockedByThem(!!blockedByThem);
        }

        // Paged — a single select is capped at 1000 rows by PostgREST, which
        // froze heavy accounts' Albums / This Year stats at exactly 1000.
        const [userAlbums, relistenRows] = await Promise.all([
          fetchAllRows<any>((from, to) => supabase
            .from('user_albums')
            .select('spotify_id, title, artist, artwork_url, rating, review, year, listened_at, is_relistened')
            .eq('user_id', viewedUserId)
            .not('listened_at', 'is', null)
            .order('listened_at', { ascending: false })
            .range(from, to), MAX_LIBRARY_PAGES),
          fetchAllRows<any>((from, to) => supabase
            .from('re_listens')
            .select('spotify_id, rating, review, listened_at')
            .eq('user_id', viewedUserId)
            .order('listened_at', { ascending: true })
            .range(from, to), MAX_LIBRARY_PAGES),
        ]);

        if (userAlbums) {
          setUserAlbums(userAlbums);
          // Latest re-listen per album — its rating/review supersede the frozen
          // originals on user_albums, so stats reflect what the user thinks now.
          const latest = new Map<string, { rating?: number; review?: string }>();
          const relistenedIdsWithReview = new Set<string>();
          for (const r of (relistenRows ?? []) as any[]) {
            latest.set(r.spotify_id, { rating: r.rating ?? undefined, review: r.review ?? undefined });
            if (r.review) relistenedIdsWithReview.add(r.spotify_id);
          }
          setRelistenLatest(latest);
          const ratingOf = (a: any) => latest.get(a.spotify_id)?.rating ?? a.rating ?? 0;
          const thisYear = new Date().getFullYear();
          const withRating = userAlbums.filter((a: any) => ratingOf(a) > 0);
          setAlbumCount(userAlbums.length);
          setThisYearCount(userAlbums.filter((a: any) => {
            const y = a.listened_at ? new Date(a.listened_at).getFullYear() : a.year;
            return y === thisYear;
          }).length);
          setReviewCount(userAlbums.filter((a: any) => !!a.review || (a.is_relistened && relistenedIdsWithReview.has(a.spotify_id))).length);
          if (withRating.length > 0) {
            const sum = withRating.reduce((acc: number, a: any) => acc + ratingOf(a), 0);
            setAvgRating((sum / withRating.length).toFixed(1));
            setRatedAlbums(withRating.map((a: any) => ({
              id: a.spotify_id, title: a.title, artist: a.artist, artworkUrl: a.artwork_url ?? undefined,
              year: a.year ?? undefined, rating: ratingOf(a), listenedAt: a.listened_at ?? undefined,
            })));
          }
        }

        const [wantRes, songsRes, flipsRes] = await Promise.all([
          supabase.from('want_to_listen').select('*', { count: 'exact', head: true }).eq('user_id', viewedUserId),
          // Same rows their Songs page lists (rated, reviewed or just listened).
          supabase.from('song_reviews').select('*', { count: 'exact', head: true }).eq('user_id', viewedUserId),
          // Rows, not a count: an album flipped twice is one album on their Flips page.
          supabase.from('flip_records').select('pool_id, status').eq('user_id', viewedUserId).not('pool_id', 'is', null),
        ]);
        const want  = countOrNull(wantRes);
        const songs = countOrNull(songsRes);
        if (want != null) setWantCount(want);
        if (songs != null) setSongCount(songs);
        if (flipsRes.data) {
          const heard = poolLoggedIds(userAlbums ?? []);
          setFlipCount(new Set(flipsRes.data.filter(f => f.status === 'logged' || heard.has(f.pool_id)).map(f => f.pool_id)).size);
        }

      } catch (e) {
        console.error('[UserProfile] unexpected load error:', e);
        if (!quiet) setLoadError(true);
      } finally {
        setLoading(false);
      }
    }

    reload.current = () => load(true);
    load();
    // `navigation` and `user` are object identities that change on unrelated
    // re-renders — depending on them re-ran this whole load in a loop, which
    // kept the screen pinned on its loading spinner. Depend on the ids only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, user?.id, reloadKey]);

  // The coloured top: gold, or their Pro theme's accent.
  const hero = accentHero(colors);
  const showsHero = !loading && !loadError && !!profile && !isBlockedByMe && !isBlockedByThem;
  const headerInk = showsHero ? hero.text : colors.text;

  // ── Sync header background to the viewed user's pro theme ────────────────────
  useEffect(() => {
    // Only once there's a coloured top under it — not on the loading, error,
    // not-found or blocked screens.
    navigation.setOptions({
      headerStyle: { backgroundColor: showsHero ? hero.bg : colors.background },
      headerTintColor: showsHero ? hero.text : colors.text,
      headerShadowVisible: false,
    });
  }, [showsHero, hero.bg, hero.text, colors.background, colors.text]);

  // ── Header 3-dot menu button ─────────────────────────────────────────────────
  useEffect(() => {
    if (isOwnProfile || !profile) return;
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {isFollowing && bellPrefs && (
            <Pressable
              onPress={() => setBellMenuOpen(true)}
              hitSlop={8}
              style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
              accessibilityRole="button"
              accessibilityLabel="Activity notifications">
              <FontAwesome name={bellIsOn(bellPrefs) ? 'bell' : 'bell-o'} size={18} color={headerInk} />
            </Pressable>
          )}
          <Pressable onPress={handleOptionsMenu} hitSlop={12} style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}>
            <FontAwesome name="ellipsis-v" size={18} color={headerInk} />
          </Pressable>
        </View>
      ),
    });
  }, [isOwnProfile, profile, isBlockedByMe, headerInk, isFollowing, bellPrefs]);

  // ── Follow / Unfollow ────────────────────────────────────────────────────────
  function handleFollow() {
    // One tap on Following is easy to do by accident.
    if (isFollowing) {
      Alert.alert(
        `Unfollow ${nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'this person')}?`,
        // Unfollowing a private account locks you out again until they re-approve.
        profile?.is_private ? "Their account is private. If you change your mind, you'll have to request to follow them again." : undefined,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Unfollow', style: 'destructive', onPress: () => toggleFollow() },
        ],
      );
      return;
    }
    toggleFollow();
  }

  async function toggleFollow() {
    const currentUserId = user?.id ?? null;
    if (!currentUserId || !viewedUserId || followLoading) return;
    if (currentUserId === viewedUserId) return;   // can't follow yourself
    setFollowLoading(true);

    if (isRequested) {
      const { error } = await supabase
        .from('follow_requests')
        .delete()
        .match({ requester_id: currentUserId, target_id: viewedUserId });
      if (!error) setIsRequested(false);
      else console.error('[UserProfile] cancel follow request error:', error);
    } else if (isFollowing) {
      const { error } = await supabase
        .from('follows')
        .delete()
        .match({ follower_id: currentUserId, following_id: viewedUserId });
      if (!error) {
        setIsFollowing(false);
        setIsMutual(false);
        setBellPrefs(null);   // the unfollow trigger removes the bell row too
        // n === null means the count never loaded — leave it unknown rather
        // than inventing a number from this one action.
        setFollowersCount(n => (n == null ? null : Math.max(0, n - 1)));
      } else {
        console.error('[UserProfile] unfollow error:', error);
      }
    } else {
      // follow_user decides server-side: private accounts get a pending
      // request, everyone else a follow. It sends the notification too.
      const { data: result, error } = await supabase.rpc('follow_user', { p_target: viewedUserId });
      if (error) {
        console.error('[UserProfile] follow error:', error);
      } else if (result === 'requested') {
        setIsRequested(true);
      } else {
        setIsFollowing(true);
        setBellPrefs(BELL_OFF);
        setFollowersCount(n => (n == null ? null : n + 1));
        const { data: incoming } = await supabase
          .from('follows')
          .select('id')
          .match({ follower_id: viewedUserId, following_id: currentUserId })
          .single();
        setIsMutual(!!incoming);
      }
    }

    setFollowLoading(false);
  }

  // ── Friend activity bell ─────────────────────────────────────────────────────
  async function updateBell(key: keyof BellPrefs, value: boolean) {
    const currentUserId = user?.id;
    if (!currentUserId || !viewedUserId || !bellPrefs || bellSaving) return;
    const prev = bellPrefs;
    const next = { ...prev, [key]: value };
    setBellPrefs(next);
    setBellSaving(true);
    if (!(await setFriendActivityBell(currentUserId, viewedUserId, next))) {
      setBellPrefs(prev);
      Alert.alert('Error', 'Could not update notifications. Please try again.');
    }
    setBellSaving(false);
  }

  // ── Block / Unblock ──────────────────────────────────────────────────────────
  function handleOptionsMenu() {
    const currentUserId = user?.id;
    if (!currentUserId || !viewedUserId) return;

    if (isBlockedByMe) {
      Alert.alert('Unblock User', `Unblock ${nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'this user')}?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Unblock', onPress: () => doUnblock(currentUserId) },
      ]);
    } else {
      Alert.alert(
        nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'User'),
        undefined,
        [
          { text: 'Report User', onPress: () => reportContent({ contentType: 'user', contentId: viewedUserId, reportedUser: viewedUserId, label: 'user' }) },
          { text: 'Block User', style: 'destructive', onPress: () => confirmBlock(currentUserId) },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
    }
  }

  function confirmBlock(currentUserId: string) {
    Alert.alert(
      'Block User',
      `Block ${nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'this user')}? They won't be able to see your profile or contact you.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => doBlock(currentUserId) },
      ]
    );
  }

  async function doBlock(currentUserId: string) {
    setBlockLoading(true);
    // Remove follow relationships in both directions
    await Promise.all([
      supabase.from('follows').delete().match({ follower_id: currentUserId, following_id: viewedUserId }),
      supabase.from('follows').delete().match({ follower_id: viewedUserId, following_id: currentUserId }),
      supabase.from('follow_requests').delete().match({ requester_id: currentUserId, target_id: viewedUserId }),
      supabase.from('follow_requests').delete().match({ requester_id: viewedUserId, target_id: currentUserId }),
    ]);
    const { error } = await supabase
      .from('blocked_users')
      .insert({ blocker_id: currentUserId, blocked_id: viewedUserId });
    if (!error) {
      setIsBlockedByMe(true);
      setIsFollowing(false);
      setBellPrefs(null);
      setIsRequested(false);
      setIsMutual(false);
    } else {
      console.error('[UserProfile] block error:', error);
      Alert.alert('Error', 'Could not block user. Please try again.');
    }
    setBlockLoading(false);
  }

  async function doUnblock(currentUserId: string) {
    setBlockLoading(true);
    const { error } = await supabase
      .from('blocked_users')
      .delete()
      .match({ blocker_id: currentUserId, blocked_id: viewedUserId });
    if (!error) {
      setIsBlockedByMe(false);
    } else {
      console.error('[UserProfile] unblock error:', error);
      Alert.alert('Error', 'Could not unblock user. Please try again.');
    }
    setBlockLoading(false);
  }

  // ── Top 5 edit ───────────────────────────────────────────────────────────────
  function handleEnterEditMode() {
    if (!profile) return;
    setDraftTopAlbums([...profile.top_albums]);
    setDraftTopSongs([...profile.top_songs]);
    setDraftTopArtists([...profile.top_artists]);
    setTop5EditMode(true);
  }

  async function handleSaveTop5() {
    if (!user?.id || !profile) return;
    setIsSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        top_albums:  draftTopAlbums,
        top_songs:   draftTopSongs,
        top_artists: draftTopArtists,
      })
      .eq('id', user.id);
    if (!error) {
      setProfile({ ...profile, top_albums: draftTopAlbums, top_songs: draftTopSongs, top_artists: draftTopArtists });
    } else {
      console.error('[UserProfile] top5 save error:', error.message);
    }
    setIsSaving(false);
    setTop5EditMode(false);
  }

  function handleSlotSelect(item: FavAlbum | FavSong | FavArtist) {
    if (!slotPicker) return;
    const { type, index } = slotPicker;
    if (type === 'album') {
      setDraftTopAlbums(prev => { const n = [...prev]; n[index] = item as FavAlbum; return n; });
    } else if (type === 'song') {
      setDraftTopSongs(prev => { const n = [...prev]; n[index] = item as FavSong; return n; });
    } else {
      setDraftTopArtists(prev => { const n = [...prev]; n[index] = item as FavArtist; return n; });
    }
  }

  // ── Loading / not found ──────────────────────────────────────────────────────
  if (loading) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={systemColors.tint} size="large" />
      </View>
    );
  }

  // Distinguish "we couldn't load it" from "no such user". Previously both fell
  // through to a bare spinner / "User not found", so during a backend outage
  // every profile looked permanently broken with no way to retry.
  if (loadError) {
    return (
      <View style={[s.center, { backgroundColor: colors.background, paddingHorizontal: 32 }]}>
        <FontAwesome name="exclamation-circle" size={32} color={colors.subtext} />
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: '600', marginTop: 16, textAlign: 'center' }}>
          Couldn't load this profile
        </Text>
        <Text style={{ color: colors.subtext, fontSize: 14, marginTop: 8, textAlign: 'center' }}>
          Check your connection and try again.
        </Text>
        <Pressable
          onPress={() => setReloadKey(k => k + 1)}
          style={{ marginTop: 20, paddingHorizontal: 24, paddingVertical: 12, borderRadius: 10, backgroundColor: systemColors.tint }}
        >
          <Text style={{ color: systemColors.onBadge, fontWeight: '700' }}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  if (!profile) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.subtext, fontSize: 15 }}>User not found.</Text>
      </View>
    );
  }

  const name    = nameOrHandle(profile.display_name, profile.username, viewedUserId, 'Listend user');
  const handle  = handleText(profile.username, viewedUserId);
  const initial = name.charAt(0).toUpperCase() || '?';

  // Blocked state — either direction
  const isBlocked = isBlockedByMe || isBlockedByThem;
  // Private account — viewer isn't following and isn't the owner
  const isPrivateWall = !isOwnProfile && !isBlocked && profile.is_private && !isFollowing;

  // ── Blocked wall ─────────────────────────────────────────────────────────────
  if (isBlocked) {
    return (
      <View style={[s.center, { backgroundColor: colors.background }]}>
        <FontAwesome name="ban" size={40} color={colors.subtext} style={{ opacity: 0.3, marginBottom: 16 }} />
        <Text style={[s.wallTitle, { color: colors.text }]}>
          {isBlockedByMe ? "You've blocked this user" : 'Content unavailable'}
        </Text>
        <Text style={[s.wallSub, { color: colors.subtext }]}>
          {isBlockedByMe
            ? 'Unblock them from Settings → Privacy → Blocked Users.'
            : 'This content is not available.'}
        </Text>
      </View>
    );
  }

  const navProTheme = profile?.is_pro ? (profile.pro_theme ?? 'default') : undefined;
  const openFlips = () => router.push({ pathname: '/my-flips', params: { userId: viewedUserId, name, ...(navProTheme && { proTheme: navProTheme }) } } as any);

  return (
    <>
    <ScrollView
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.content}
      refreshControl={pullControl(pull, colors.tint)}
      showsVerticalScrollIndicator={false}>

      <CoverStatusBar cover={hero} />
      {/* Carries the colour on when the page is pulled down past its top. */}
      <View style={[s.heroOverscroll, { backgroundColor: hero.bg }]} />
      <PullRecord refreshing={pull.refreshing} disc={hero.text} label={hero.bg} />

      {/* ── Profile body ───────────────────────────────────────────────────── */}
      <View style={[s.profileBody, s.profileBodyNoCover, { backgroundColor: hero.bg }]}>

        {/* Avatar */}
        <ProRing theme={profile.is_pro ? profile.pro_theme ?? 'default' : null} size={AVATAR_SIZE} on={hero.bg} gap={0} style={{ marginBottom: 12 }}>
          <ProfilePhoto uri={profile.avatar_url} name={name}>
            <View style={[
              s.avatarWrap,
              s.avatarWrapNoCover,
              { borderColor: profile.is_pro ? hero.bg : hero.text, backgroundColor: colors.border },
            ]}>
              {profile.avatar_url ? (
                <ExpoImage source={{ uri: profile.avatar_url }} style={s.avatarImg} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[s.avatarFallback, { backgroundColor: colors.border }]}>
                  <Text style={[s.avatarInitial, { color: colors.subtext }]}>{initial}</Text>
                </View>
              )}
            </View>
          </ProfilePhoto>
        </ProRing>

        {/* Name + Pro badge. For non-Pro viewers the tick is a tap target that
            explains itself — this is the only Pro entry point that rides on
            another user's purchase, so it stays subtle. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={[s.name, { color: hero.text }]}>{name}</Text>
          {profile.is_pro && (
            (viewerIsPro || !proLoaded)
              ? <ProBadge color={hero.text} />
              : (
                <Pressable
                  onPress={() => setProSheetVisible(true)}
                  hitSlop={10}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                  <ProBadge color={hero.text} />
                </Pressable>
              )
          )}
        </View>

        {/* Username */}
        {/* Username, with the Flip a Record streak coin while one is going */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
          {handle ? <Text style={[s.username, { color: hero.subtext, marginTop: 0 }]}>{handle}</Text> : null}
          {!isPrivateWall && !isBlocked && (
            <ProfileStreakCoin userId={viewedUserId} onOpenFlip={() => router.push('/flip-a-record' as any)} onSeeFlips={openFlips} name={name} isOwn={false} colors={colors} />
          )}
        </View>

        {/* Bio */}
        {profile.bio ? <Text style={[s.bio, { color: hero.subtext }]}>{profile.bio}</Text> : null}

        {/* Following / Followers */}
        <View style={s.socialRow}>
          <Pressable
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, flexDirection: 'row', alignItems: 'center' })}
            disabled={isPrivateWall}
            onPress={() => router.push({ pathname: '/followers-following', params: { userId: viewedUserId, type: 'following', ...(navProTheme && { proTheme: navProTheme }) } })}>
            <Text style={[s.socialCount, { color: hero.text }]}>{displayCount(followingCount)}</Text>
            <Text style={[s.socialLabel, { color: hero.subtext }]}> Following</Text>
          </Pressable>
          <Text style={[s.socialDot, { color: hero.subtext }]}> · </Text>
          <Pressable
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1, flexDirection: 'row', alignItems: 'center' })}
            disabled={isPrivateWall}
            onPress={() => router.push({ pathname: '/followers-following', params: { userId: viewedUserId, type: 'followers', ...(navProTheme && { proTheme: navProTheme }) } })}>
            <Text style={[s.socialCount, { color: hero.text }]}>{displayCount(followersCount)}</Text>
            <Text style={[s.socialLabel, { color: hero.subtext }]}> Followers</Text>
          </Pressable>
        </View>

        {/* Follow + Message buttons — never on your own profile (no self-follows) */}
        {!isOwnProfile && <View style={s.actionRow}>
          <Pressable
            style={({ pressed }) => [
              s.followBtn,
              // Their pro theme's accent (gold for everyone else), like Following/Message.
              { backgroundColor: hero.text },
              isFollowing && { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: hero.text },
              isRequested && { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: hero.subtext },
              isMutual && s.followBtnMutual,
              { opacity: pressed || followLoading ? 0.7 : 1 },
            ]}
            onPress={handleFollow}
            disabled={followLoading}>
            <Text style={[s.followBtnText, { color: hero.bg }, isFollowing && { color: hero.text }, isRequested && { color: hero.subtext }]}>
              {isFollowing ? 'Following' : isRequested ? 'Requested' : 'Follow'}
            </Text>
          </Pressable>

          {isMutual && profile.allow_dms && (
            <Pressable
              style={({ pressed }) => [s.messageBtn, { borderColor: hero.text, opacity: pressed ? 0.7 : 1 }]}
              onPress={() => router.push({ pathname: '/dm-conversation', params: { userId: viewedUserId } })}>
              <Text style={[s.messageBtnText, { color: hero.text }]}>Message</Text>
            </Pressable>
          )}
        </View>}

        {/* Private account wall — replaces stats + library */}
        {isPrivateWall && (
          <View style={s.privateWall}>
            <FontAwesome name="lock" size={32} color={colors.subtext} style={{ opacity: 0.35, marginBottom: 12 }} />
            <Text style={[s.wallTitle, { color: hero.text }]}>This account is private</Text>
            <Text style={[s.wallSub, { color: hero.subtext }]}>
              {isRequested
                ? "You'll see their library, reviews, and playlists once they accept your request."
                : 'Follow to see their library, reviews, and playlists.'}
            </Text>
          </View>
        )}

        {/* Stats */}
        {!isPrivateWall && (
          <View style={s.statsRow}>
            <Pressable
              style={({ pressed }) => [s.statBox, { opacity: pressed ? 0.7 : 1 }]}
              onPress={() => router.push({ pathname: '/my-listend', params: { userId: viewedUserId, username: profile?.username ?? '', ...(navProTheme && { proTheme: navProTheme }) } })}>
              <Text style={[s.statValue, { color: hero.text }]}>{albumCount}</Text>
              <Text style={[s.statLabel, { color: hero.subtext }]}>Albums</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.statBox, { opacity: pressed ? 0.7 : 1 }]}
              onPress={() => router.push({ pathname: '/sessions', params: { userId: viewedUserId, ...(navProTheme && { proTheme: navProTheme }) } })}>
              <Text style={[s.statValue, { color: hero.text }]}>{thisYearCount}</Text>
              <Text style={[s.statLabel, { color: hero.subtext }]}>This year</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [s.statBox, { opacity: pressed ? 0.7 : 1 }]}
              onPress={() => setRatingModalVisible(true)}>
              <Text style={[s.statValue, { color: hero.text }]}>{avgRating}</Text>
              <Text style={[s.statLabel, { color: hero.subtext }]}>Avg rating</Text>
            </Pressable>
          </View>
        )}

      </View>

      <RatingBreakdownSheet
        visible={ratingModalVisible}
        onClose={() => setRatingModalVisible(false)}
        avgRating={avgRating}
        albums={ratedAlbums}
        whose="their"
        onAlbumPress={a => {
          setRatingModalVisible(false);
          navigateToAlbum(router, { id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl });
        }}
        colors={colors}
      />

      {!isPrivateWall && (
        <>
          {/* ── Top 5 ────────────────────────────────────────────────────────── */}
          {/* Empty rows are hidden on other people's profiles — blank slots read as broken */}
          {(showsTop5(profile.top_albums) || showsTop5(profile.top_artists) || showsTop5(profile.top_songs)) && (
            <View style={s.section}>
              <View style={[s.sectionHeader, !showsTop5(profile.top_albums) && { marginBottom: -8 }]}>
                <Text style={[s.top5Title, { color: colors.text }]}>{isOwnProfile ? 'My Top 5' : 'Top 5'}</Text>
                {isOwnProfile && (
                  top5EditMode ? (
                    <Pressable
                      onPress={handleSaveTop5}
                      disabled={isSaving}
                      style={({ pressed }) => ({ opacity: pressed || isSaving ? 0.6 : 1 })}>
                      {isSaving
                        ? <ActivityIndicator size="small" color={colors.tint} />
                        : <Text style={[s.editBtn, { color: colors.tint }]}>Done</Text>}
                    </Pressable>
                  ) : (
                    <Pressable onPress={handleEnterEditMode} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
                      <Text style={[s.editBtn, { color: colors.tint }]}>Edit</Text>
                    </Pressable>
                  )
                )}
              </View>
            {showsTop5(profile.top_albums) && (
              <>
                <Text style={[s.top5Label, { color: colors.text }]}>Albums</Text>
                <View style={{ height: TOP5_LEAD }}>
                  {Array.from({ length: 5 }).map((_, i) => {
                    const a = top5EditMode ? draftTopAlbums[i] : profile.top_albums[i];
                    if (top5EditMode) {
                      return (
                        <FavSlotEdit
                          key={i}
                          leadIndex={i}
                          item={a ? { artworkUrl: a.artworkUrl, title: a.title } : undefined}
                          onPress={() => setSlotPicker({ type: 'album', index: i })}
                        />
                      );
                    }
                    return (
                      <FavSlotReadOnly
                        key={i}
                        leadIndex={i}
                        item={a ? { artworkUrl: a.artworkUrl, title: a.title } : undefined}
                        onPress={a ? () => {
                          const found = userAlbums.find((ua: any) => ua.spotify_id === a.id);
                          if (found) {
                            setSelectedTopAlbum({
                              id: found.spotify_id,
                              title: found.title,
                              artist: found.artist,
                              year: found.year,
                              rating: found.rating ?? 0,
                              review: found.review ?? '',
                              lastRating: relistenLatest.get(found.spotify_id)?.rating,
                              lastReview: relistenLatest.get(found.spotify_id)?.review,
                              dateLogged: found.listened_at ?? '',
                              artworkUrl: found.artwork_url ?? a.artworkUrl,
                              coverColor: '#2a1e14',
                            });
                          } else {
                            navigateToAlbum(router, { id: a.id, title: a.title, artist: a.artist, year: a.year, artworkUrl: a.artworkUrl });
                          }
                        } : undefined}
                        colors={colors}
                      />
                    );
                  })}
                </View>
              </>
            )}
            </View>
          )}

          {/* ── Top 5 Artists ────────────────────────────────────────────────── */}
          {showsTop5(profile.top_artists) && (
            <View style={s.section}>
              <Text style={[s.top5Label, { color: colors.text }]}>Artists</Text>
              <View style={s.favRow}>
                {Array.from({ length: 5 }).map((_, i) => {
                  const ar = top5EditMode ? draftTopArtists[i] : profile.top_artists[i];
                  if (top5EditMode) {
                    return (
                      <FavSlotEdit
                        key={i}
                        item={ar ? { artworkUrl: ar.artworkUrl, title: ar.name } : undefined}
                        circular
                        onPress={() => setSlotPicker({ type: 'artist', index: i })}
                      />
                    );
                  }
                  return (
                    <FavSlotReadOnly
                      key={i}
                      item={ar ? { artworkUrl: ar.artworkUrl, title: ar.name } : undefined}
                      circular
                      onPress={ar ? () => router.push({ pathname: '/artist-detail', params: { id: ar.id, name: ar.name, artworkUrl: ar.artworkUrl } }) : undefined}
                      colors={colors}
                    />
                  );
                })}
              </View>
            </View>
          )}

          {showsTop5(profile.top_songs) && (
            <>
              {/* ── Top 5 Songs ──────────────────────────────────────────────────── */}
              <View style={s.section}>
                <Text style={[s.top5Label, { color: colors.text }]}>Songs</Text>
                {/* Songs read as a pressable list; the cover row only appears for editing */}
                {!top5EditMode ? (
                  <TopSongsCredits
                    songs={profile.top_songs}
                    colors={colors}
                    onSongPress={i => {
                      const sg = profile.top_songs[i];
                      if (sg) openTopSong(sg);
                    }}
                    onAddPress={isOwnProfile ? index => {
                    handleEnterEditMode();
                    setSlotPicker({ type: 'song', index });
                  } : undefined}
                  />
                ) : (
                  <View style={s.favRow}>
                    {Array.from({ length: 5 }).map((_, i) => {
                      const sg = top5EditMode ? draftTopSongs[i] : profile.top_songs[i];
                      if (top5EditMode) {
                        return (
                          <FavSlotEdit
                            key={i}
                            item={sg ? { artworkUrl: sg.artworkUrl, title: sg.title } : undefined}
                            onPress={() => setSlotPicker({ type: 'song', index: i })}
                          />
                        );
                      }
                      return (
                        <FavSlotReadOnly
                          key={i}
                          item={sg ? { artworkUrl: sg.artworkUrl, title: sg.title } : undefined}
                          onPress={sg ? () => openTopSong(sg) : undefined}
                          colors={colors}
                        />
                      );
                    })}
                  </View>
                )}
              </View>
            </>
          )}

          {/* ── Everything else ──────────────────────────────────────────────────── */}
          <ProfileNavGrid>
            <ProfileNavButton icon="music" label="Listend" count={albumCount} onPress={() => router.push({ pathname: '/my-listend',      params: { userId: viewedUserId, username: profile?.username ?? '', ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="calendar" label="Sessions" onPress={() => router.push({ pathname: '/sessions',         params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="bookmark-o" label="Want to Listen" count={displayCount(wantCount)} onPress={() => router.push({ pathname: '/want-to-listen',   params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="quote-left" label="Reviews" count={reviewCount} onPress={() => router.push({ pathname: '/my-reviews',       params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="play-circle-o" label="Songs" count={displayCount(songCount)} onPress={() => router.push({ pathname: '/my-songs',         params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="clock-o" label="Recent Activity" onPress={() => router.push({ pathname: '/recent-activity',  params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="repeat" label="Re-listend" onPress={() => router.push({ pathname: '/re-listened',      params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } } as any)} colors={colors} />
            <ProfileNavButton icon="list" label="Playlists" onPress={() => router.push({ pathname: '/my-playlists',     params: { userId: viewedUserId,                                    ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="heart" label="Liked Artists" onPress={() => router.push({ pathname: '/liked-artists',    params: { readOnly: '1', userId: viewedUserId,                     ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
            <ProfileNavButton icon="record" label="Flips" count={flipCount} onPress={openFlips} colors={colors} />
            <ProfileNavButton icon="bar-chart" label="Stats" wide onPress={() => router.push({ pathname: '/my-stats',         params: { userId: viewedUserId, displayName: nameOrHandle(profile?.display_name, profile?.username, viewedUserId, ''), viewedIsPro: profile?.is_pro ? '1' : '0', ...(navProTheme && { proTheme: navProTheme }) } })} colors={colors} />
          </ProfileNavGrid>
        </>
      )}

      <SlotPickerModal
        visible={slotPicker !== null}
        type={slotPicker?.type ?? 'album'}
        onSelect={handleSlotSelect}
        onClose={() => setSlotPicker(null)}
      />

    </ScrollView>

    {selectedTopAlbum && (
      <AlbumReviewModal
        album={selectedTopAlbum}
        reviewUserId={viewedUserId}
        username={profile?.username ?? ''}
        displayName={profile?.display_name}
        avatarUrl={profile?.avatar_url}
        onClose={() => setSelectedTopAlbum(null)}
        onAlbumPress={() => {
          const a = selectedTopAlbum;
          setSelectedTopAlbum(null);
          navigateToAlbum(router, a);
        }}
        isDark={colors.isDark}
        colors={colors}
        isOwner={false}
        onReport={() => reportContent({
          contentType: 'review',
          contentId: `${viewedUserId}_${selectedTopAlbum.id}`,
          reportedUser: viewedUserId,
          label: 'review',
        })}
      />
    )}

    {bellPrefs && (
      <FriendActivityMenu
        visible={bellMenuOpen}
        onClose={() => setBellMenuOpen(false)}
        name={nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'this friend')}
        prefs={bellPrefs}
        saving={bellSaving}
        onToggle={updateBell}
        onManage={() => {
          setBellMenuOpen(false);
          router.push('/notification-settings');
        }}
        top={headerHeight + 4}
        colors={colors}
      />
    )}
    <ProAttributionSheet
      visible={proSheetVisible}
      onClose={() => setProSheetVisible(false)}
      onGetPro={() => {
        setProSheetVisible(false);
        // Let the sheet finish dismissing before the paywall slides up,
        // otherwise the two modals fight over the presentation context.
        setTimeout(() => showPaywall('pro_tick_sheet'), 300);
      }}
      name={nameOrHandle(profile?.display_name, profile?.username, viewedUserId, 'This user')}
      avatarUrl={profile?.avatar_url}
      theme={profile?.pro_theme ?? 'default'}
      covers={isPrivateWall || isBlocked ? [] : (profile?.top_albums ?? []).flatMap(a => a?.artworkUrl ? [a.artworkUrl] : []).slice(0, 3)}
      colors={colors}
    />
    <SongReviewCard
      userId={viewedUserId}
      review={cardSong}
      onClose={() => setCardSong(null)}
      isDark={colors.isDark}
      colors={colors}
    />
    </>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s = StyleSheet.create({
  container: { flex: 1 },
  content:   { paddingBottom: 48 },
  heroOverscroll: { position: 'absolute', left: 0, right: 0, top: -1000, height: 1001 },
  center:    { flex: 1, alignItems: 'center', justifyContent: 'center' },

  // Profile body
  profileBody: { alignItems: 'center', paddingHorizontal: 20, paddingBottom: 22, borderBottomLeftRadius: 26, borderBottomRightRadius: 26 },
  profileBodyNoCover: { paddingTop: 10 },

  // Avatar
  avatarWrap: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    overflow: 'hidden',
    marginTop: -(AVATAR_SIZE / 2),
    marginBottom: 12,
    borderWidth: 4,
  },
  avatarWrapNoCover: { marginTop: 0 },
  avatarImg:     { width: '100%', height: '100%' },
  avatarFallback:{ flex: 1, alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 28, fontWeight: '700' },

  // Text
  name: { fontSize: 30, fontWeight: '800', letterSpacing: -1, textAlign: 'center', flexShrink: 1 },
  username: { fontSize: 14, fontWeight: '700', textAlign: 'center' },
  bio:      { fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 10, maxWidth: 320 },

  // Social counts
  socialRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 4,
  },
  socialCount: { fontSize: 14, fontWeight: '800' },
  socialLabel: { fontSize: 14, fontWeight: '600' },
  socialDot: { fontSize: 14 },

  // Follow + Message button row
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    marginBottom: 16,
  },

  // Follow button
  followBtn: {
    backgroundColor: ACCENT,
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 32,
  },
  followBtnMutual: { paddingHorizontal: 20 },
  followBtnText:   { color: '#fff', fontSize: 14, fontWeight: '700' },

  // Message button
  messageBtn: {
    borderRadius: 20,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderWidth: 1.5,
    backgroundColor: 'transparent',
  },
  messageBtnText: { fontSize: 14, fontWeight: '700' },

  // Stats
  statsRow: { flexDirection: 'row', alignItems: 'center', width: '100%', marginTop: 8 },
  statBox:     { flex: 1, alignItems: 'center', gap: 3 },
  statValue: { fontSize: 30, fontWeight: '800', letterSpacing: -1 },
  statLabel: { fontSize: 13, fontWeight: '700' },

  // Sections (Top 5)
  section: { paddingHorizontal: 20, paddingTop: 20 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  top5Title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  top5Label: { fontSize: 15, fontWeight: '700', marginBottom: 8 },

  // Fav slots (layout only — colors applied inline)
  favRow: { flexDirection: 'row', gap: FAV_GAP },
  favSlot: {
    width: FAV_SLOT_SIZE,
    height: FAV_SLOT_SIZE,
    overflow: 'hidden',
  },
  favEditOverlay: {
    position: 'absolute',
    bottom: 0, right: 0,
    width: 20, height: 20,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderTopLeftRadius: 4,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editBtn: { fontSize: 13, fontWeight: '600' },
  favInitialBg: {
    width: FAV_SLOT_SIZE,
    height: FAV_SLOT_SIZE,
    justifyContent: 'center',
    alignItems: 'center',
  },
  favInitial: { fontSize: 16, fontWeight: '700' },

  // Private account wall
  privateWall: {
    alignItems: 'center',
    paddingVertical: 40,
    paddingHorizontal: 32,
    width: '100%',
  },
  wallTitle: { fontSize: 17, fontWeight: '700', textAlign: 'center', marginBottom: 8 },
  wallSub:   { fontSize: 14, textAlign: 'center', lineHeight: 20, opacity: 0.7 },
});

// ─── Rating modal styles ──────────────────────────────────────────────────────

// ─── Slot picker modal styles ─────────────────────────────────────────────────

const sp = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  title: { fontSize: 17, fontWeight: '700' },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    margin: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  searchInput: { flex: 1, fontSize: 15 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  resultArt:   { width: 44, height: 44, borderRadius: 4 },
  resultText:  { flex: 1, gap: 3 },
  resultTitle: { fontSize: 15, fontWeight: '600' },
  resultSub:   { fontSize: 13 },
});
