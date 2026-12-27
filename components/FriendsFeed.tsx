import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import FontAwesome from '@expo/vector-icons/FontAwesome';
import { useRouter } from 'expo-router';
import { ActivityThumb } from '@/components/ActivityRows';
import { CoverHand, PlaylistThumb, handCovers } from '@/components/PlaylistLook';
import { ProBadge } from '@/components/ProBadge';
import { SongReviewCard } from '@/components/SongReviewCard';
import { SpeakerIcon } from '@/components/SpeakerIcon';
import VolumeBars from '@/components/VolumeBars';
import { FLIP_POOL } from '@/constants/FlipPool';
import { useAppColors, type AppColors } from '@/hooks/useAppColors';
import { useCoverCard } from '@/hooks/useCoverColors';
import { useLoggedPage } from '@/hooks/useLoggedPage';
import { hex, mix, rgb } from '@/lib/coverColor';
import { friendActivityLook, leadSong, type ActivityLook, type ActivityMark, type FriendActivityItem } from '@/lib/friendsFeed';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { openSongPage } from '@/lib/openSong';
import { resolveCanonicalAlbum } from '@/lib/resolveCanonicalAlbum';
import { SONG_PLAYLIST_LIKE_PREFIX, isSongPlaylistLikeId } from '@/lib/songPlaylists';
import { SONG_REVIEW_COLUMNS, applySongReListens, fetchUserSongReListens, rowToSongReview, songKey, type SongReview } from '@/lib/songReviews';
import { supabase } from '@/lib/supabase';

// Friends Recent Activity: a card on Home, a line on its full list, and what
// either one opens. Each kind of activity has its own picture, so a flip and a
// Want to Listen of the same album don't look like the same card twice.

/** The small gold circle on a cover: saved, liked, or its place in a Top 5. */
function Mark({ mark, size, ring, colors }: { mark: ActivityMark; size: number; ring: string; colors: AppColors }) {
  if (mark === 'flip') return null;
  return (
    <View style={[s.mark, { width: size, height: size, borderRadius: size / 2, borderWidth: size > 24 ? 2.5 : 2, borderColor: ring, backgroundColor: colors.tint, right: -size * 0.17, bottom: -size * 0.17 }]}>
      {typeof mark === 'number'
        ? <Text allowFontScaling={false} style={{ color: colors.onTint, fontSize: size * 0.48, fontWeight: '800' }}>{mark}</Text>
        : <FontAwesome name={mark === 'want' ? 'bookmark' : 'heart'} size={size * 0.42} color={colors.onTint} />}
    </View>
  );
}

/** A cover with its record coming out of the side. */
function FlippedCover({ url, size, peek, label, colors: c }: { url: string | null; size: number; peek: number; label: string; colors: AppColors }) {
  const disc = size * 0.94;
  // Same record as on the Flips page: ink on light, cream on dark.
  const vinyl = c.themed ? c.text : c.isDark ? '#F5ECD8' : '#1A0F0A';
  const groove = c.themed ? hex(mix(rgb(c.text), rgb(c.background), 0.25)) : c.isDark ? 'rgba(26,15,10,0.16)' : 'rgba(245,236,216,0.22)';
  return (
    <View style={{ width: size + peek, height: size }}>
      <View style={{ position: 'absolute', right: 0, top: (size - disc) / 2, width: disc, height: disc, borderRadius: disc / 2, backgroundColor: vinyl, alignItems: 'center', justifyContent: 'center' }}>
        {[0.86, 0.72, 0.58].map(r => (
          <View key={r} style={{ position: 'absolute', width: disc * r, height: disc * r, borderRadius: disc, borderWidth: 1, borderColor: groove }} />
        ))}
        {url ? <ExpoImage source={{ uri: url }} style={{ width: disc * 0.4, height: disc * 0.4, borderRadius: disc }} contentFit="cover" cachePolicy="disk" /> : null}
      </View>
      <Art url={url} size={size} label={label} colors={c} />
    </View>
  );
}

