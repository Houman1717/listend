import { ListenHistorySheet } from '@/components/ListenHistorySheet';
import { supabase } from '@/lib/supabase';

// Every listen of one album — the first log plus each re-listen — newest
// first. Shared by the Re-listend screen and the album page.

// ─── Types ────────────────────────────────────────────────────────────────────

export type SessionEntry = {
  listenedAt: string;
  rating: number;
  review?: string;
  isOriginal: boolean;
  reListenIndex?: number;
};

export type AlbumHistoryData = {
  album: HistoryAlbum;
  entries: SessionEntry[];
};

/** What the sheet shows about the album. LoggedAlbum fits. */
export type HistoryAlbum = {
  id:          string;
  title:       string;
  artist:      string;
  year:        number;
  artworkUrl?: string;
  coverColor?: string;
};

/** One user's listens of an album, newest first. Null on failure. */
export async function fetchAlbumListenHistory(userId: string, albumId: string): Promise<SessionEntry[] | null> {
  try {
    const [{ data: userAlbumData }, { data: reListenData }] = await Promise.all([
      supabase
        .from('user_albums')
        .select('rating, review, listened_at')
        .eq('user_id', userId)
        .eq('spotify_id', albumId)
        .single(),
      supabase
        .from('re_listens')
        .select('rating, review, listened_at')
        .eq('user_id', userId)
        .eq('spotify_id', albumId)
        .order('listened_at', { ascending: true }),
    ]);

    const entries: SessionEntry[] = [];

    // Find the earliest date to mark as "First listen"
    // The original first listen is stored in user_albums with the earliest listened_at
    // Re-listens are in re_listens table, sorted ascending
    const allDates: { listenedAt: string; rating: number; review?: string; isReListen: boolean }[] = [];

    if (userAlbumData) {
      allDates.push({
        listenedAt: userAlbumData.listened_at ?? new Date().toISOString(),
        rating:     userAlbumData.rating ?? 0,
        review:     userAlbumData.review ?? undefined,
        isReListen: false,
      });
    }

    if (reListenData) {
      const seenDates = new Set<string>();
      for (const r of reListenData) {
        const key = r.listened_at ?? '';
        if (seenDates.has(key)) continue;
        seenDates.add(key);
        allDates.push({
          listenedAt: r.listened_at ?? new Date().toISOString(),
          rating:     r.rating ?? 0,
          review:     r.review ?? undefined,
          isReListen: true,
        });
      }
    }

    // Sort all by date ascending to determine first listen
    allDates.sort((a, b) => new Date(a.listenedAt).getTime() - new Date(b.listenedAt).getTime());

    let reListenIndex = 0;
    const firstDate = allDates[0]?.listenedAt;

    for (const entry of allDates) {
      const isOriginal = entry.listenedAt === firstDate && !entry.isReListen;
      if (!isOriginal) reListenIndex++;
      entries.push({
        listenedAt:    entry.listenedAt,
        rating:        entry.rating,
        review:        entry.review,
        isOriginal,
        reListenIndex: isOriginal ? undefined : reListenIndex,
      });
    }

    // Sort descending for display (most recent first)
    entries.sort((a, b) => new Date(b.listenedAt).getTime() - new Date(a.listenedAt).getTime());

    // Re-number reListenIndex in descending order
    let descIndex = entries.filter(e => !e.isOriginal).length;
    for (const entry of entries) {
      if (!entry.isOriginal) {
        entry.reListenIndex = descIndex--;
      }
    }

    return entries;
  } catch (err) {
    console.error('[AlbumListenHistory] fetch error:', err);
    return null;
  }
}

/** Entries after deleting one re-listen, re-numbered. */
export function withoutEntry(entries: SessionEntry[], entry: SessionEntry): SessionEntry[] {
  const remaining = entries.filter(e => e.listenedAt !== entry.listenedAt);
  let idx = remaining.filter(e => !e.isOriginal).length;
  return remaining.map(e => e.isOriginal ? e : { ...e, reListenIndex: idx-- });
}

// ─── History Modal ─────────────────────────────────────────────────────────────

export function AlbumListenHistoryModal({ data, isDark, colors, onClose, onAlbumPress, onDeleteEntry }: {
  data: AlbumHistoryData;
  isDark: boolean;
  /** The page's own colours, not the cover's. */
  colors: { background: string; text: string };
  onClose: () => void;
  onAlbumPress: () => void;
  onDeleteEntry?: (entry: SessionEntry) => void;
}) {
  const { album, entries } = data;
  return (
    <ListenHistorySheet
      artworkUrl={album.artworkUrl}
      title={album.title}
      artist={album.artist}
      entries={entries.map((entry, i) => ({
        key:        `${entry.listenedAt}:${i}`,
        label:      entry.isOriginal ? 'First listen' : `Re-listen #${entry.reListenIndex}`,
        rating:     entry.rating,
        review:     entry.review,
        listenedAt: entry.listenedAt,
        onDelete:   !entry.isOriginal && onDeleteEntry ? () => onDeleteEntry(entry) : undefined,
      }))}
      isDark={isDark}
      colors={colors}
      onClose={onClose}
      onPress={onAlbumPress}
    />
  );
}
