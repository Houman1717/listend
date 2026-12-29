import { supabase } from '@/lib/supabase';

/**
 * The position that puts new items after everything already in a playlist.
 * Counting the items isn't enough: taking some out leaves gaps, so the last
 * one can sit at a higher position than the count and new items would land in
 * front of it. Falls back to the count if the read fails.
 */
export async function nextPlaylistPosition(
  table: 'playlist_albums' | 'song_playlist_items',
  playlistId: string,
  count: number,
): Promise<number> {
  const { data } = await supabase
    .from(table)
    .select('position')
    .eq('playlist_id', playlistId)
    .order('position', { ascending: false })
    .limit(1);
  return Math.max(count, ((data?.[0] as any)?.position ?? -1) + 1);
}