function Art({ url, size, round, label, colors }: { url: string | null; size: number; round?: boolean; label: string; colors: AppColors }) {
  const shape = { width: size, height: size, borderRadius: round ? size / 2 : size > 60 ? 10 : 8 };
  return url
    ? <ExpoImage source={{ uri: url }} style={shape} contentFit="cover" cachePolicy="disk" />
    : (
      <View style={[shape, { backgroundColor: colors.placeholder, justifyContent: 'center', alignItems: 'center' }]}>
        <Text style={{ color: colors.subtext, fontSize: size * 0.24, fontWeight: '700' }}>{label.charAt(0)}</Text>
      </View>
    );
}

/** What they wrote, on the cover's colour. */
function ReviewNote({ songs, width, height, isDark }: { songs: SongReview[]; width: number; height: number; isDark: boolean }) {
  const song = leadSong(songs);
  const c = useCoverCard(song.artworkUrl, isDark);
  return (
    <View style={[s.note, { width, height, backgroundColor: c.bg }]}>
      <View style={s.noteHead}>
        {song.artworkUrl
          ? <ExpoImage source={{ uri: song.artworkUrl }} style={s.noteArt} contentFit="cover" cachePolicy="disk" />
          : <View style={[s.noteArt, { backgroundColor: c.chip }]} />}
        <View style={{ flex: 1, gap: 3 }}>
          {songs.length > 1 && <Text style={{ color: c.text, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>{song.title}</Text>}
          {song.rating > 0 && (
            <View style={s.noteRating}>
              <SpeakerIcon rating={song.rating} offColor={c.off} size={11} color={c.text} />
              <VolumeBars rating={song.rating} activeColor={c.text} inactiveColor={c.off} />
              <Text style={{ color: c.text, fontSize: 13, fontWeight: '800' }}>{song.rating}</Text>
            </View>
          )}
        </View>
      </View>
      <Text style={{ color: c.text, fontSize: 14, lineHeight: 18, fontWeight: '500' }} numberOfLines={3}>{song.review}</Text>
    </View>
  );
}

const PAD = 12;

export function FriendActivityCard({ item, size, onPress, onUsernamePress }: {
  item: FriendActivityItem;
  /** Width of a plain card. */
  size: number;
  onPress: () => void;
  onUsernamePress: () => void;
}) {
  const colors = useAppColors();
  const look = friendActivityLook(item);
  const art = size - PAD * 2;

  // Two or more covers are fanned out, which takes a wider card.
  const hand = look.covers ? handCovers(look.covers) : [];
  const peek = Math.round(art * 0.42);
  const inner = hand.length > 1 ? size * 1.7 - PAD * 2
    : look.mark === 'flip' ? art + peek
    : item.kind === 'songReview' ? size * 1.55 - PAD * 2
    : art;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [s.card, { width: inner + PAD * 2, backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 }]}>
      <View>
        {hand.length > 1 ? (
          <CoverHand urls={hand} size={art} />
        ) : look.covers ? (
          <PlaylistThumb urls={hand} size={art} colors={{ fill: colors.placeholder, ink: colors.subtext }} />
        ) : item.kind === 'songReview' ? (
          <ReviewNote songs={item.songs} width={inner} height={art} isDark={colors.isDark} />
        ) : look.mark === 'flip' ? (
          <FlippedCover url={look.image} size={art} peek={peek} label={look.name} colors={colors} />
        ) : (
          <Art url={look.image} size={art} round={look.round} label={look.name} colors={colors} />
        )}
        {look.mark != null && <Mark mark={look.mark} size={32} ring={colors.surface} colors={colors} />}
      </View>
      <Pressable onPress={(e) => { e.stopPropagation?.(); onUsernamePress(); }} hitSlop={6} style={s.who}>
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700', flexShrink: 1 }} numberOfLines={1}>{item.friend.handle}</Text>
        {item.friend.isPro && <ProBadge size="xs" />}
      </Pressable>
      <Text style={{ color: colors.subtext, fontSize: 12, lineHeight: 16 }} numberOfLines={2}>{look.short ?? look.did}</Text>
      <Text style={{ color: colors.text, fontSize: 15, fontWeight: '800', letterSpacing: -0.3, lineHeight: 19, marginTop: 3 }} numberOfLines={2}>{look.name}</Text>
      {look.sub ? <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={1}>{look.sub}</Text> : null}
    </Pressable>
  );
}

