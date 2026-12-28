import { fetchBlockedIds } from '@/lib/blocks';
import { canonicalReviewId, isSongReviewId } from '@/lib/reviewTargets';
import { supabase } from '@/lib/supabase';
import { fetchAllRowsIn } from '@/lib/supabaseQuery';
import { handleOrName, nameOrHandle } from '@/lib/userHandle';

export type Liker = { id: string; username: string | null; name: string; handle: string; avatarUrl: string | null; isPro: boolean };

/**
 * Who liked a review, newest first, likes on its re-listens included. People
 * you've blocked, or who blocked you, are left out. Null if it can't be read.
 */
export async function fetchReviewLikers(targetId: string, viewerId: string | null): Promise<Liker[] | null> {
  const id = canonicalReviewId(targetId);
  const read = () => supabase.from('likes').select('user_id, target_id, created_at').eq('target_type', 'review').order('created_at', { ascending: false }).limit(1000);
  const [own, again, blocked] = await Promise.all([
    read().eq('target_id', id),
    isSongReviewId(id) ? { data: [], error: null } : read().like('target_id', `relisten_${id}_%`),
    fetchBlockedIds(viewerId),
  ]);
  if (own.error || again.error) return null;

  type Row = { user_id: string; target_id: string; created_at: string };
  const rows = ([...(own.data ?? []), ...(again.data ?? [])] as Row[])
    .filter(r => canonicalReviewId(r.target_id) === id && !blocked.has(r.user_id))
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const ids = [...new Set(rows.map(r => r.user_id))];
  if (ids.length === 0) return [];

  type Profile = { id: string; username: string | null; display_name: string | null; avatar_url: string | null; is_pro: boolean | null };
  const profiles = await fetchAllRowsIn<Profile>(ids, (chunk, from, to) =>
    supabase.from('profiles').select('id, username, display_name, avatar_url, is_pro').in('id', chunk).range(from, to), 5);
  if (!profiles) return null;
  const byId = new Map(profiles.map(p => [p.id, p]));
  return ids.flatMap(uid => {
    const p = byId.get(uid);
    return p ? [{
      id: uid,
      username: p.username,
      name: nameOrHandle(p.display_name, p.username, uid),
      handle: handleOrName(p.username, p.display_name, uid),
      avatarUrl: p.avatar_url,
      isPro: !!p.is_pro,
    }] : [];
  });
}
