import {
  StyleSheet,
  View,
  Text,
  Pressable,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { useRouter, useLocalSearchParams, Stack } from 'expo-router';
import { usePro } from '@/context/ProContext';
import { getProTheme, themeToColors } from '@/lib/proThemes';
import { useFocusEffect } from '@react-navigation/native';
import { useState, useMemo, useEffect, useCallback } from 'react';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useAlbums, LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { reportContent } from '@/lib/reports';
import { useColorScheme } from '@/components/useColorScheme';
import Colors, { VOLUME_EMPTY_DARK, VOLUME_EMPTY_LIGHT, linkColor, PALETTE } from '@/constants/Colors';
import VolumeBars from '@/components/VolumeBars';
import { textOn } from '@/lib/coverColor';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { EditListenDateModal } from '@/components/EditListenDateModal';

const DAY_LABELS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const SIDE = 20;      // page padding
const DAY_GAP = 6;
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// "Mar 24, 2026" → Date object (returns null if unparseable)
function parseLogged(s: string): Date | null {
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

// Date → "YYYY-MM-DD" key
function dateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const COVER_COLORS = ['#2d5a27','#7a4a2e','#1a3018','#d4a017','#7a3a1a','#8b1a1a','#1a5a5a','#4a2818'];

// ─── Volume badge ─────────────────────────────────────────────────────────────

const BARS = [3, 4, 5, 6, 7, 9, 10, 11, 13, 14];

function VolumeBadge({ rating, isDark, tint = '#D4A017' }: { rating: number; isDark?: boolean; tint?: string }) {
  const inactive = isDark ? VOLUME_EMPTY_DARK : VOLUME_EMPTY_LIGHT;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <VolumeBars rating={rating} activeColor={tint} inactiveColor={inactive} heights={BARS} barWidth={3} />
      <Text style={{ color: tint, fontSize: 14, fontWeight: '800', minWidth: 17, textAlign: 'right' }}>{rating}</Text>
    </View>
  );
}

export default function SessionsScreen() {
  const colorScheme = useColorScheme();
  const { isPro, proTheme: ownProTheme } = usePro();
  const { userId: paramUserId, proTheme: paramProTheme } = useLocalSearchParams<{ userId?: string; proTheme?: string }>();
  const _themeKey = !paramUserId ? ownProTheme : (paramProTheme ?? 'default');
  const colors = ((!paramUserId ? isPro : !!paramProTheme) && _themeKey !== 'default')
    ? themeToColors(getProTheme(_themeKey))
    : Colors[colorScheme ?? 'dark'];
  const isDark      = colorScheme === 'dark';

  const { width } = useWindowDimensions();
  const router    = useRouter();
  const { loggedAlbums } = useAlbums();
  const { user } = useAuth();

  const viewingOther = paramUserId || null;
  const [otherAlbums, setOtherAlbums] = useState<LoggedAlbum[]>([]);
  const [otherReListens, setOtherReListens] = useState<LoggedAlbum[]>([]);
  const [ownReListens, setOwnReListens] = useState<LoggedAlbum[]>([]);

  useEffect(() => {
    if (!viewingOther) return;
    Promise.all([
      supabase
        .from('user_albums')
        .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at')
        .eq('user_id', viewingOther)
        .not('listened_at', 'is', null)
        .order('listened_at', { ascending: false }),
      supabase
        .from('re_listens')
        .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at')
        .eq('user_id', viewingOther)
        .order('listened_at', { ascending: false }),
    ]).then(([{ data: albums }, { data: reListens }]) => {
      if (!albums) return;

      type RLSummary = { count: number; lastRating: number; lastReview?: string };
      const rlMap = new Map<string, RLSummary>();
      for (const r of (reListens ?? []) as any[]) {
        const existing = rlMap.get(r.spotify_id);
        if (!existing) {
          rlMap.set(r.spotify_id, { count: 1, lastRating: r.rating ?? 0, lastReview: r.review ?? undefined });
        } else {
          existing.count++;
        }
      }

      setOtherAlbums(albums.map((a, i) => {
        const rl = rlMap.get(a.spotify_id);
        return {
          id:            a.spotify_id,
          title:         a.title      ?? '',
          artist:        a.artist     ?? '',
          year:          a.year       ?? 0,
          rating:        a.rating     ?? 0,
          review:        a.review     ?? undefined,
          dateLogged:    a.listened_at ?? new Date().toISOString(),
          artworkUrl:    a.artwork_url ?? undefined,
          coverColor:    COVER_COLORS[i % COVER_COLORS.length],
          isRelistened:  !!rl,
          reListenCount: rl?.count,
          lastRating:    rl?.lastRating,
          lastReview:    rl?.lastReview,
        };
      }));

      const seen = new Set<string>();
      const deduped = (reListens ?? []).filter((a: any) => {
        const key = `${a.spotify_id}_${a.listened_at}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      setOtherReListens(deduped.map((a: any, i: number) => ({
        id:              a.spotify_id,
        title:           a.title      ?? '',
        artist:          a.artist     ?? '',
        year:            a.year       ?? 0,
        rating:          a.rating     ?? 0,
        review:          a.review     ?? undefined,
        dateLogged:      a.listened_at ?? new Date().toISOString(),
        artworkUrl:      a.artwork_url ?? undefined,
        coverColor:      COVER_COLORS[i % COVER_COLORS.length],
        isRelistened:    true,
        isReListenEvent: true,
      } as LoggedAlbum & { isReListenEvent: boolean })));
    });
  }, [viewingOther]);

  const refetchOwnReListens = useCallback(() => {
    if (viewingOther || !user?.id) return;
    supabase
      .from('re_listens')
      .select('spotify_id, title, artist, artwork_url, year, rating, review, listened_at')
      .eq('user_id', user.id)
      .order('listened_at', { ascending: false })
      .then(({ data }) => {
        if (!data) return;
        // Deduplicate by id+dateLogged in case DB has duplicate rows
        const seen = new Set<string>();
        const deduped = data.filter(a => {
          const key = `${a.spotify_id}_${a.listened_at}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setOwnReListens(deduped.map((a, i) => ({
          id:              a.spotify_id,
          title:           a.title      ?? '',
          artist:          a.artist     ?? '',
          year:            a.year       ?? 0,
          rating:          a.rating     ?? 0,
          review:          a.review     ?? undefined,
          dateLogged:      a.listened_at ?? new Date().toISOString(),
          artworkUrl:      a.artwork_url ?? undefined,
          coverColor:      COVER_COLORS[i % COVER_COLORS.length],
          isRelistened:    true,
          isReListenEvent: true,
        } as LoggedAlbum & { isReListenEvent: boolean })));
      });
  }, [viewingOther, user?.id]);

  useFocusEffect(useCallback(() => { refetchOwnReListens(); }, [refetchOwnReListens]));

  // When context's loggedAlbums gets an optimistic re-listen edit, mirror it into
  // ownReListens so sessions shows the updated rating without waiting for a DB refetch.
  useEffect(() => {
    if (viewingOther) return;
    setOwnReListens(prev => {
      if (prev.length === 0) return prev;
      return prev.map(r => {
        const ctx = loggedAlbums.find(a => a.id === r.id);
        if (!ctx?.isRelistened) return r;
        // Only update the most-recent re-listen entry for this album
        const latestDate = prev
          .filter(x => x.id === r.id)
          .reduce<string>((max, x) => (x.dateLogged > max ? x.dateLogged : max), '');
        if (r.dateLogged !== latestDate) return r;
        return {
          ...r,
          rating: ctx.lastRating  ?? r.rating,
          review: ctx.lastReview  !== undefined ? ctx.lastReview : r.review,
        };
      });
    });
  }, [loggedAlbums, viewingOther]);

  const sourceAlbums = viewingOther
    ? [...otherAlbums, ...otherReListens].sort(
        (a, b) => new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime()
      )
    : [...loggedAlbums, ...ownReListens].sort(
        (a, b) => new Date(b.dateLogged).getTime() - new Date(a.dateLogged).getTime()
      );

  // Review modal state
  const [selectedAlbum,   setSelectedAlbum]   = useState<LoggedAlbum | null>(null);
  // Edit-dates mode — an "Edit" header toggle (own calendar only) that makes
  // tapping an album open the date picker directly instead of the review modal.
  const [dateEditMode,    setDateEditMode]    = useState(false);
  const [editingDateAlbum, setEditingDateAlbum] = useState<LoggedAlbum | null>(null);
  const [profileUsername, setProfileUsername] = useState('');
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileAvatarUrl, setProfileAvatarUrl] = useState<string | null>(null);

  useEffect(() => {
    const uid = viewingOther || user?.id;
    if (!uid) return;
    supabase
      .from('profiles')
      .select('username, display_name, avatar_url')
      .eq('id', uid)
      .single()
      .then(({ data }) => {
        if (data?.username) setProfileUsername(data.username);
        setProfileDisplayName((data as any)?.display_name ?? '');
        if (data?.avatar_url) setProfileAvatarUrl(data.avatar_url);
      });
  }, [viewingOther, user?.id]);

  function handleAlbumPress(album: LoggedAlbum) {
    if (dateEditMode && !viewingOther) {
      setEditingDateAlbum(album);
      return;
    }
    setSelectedAlbum(album);
  }

  // Calendar navigation state — start at current month
  const now = new Date();
  const [viewYear,  setViewYear]  = useState(now.getFullYear());
  const [viewMonth, setViewMonth] = useState(now.getMonth()); // 0-indexed
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // Build lookup: dateKey → albums[]
  const albumsByDate = useMemo(() => {
    const map = new Map<string, LoggedAlbum[]>();
    for (const album of sourceAlbums) {
      const d = parseLogged(album.dateLogged);
      if (!d) continue;
      const k = dateKey(d.getFullYear(), d.getMonth(), d.getDate());
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(album);
    }
    return map;
  }, [sourceAlbums]);

  // Monthly & yearly stats
  const monthlyCount = useMemo(() => {
    let n = 0;
    for (const album of sourceAlbums) {
      if ((album as any).isReListenEvent) continue;
      const d = parseLogged(album.dateLogged);
      if (d && d.getFullYear() === viewYear && d.getMonth() === viewMonth) n++;
    }
    return n;
  }, [sourceAlbums, viewYear, viewMonth]);

  const yearlyCount = useMemo(() => {
    return sourceAlbums.filter(a => {
      if ((a as any).isReListenEvent) return false;
      const d = parseLogged(a.dateLogged);
      return d && d.getFullYear() === viewYear;
    }).length;
  }, [sourceAlbums, viewYear]);

  const monthlyAlbums = useMemo(() => {
    return sourceAlbums.filter(a => {
      const d = parseLogged(a.dateLogged);
      return d && d.getFullYear() === viewYear && d.getMonth() === viewMonth;
    });
  }, [sourceAlbums, viewYear, viewMonth]);

  // Navigate months
  function prevMonth() {
    if (viewMonth === 0) { setViewYear(y => y - 1); setViewMonth(11); }
    else setViewMonth(m => m - 1);
    setSelectedKey(null);
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewYear(y => y + 1); setViewMonth(0); }
    else setViewMonth(m => m + 1);
    setSelectedKey(null);
  }

  // Build calendar grid cells
  const daysInMonth  = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekDay = new Date(viewYear, viewMonth, 1).getDay();
  const cells: (number | null)[] = [];
  for (let i = 0; i < firstWeekDay; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const cellSize = Math.floor((width - SIDE * 2 - DAY_GAP * 6) / 7);
  const todayKey = dateKey(now.getFullYear(), now.getMonth(), now.getDate());

  // The month, or just the day that's been picked in the calendar.
  const listed = selectedKey ? (albumsByDate.get(selectedKey) ?? []) : monthlyAlbums;

  // One album that day opens it; several narrow the list below to that day.
  function handleDayPress(key: string, albums: LoggedAlbum[]) {
    if (albums.length === 1) { setSelectedKey(null); handleAlbumPress(albums[0]); }
    else setSelectedKey(selectedKey === key ? null : key);
  }

  return (
    <>
      <Stack.Screen options={{
        headerStyle: { backgroundColor: colors.background },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerRight: viewingOther ? undefined : () => (
          <Pressable onPress={() => setDateEditMode(v => !v)} hitSlop={12} style={{ paddingHorizontal: 4 }}>
            <Text style={{ color: colors.tint === PALETTE.accent ? linkColor(colors) : colors.tint, fontSize: 15, fontWeight: '600' }}>
              {dateEditMode ? 'Done' : 'Edit Dates'}
            </Text>
          </Pressable>
        ),
      }} />
    <ScrollView
      style={[s.container, { backgroundColor: colors.background }]}
      contentContainerStyle={s.content}
      showsVerticalScrollIndicator={false}>

      {/* ── Month ────────────────────────────────────────────────────────────── */}
      <View style={s.monthNav}>
        <View style={{ flex: 1 }}>
          <Text style={[s.monthTitle, { color: colors.text }]}>{MONTH_NAMES[viewMonth]} {viewYear}</Text>
          <Text style={[s.monthCount, { color: colors.subtext }]}>
            {monthlyCount} {monthlyCount === 1 ? 'album' : 'albums'} · {yearlyCount} in {viewYear}
          </Text>
        </View>
        <Pressable onPress={prevMonth} hitSlop={6} accessibilityRole="button" accessibilityLabel="Previous month"
          style={({ pressed }) => [s.navBtn, { backgroundColor: colors.card, opacity: pressed ? 0.6 : 1 }]}>
          <FontAwesome name="chevron-left" size={13} color={colors.text} />
        </Pressable>
        <Pressable onPress={nextMonth} hitSlop={6} accessibilityRole="button" accessibilityLabel="Next month"
          style={({ pressed }) => [s.navBtn, { backgroundColor: colors.card, opacity: pressed ? 0.6 : 1 }]}>
          <FontAwesome name="chevron-right" size={13} color={colors.text} />
        </Pressable>
      </View>

      {dateEditMode && (
        <Text style={[s.editHint, { color: colors.subtext }]}>
          Tap an album to change the date it was logged.
        </Text>
      )}

      {/* ── Calendar ─────────────────────────────────────────────────────────── */}
      <View style={s.weekRow}>
        {DAY_LABELS.map((d, i) => (
          <Text key={i} style={[s.weekLabel, { width: cellSize, color: colors.subtext }]}>{d}</Text>
        ))}
      </View>

      <View style={s.calGrid}>
        {cells.map((day, idx) => {
          const box = { width: cellSize, height: cellSize };
          if (!day) return <View key={`e-${idx}`} style={box} />;
          const k = dateKey(viewYear, viewMonth, day);
          const albums = albumsByDate.get(k) ?? [];
          const isToday = k === todayKey;

          if (!albums.length) {
            return (
              <View key={k} style={[s.dayCell, box, isToday && { backgroundColor: colors.card }]}>
                <Text style={[s.dayNum, { color: isToday ? colors.tint : colors.text }, k > todayKey && { color: colors.textMuted, opacity: 0.6 }]}>{day}</Text>
              </View>
            );
          }

          const top = albums[0];
          return (
            <Pressable
              key={k}
              onPress={() => handleDayPress(k, albums)}
              accessibilityRole="button"
              accessibilityLabel={`${MONTH_NAMES[viewMonth]} ${day}, ${albums.length === 1 ? top.title : `${albums.length} albums`}`}
              style={({ pressed }) => [s.dayCell, box, { opacity: pressed ? 0.7 : selectedKey && selectedKey !== k ? 0.35 : 1 }]}>
              {top.artworkUrl ? (
                <ExpoImage source={{ uri: top.artworkUrl }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="disk" />
              ) : (
                <View style={[StyleSheet.absoluteFill, { backgroundColor: top.coverColor ?? colors.border }]} />
              )}
              <View style={[s.dayTag, { backgroundColor: colors.background }]}>
                <Text style={[s.dayTagText, { color: isToday ? colors.tint : colors.text }]}>{day}</Text>
              </View>
              {albums.length > 1 && (
                <View style={[s.moreTag, { backgroundColor: colors.tint }]}>
                  <Text style={[s.moreTagText, { color: textOn(colors.tint) }]}>{albums.length}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>

      {/* ── The month as a list, newest first ────────────────────────────────── */}
      <View style={s.listHeader}>
        <Text style={[s.listTitle, { color: colors.text }]}>
          {selectedKey
            ? `${MONTH_NAMES[viewMonth]} ${parseInt(selectedKey.split('-')[2], 10)}`
            : viewYear === now.getFullYear() && viewMonth === now.getMonth() ? 'This month' : MONTH_NAMES[viewMonth]}
        </Text>
        {selectedKey && (
          <Pressable onPress={() => setSelectedKey(null)} hitSlop={10}>
            <Text style={[s.showAll, { color: colors.tint }]}>Show all</Text>
          </Pressable>
        )}
      </View>
      {listed.length === 0 ? (
        <Text style={[s.noAlbums, { color: colors.subtext }]}>{selectedKey ? 'No albums logged this day.' : 'No albums logged this month.'}</Text>
      ) : listed.map((album, i) => {
        const day = parseLogged(album.dateLogged)?.getDate();
        const sameDay = i > 0 && parseLogged(listed[i - 1].dateLogged)?.getDate() === day;
        const rating = album.lastRating ?? album.rating;
        const hasReview = !!(album.lastReview ?? album.review);
        return (
          <Pressable
            key={`${album.id}_${album.dateLogged}`}
            style={({ pressed }) => [s.albumRow, { opacity: pressed ? 0.7 : 1 }]}
            onPress={() => handleAlbumPress(album)}>
            <Text style={[s.rowDay, { color: colors.text }]}>{sameDay ? '' : day}</Text>
            {album.artworkUrl ? (
              <ExpoImage source={{ uri: album.artworkUrl }} style={s.albumArt} contentFit="cover" cachePolicy="disk" />
            ) : (
              <View style={[s.albumArt, { backgroundColor: album.coverColor ?? colors.border, justifyContent: 'center', alignItems: 'center' }]}>
                <Text style={s.albumInitial}>{album.title.charAt(0)}</Text>
              </View>
            )}
            <View style={s.albumInfo}>
              <Text style={[s.albumTitle, { color: colors.text }]} numberOfLines={1}>{album.title}</Text>
              <Text style={[s.albumArtist, { color: colors.subtext }]} numberOfLines={1}>{album.artist}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              {rating > 0 && <VolumeBadge rating={rating} isDark={colors.isDark} tint={colors.tint} />}
              {(hasReview || album.isRelistened) && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {hasReview && <FontAwesome name="quote-left" size={11} color={colors.tint} />}
                  {album.isRelistened && <FontAwesome name="repeat" size={11} color={colors.tint} />}
                </View>
              )}
            </View>
          </Pressable>
        );
      })}

    </ScrollView>

      {/* ── Review modal ─────────────────────────────────────────────────────── */}
      {selectedAlbum && (
        <AlbumReviewModal
          album={selectedAlbum}
          reviewUserId={viewingOther || user!.id}
          username={profileUsername}
          displayName={profileDisplayName}
          avatarUrl={profileAvatarUrl}
          isDark={isDark}
          colors={colors}
          onClose={() => setSelectedAlbum(null)}
          onAlbumPress={() => {
            const a = selectedAlbum;
            setSelectedAlbum(null);
            navigateToAlbum(router, a);
          }}
          onUsernamePress={viewingOther ? () => {
            setSelectedAlbum(null);
            router.push({ pathname: '/user-profile', params: { userId: viewingOther } });
          } : undefined}
          onReport={viewingOther ? () => reportContent({
            contentType: 'review',
            contentId: `${viewingOther}_${selectedAlbum.id}`,
            reportedUser: viewingOther,
            label: 'review',
          }) : undefined}
        />
      )}

      {editingDateAlbum && (
        <EditListenDateModal
          album={editingDateAlbum}
          isDark={colors.isDark}
          colors={colors}
          onClose={() => {
            setEditingDateAlbum(null);
            // Re-listen date edits land in the re_listens table, which this screen
            // otherwise only refetches on focus — pull it immediately so the
            // calendar dot/position reflects the new date without navigating away.
            refetchOwnReListens();
          }}
        />
      )}
    </>
  );
}

const s = StyleSheet.create({
  container: { flex: 1 },
  content:   { paddingBottom: 48 },

  monthNav:   { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: 14 },
  monthTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.6 },
  monthCount: { fontSize: 13, fontWeight: '600', marginTop: 2 },
  navBtn:     { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  editHint:   { fontSize: 13, paddingHorizontal: SIDE, marginBottom: 12 },

  weekRow:   { flexDirection: 'row', gap: DAY_GAP, paddingHorizontal: SIDE, marginBottom: 6 },
  weekLabel: { fontSize: 12, fontWeight: '700', textAlign: 'center' },
  calGrid:   { flexDirection: 'row', flexWrap: 'wrap', gap: DAY_GAP, paddingHorizontal: SIDE },
  dayCell:   { alignItems: 'center', justifyContent: 'center', borderRadius: 8, overflow: 'hidden' },
  dayNum:    { fontSize: 15, fontWeight: '700' },
  dayTag:    { position: 'absolute', left: 0, bottom: 0, minWidth: 19, paddingHorizontal: 4, height: 17, borderTopRightRadius: 7, alignItems: 'center', justifyContent: 'center' },
  dayTagText: { fontSize: 11, fontWeight: '800' },
  moreTag:   { position: 'absolute', right: 3, top: 3, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' },
  moreTagText: { fontSize: 10, fontWeight: '800' },

  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIDE, marginTop: 24, marginBottom: 8 },
  listTitle:  { fontSize: 18, fontWeight: '800', letterSpacing: -0.4 },
  showAll:    { fontSize: 14, fontWeight: '700' },
  noAlbums:   { fontSize: 14, paddingHorizontal: SIDE },
  albumRow:   { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: SIDE, paddingVertical: 6 },
  rowDay:     { width: 26, fontSize: 17, fontWeight: '800', textAlign: 'center' },
  albumArt:     { width: 54, height: 54, borderRadius: 7 },
  albumInitial: { color: 'rgba(255,255,255,0.5)', fontSize: 18, fontWeight: '700' },
  albumInfo:    { flex: 1, gap: 2 },
  albumTitle:   { fontSize: 15, fontWeight: '700' },
  albumArtist:  { fontSize: 13 },
});
