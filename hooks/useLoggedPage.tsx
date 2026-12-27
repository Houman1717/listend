import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { AlbumReviewModal } from '@/components/AlbumReviewModal';
import { useAlbums, type LoggedAlbum } from '@/context/AlbumsContext';
import { useAuth } from '@/context/AuthContext';
import type { AppColors } from '@/hooks/useAppColors';
import { hasReview } from '@/lib/albumReview';
import { effectiveRating } from '@/lib/effectiveRating';
import { libraryFinder } from '@/lib/albumMatch';
import { navigateToAlbum } from '@/lib/navigateToAlbum';
import { reportContent } from '@/lib/reports';
import { supabase } from '@/lib/supabase';
import { fetchAllRows } from '@/lib/supabaseQuery';

type Wanted = { /** Its catalog id, when the page has it. */ id?: string; titles: string[]; artists: string[] };
type Name = { spotify_id: string; title: string; artist: string };
type Person = { username: string; displayName: string | null; avatarUrl: string | null };

/** Whoever's album it was named by: any of its titles with any of its artists. */
function findAny<T extends { title: string; artist: string }>(library: T[], { titles, artists }: Wanted): T | undefined {
  const find = libraryFinder(library);
  for (const title of titles) for (const artist of artists) {
    const hit = find({ title, artist });
    if (hit) return hit;
  }
}

/**
 * Someone's logged page for an album (their rating and review), as their Top 5
 * opens it, for pages that only know the album by name. Leave `userId` out for
 * your own. `open` answers false when they haven't got it logged, so the page
 * can go to the album itself instead.
 */
export function useLoggedPage(userId: string | undefined, colors: Pick<AppColors, 'isDark'>) {
  const router = useRouter();
  const { user } = useAuth();
  const { loggedAlbums } = useAlbums();
  const [album, setAlbum] = useState<LoggedAlbum | null>(null);
  const [person, setPerson] = useState<Person>({ username: '', displayName: null, avatarUrl: null });
  const names = useRef<Promise<Name[] | null> | null>(null);
  const who = userId ?? user?.id;

  useEffect(() => {
    names.current = null;
    if (!who) return;
    let live = true;
    supabase.from('profiles').select('username, display_name, avatar_url').eq('id', who).maybeSingle().then(({ data }) => {
      if (live && data) setPerson({ username: data.username ?? '', displayName: data.display_name, avatarUrl: data.avatar_url });
    });
    return () => { live = false; };
  }, [who]);

  /** Reads their album names ahead of the first press. Yours are already here. */
  const prepare = useCallback(() => {
    if (!userId) return Promise.resolve(null);
    return (names.current ??= fetchAllRows<Name>((from, to) => supabase
      .from('user_albums')
      .select('spotify_id, title, artist')
      .eq('user_id', userId)
      .not('listened_at', 'is', null)
      .order('spotify_id')
      .range(from, to), 20).then(rows => {
        if (!rows) names.current = null;
        return rows;
      }));
  }, [userId]);

  const open = useCallback(async (wanted: Wanted): Promise<boolean> => {
    if (!userId) {
      const own = loggedAlbums.find(a => a.id === wanted.id) ?? findAny(loggedAlbums, wanted);
      if (own) setAlbum(own);
      return !!own;
    }
    const theirs = (await prepare()) ?? [];
    const hit = theirs.find(a => a.spotify_id === wanted.id) ?? findAny(theirs, wanted);
    if (!hit) return false;
    const [{ data: row }, { data: again }] = await Promise.all([
      supabase.from('user_albums').select('spotify_id, title, artist, year, rating, review, listened_at, artwork_url')
        .eq('user_id', userId).eq('spotify_id', hit.spotify_id).limit(1).maybeSingle(),
      // The latest re-listen's rating and review stand in for the first ones.
      supabase.from('re_listens').select('rating, review')
        .eq('user_id', userId).eq('spotify_id', hit.spotify_id).order('listened_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!row) return false;
    setAlbum({
      id: row.spotify_id, title: row.title, artist: row.artist, year: row.year ?? 0,
      rating: row.rating ?? 0, review: row.review ?? '',
      lastRating: again?.rating ?? undefined, lastReview: again?.review ?? undefined,
      dateLogged: row.listened_at ?? '', artworkUrl: row.artwork_url ?? undefined, coverColor: '#2a1e14',
    });
    return true;
  }, [userId, loggedAlbums, prepare]);

  /** For pages that already hold the person's own copy of the album. False when there's no rating or review to show. */
  const show = useCallback((own: LoggedAlbum): boolean => {
    // Not every page loads what someone wrote on a re-listen, so read it again.
    const again = !!userId && (own.reListenCount ?? 0) > 0;
    if (!again && !hasReview(own) && effectiveRating(own) === 0) return false;
    if (again) open({ id: own.id, titles: [own.title], artists: [own.artist] }).catch(() => false).then(ok => { if (!ok) setAlbum(own); });
    else setAlbum(own);
    return true;
  }, [userId, open]);

  const close = () => setAlbum(null);
  const page = album && who ? (
    <AlbumReviewModal
      album={album}
      reviewUserId={who}
      username={person.username}
      displayName={person.displayName}
      avatarUrl={person.avatarUrl}
      onClose={close}
      onAlbumPress={() => { close(); navigateToAlbum(router, album); }}
      isDark={colors.isDark}
      colors={colors}
      isOwner={!userId}
      onEdit={userId ? undefined : () => { close(); navigateToAlbum(router, album, { edit: true }); }}
      onReport={userId ? () => reportContent({ contentType: 'review', contentId: `${userId}_${album.id}`, reportedUser: userId, label: 'review' }) : undefined}
    />
  ) : null;

  return { open, show, prepare, page };
}