const THUMB = 52;

/** The same picture, small, for a line in the full list. */
export function FriendActivityThumb({ look, colors }: { look: ActivityLook; colors: AppColors }): ReactNode {
  if (look.mark === 'flip') {
    // Kept to the width of the others, so the names still line up.
    return (
      <View style={{ width: THUMB, height: THUMB, justifyContent: 'center' }}>
        <FlippedCover url={look.image} size={40} peek={THUMB - 40} label={look.name} colors={colors} />
      </View>
    );
  }
  return (
    <View>
      {look.covers
        ? <PlaylistThumb urls={look.covers} size={THUMB} colors={{ fill: colors.surface, ink: colors.subtext }} />
        : <ActivityThumb url={look.image} round={look.round} label={look.name} colors={colors} />}
      {/* A hand of covers is shorter than its slot, so the badge comes up to meet it. */}
      {look.mark != null && (
        <View style={[StyleSheet.absoluteFill, look.covers && handCovers(look.covers).length > 1 && { bottom: 8 }]}>
          <Mark mark={look.mark} size={21} ring={colors.background} colors={colors} />
        </View>
      )}
    </View>
  );
}

// ─── What each one opens ──────────────────────────────────────────────────────

const POOL = new Map(FLIP_POOL.map(a => [a.id, a]));

/**
 * Opens what the activity is about, never your own version of the page: an
 * album they've logged opens their rating and review of it (as their Top 5
 * does), a song they've logged opens their review. Render `page` on the screen.
 */
export function useOpenFriendActivity(): { open: (item: FriendActivityItem) => void; page: ReactNode } {
  const router = useRouter();
  const [opened, setOpened] = useState<{ item: FriendActivityItem; n: number } | null>(null);

  function open(item: FriendActivityItem) {
    switch (item.kind) {
      case 'likedArtist':
        router.push({ pathname: '/artist-detail', params: { id: item.artistId, name: item.name, artworkUrl: item.artworkUrl ?? '' } });
        return;
      case 'likedPlaylist':
        if (item.targetId.startsWith('featured:')) {
          router.push({ pathname: '/discover-featured-playlist', params: { id: item.targetId.replace('featured:', ''), name: item.name } } as any);
        } else if (isSongPlaylistLikeId(item.targetId)) {
          router.push({ pathname: '/song-playlist-detail', params: { id: item.targetId.slice(SONG_PLAYLIST_LIKE_PREFIX.length) } });
        } else {
          router.push({ pathname: '/playlist-detail', params: { id: item.targetId, ...(item.ownerId ? { userId: item.ownerId } : {}) } });
        }
        return;
      case 'createdPlaylist':
        router.push(item.isSongPlaylist
          ? { pathname: '/song-playlist-detail', params: { id: item.playlistId } }
          : { pathname: '/playlist-detail', params: { id: item.playlistId, userId: item.friend.id } });
        return;
      case 'wantToListen':
        navigateToAlbum(router, { id: item.albumId, title: item.title, artist: item.artist, artworkUrl: item.artworkUrl ?? '' });
        return;
      case 'songReview':
        if (item.songs.length > 1) {
          const { albumId, albumTitle, artist, artworkUrl } = item.songs[0];
          router.push({
            pathname: '/friend-song-reviews',
            params: { userId: item.friend.id, handle: item.friend.handle, albumId, albumTitle: albumTitle ?? '', artist, artworkUrl: artworkUrl ?? '', songIds: item.songs.map(x => x.songId).join(',') },
          } as any);
          return;
        }
        break;
      case 'top5Update':
        // The whole list is what changed, and it's on their profile.
        router.push({ pathname: '/user-profile', params: { userId: item.friend.id } });
        return;
      case 'top5':
        if (item.category === 'artists') {
          router.push({ pathname: '/artist-detail', params: { id: item.itemId, name: item.itemName, artworkUrl: item.itemImageUrl ?? '' } });
          return;
        }
    }
    setOpened(prev => ({ item, n: (prev?.n ?? 0) + 1 }));
  }

  const { item, n } = opened ?? {};
  const page = !item ? null
    : item.kind === 'flippedRecord' || (item.kind === 'top5' && item.category === 'albums') ? <OpenedAlbum key={n} item={item} />
    : item.kind === 'songReview' || item.kind === 'top5' ? <OpenedSong key={n} item={item} />
    : null;
  return { open, page };
}

function OpenedAlbum({ item }: { item: Extract<FriendActivityItem, { kind: 'flippedRecord' | 'top5' }> }) {
  const router = useRouter();
  const logged = useLoggedPage(item.friend.id, useAppColors());
  useEffect(() => {
    let live = true;
    const known = item.kind === 'flippedRecord' && item.poolId ? POOL.get(item.poolId) : undefined;
    const album = item.kind === 'flippedRecord'
      ? { id: item.poolId ?? '', title: item.albumTitle, artist: item.albumArtist, year: item.year ?? '', artworkUrl: item.artworkUrl ?? '' }
      : { id: item.itemId, title: item.itemName, artist: item.itemArtist ?? '', year: '', artworkUrl: item.itemImageUrl ?? '' };
    // Looked up at the same time as their library, so neither waits on the other.
    const page = album.artist ? resolveCanonicalAlbum(album) : Promise.resolve(album);
    logged.open({
      id: album.id,
      titles: [album.title, ...(known?.matchTitles ?? [])],
      artists: [album.artist, ...(known?.matchArtists ?? [])].filter(Boolean),
    }).catch(() => false).then(async found => {
      if (found) return;
      const { id, title, artist, year, artworkUrl } = await page;
      if (live) router.push({ pathname: '/album-detail', params: { id, title, artist, year: String(year || ''), artworkUrl } } as any);
    });
    return () => { live = false; };
  }, []);
  return logged.page;
}

function OpenedSong({ item }: { item: Extract<FriendActivityItem, { kind: 'songReview' | 'top5' }> }) {
  const router = useRouter();
  const colors = useAppColors();
  const [song, setSong] = useState<SongReview | null>(item.kind === 'songReview' ? item.songs[0] : null);
  useEffect(() => {
    if (item.kind !== 'top5') return;
    let live = true;
    (async () => {
      const theirs = supabase.from('song_reviews').select(SONG_REVIEW_COLUMNS).eq('user_id', item.friend.id);
      // Any version of the song counts, when the artist is known to match on.
      const { data } = await (item.itemArtist
        ? theirs.eq('song_key', songKey(item.itemName, item.itemArtist))
        : theirs.eq('song_id', item.itemId)).order('listened_at', { ascending: false }).limit(1);
      if (data?.[0]) {
        const row = rowToSongReview(data[0]);
        const again = await fetchUserSongReListens(item.friend.id, [songKey(row.title, row.artist)]);
        if (live) setSong(applySongReListens([row], again ?? [])[0]);
      } else if (!live) {
        return;
      } else if (item.itemArtist) {
        openSongPage(router, { id: item.itemId, title: item.itemName, artist: item.itemArtist, artworkUrl: item.itemImageUrl ?? '' });
      } else {
        // The song page can't be found without an artist: their Top 5 has it.
        router.push({ pathname: '/user-profile', params: { userId: item.friend.id } });
      }
    })();
    return () => { live = false; };
  }, []);
  return <SongReviewCard userId={item.friend.id} review={song} onClose={() => setSong(null)} isDark={colors.isDark} />;
}

const s = StyleSheet.create({
  card:       { borderRadius: 18, padding: PAD, gap: 3 },
  who:        { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 5 },
  mark:       { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  note:       { borderRadius: 12, padding: 10, gap: 7, overflow: 'hidden' },
  noteHead:   { flexDirection: 'row', alignItems: 'center', gap: 9 },
  noteArt:    { width: 36, height: 36, borderRadius: 7 },
  noteRating: { flexDirection: 'row', alignItems: 'center', gap: 5 },
});
