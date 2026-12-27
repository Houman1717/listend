// Likes and comments on reviews, kept once for the whole app.
//
// Every screen used to keep its own copy, so a review liked on the album page
// still read 0 on Home. Screens now read these through useReviewSocial, and a
// like or comment made on one shows on all of them at once.
//
// One person's review of an album is one thread, however many times they've
// listened: likes on a re-listen (`relisten_…`) count with the original's, the
// way song reviews already work.

import type { ReviewComment } from '@/components/ReviewComments';
import { fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
import { canonicalReviewId, isSongReviewId, reviewOwnerId } from '@/lib/reviewTargets';
import { supabase } from '@/lib/supabase';
import { fetchAllRows, fetchAllRowsIn } from '@/lib/supabaseQuery';

export type LikeState = { liked: boolean; count: number };

const likes         = new Map<string, LikeState>();
const commentCounts = new Map<string, number>();
const threads       = new Map<string, ReviewComment[]>();
/** When each review's numbers were last read. */
const readAt        = new Map<string, number>();
/** When you last changed each one, so a read already on its way can't undo it. */
const likedAt       = new Map<string, number>();
const commentedAt   = new Map<string, number>();
const saving        = new Set<string>();
let viewer: string | null = null;

// ─── Listening ────────────────────────────────────────────────────────────────

type Listener = { ids: Set<string>; onChange: () => void };
const listeners = new Set<Listener>();

export function listenToReviews(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function changed(ids: Iterable<string>) {
  const list = [...ids];
  for (const l of [...listeners]) if (list.some(id => l.ids.has(id))) l.onChange();
}

/** Someone else signed in: none of the hearts are theirs. */
export function setReviewViewer(userId: string | null) {
  if (userId === viewer) return;
  viewer = userId;
  const ids = [...likes.keys(), ...threads.keys()];
  for (const m of [likes, commentCounts, threads, readAt, likedAt, commentedAt]) m.clear();
  saving.clear();
  changed(ids);
}

// ─── Reading ──────────────────────────────────────────────────────────────────

export const getLikes        = (id: string) => likes.get(id);
export const getCommentCount = (id: string) => commentCounts.get(id);
export const getThread       = (id: string) => threads.get(id);

/** Past this many reviews by one person, it's quicker to ask for all of theirs. */
const WHOLE_LIBRARY = 60;

async function readLikeRows(ids: string[], owners: string[]) {
  type Row = { user_id: string; target_id: string };
  const rows = () => supabase.from('likes').select('user_id, target_id').eq('target_type', 'review');
  if (owners.length === 1 && ids.length > WHOLE_LIBRARY) {
    return fetchAllRows<Row>((from, to) => rows().eq('target_owner_id', owners[0]).range(from, to), 20);
  }
  const [own, again] = await Promise.all([
    fetchAllRowsIn<Row>(ids, (chunk, from, to) => rows().in('target_id', chunk).range(from, to), 5),
    fetchAllRowsIn<Row>(owners, (chunk, from, to) => rows().in('target_owner_id', chunk).like('target_id', 'relisten_%').range(from, to), 5),
  ]);
  return own && again && [...own, ...again];
}

async function readCommentRows(ids: string[], owners: string[]) {
  type Row = { review_id: string };
  const rows = () => supabase.from('review_comments').select('review_id');
  if (owners.length === 1 && ids.length > WHOLE_LIBRARY) {
    return fetchAllRows<Row>((from, to) => rows().like('review_id', `%${owners[0]}%`).range(from, to), 20);
  }
  const [own, again] = await Promise.all([
    fetchAllRowsIn<Row>(ids, (chunk, from, to) => rows().in('review_id', chunk).range(from, to), 5),
    fetchAllRowsIn<Row>(owners, (chunk, from, to) => rows().or(chunk.map(o => `review_id.like.relisten_${o}_*`).join(',')).range(from, to), 5),
  ]);
  return own && again && [...own, ...again];
}

/** Reads the real numbers. Ones read in the last few seconds are left alone unless `force`. */
export async function loadReviews(targetIds: string[], force = false): Promise<void> {
  const started = Date.now();
  const forWhom = viewer;
  const ids = [...new Set(targetIds.filter(Boolean).map(canonicalReviewId))]
    .filter(id => force || started - (readAt.get(id) ?? 0) > 10_000);
  if (ids.length === 0) return;
  for (const id of ids) readAt.set(id, started);
  const owners = [...new Set(ids.map(reviewOwnerId).filter((o): o is string => !!o))];

  // Separately, so either one failing leaves what's shown rather than zeroing it.
  await Promise.all([
    readLikeRows(ids, owners).catch(() => null).then(rows => {
      if (viewer !== forWhom) return;
      if (!rows) { for (const id of ids) readAt.delete(id); return; }
      const people = new Map<string, Set<string>>();
      for (const r of rows) {
        const id = canonicalReviewId(r.target_id);
        people.set(id, (people.get(id) ?? new Set()).add(r.user_id));
      }
      for (const id of ids) {
        if (saving.has(id) || (likedAt.get(id) ?? 0) >= started) continue;
        const who = people.get(id);
        likes.set(id, { count: who?.size ?? 0, liked: !!viewer && !!who?.has(viewer) });
      }
      changed(ids);
    }),
    readCommentRows(ids, owners).catch(() => null).then(rows => {
      if (!rows || viewer !== forWhom) return;
      const counts = new Map<string, number>();
      for (const r of rows) {
        const id = canonicalReviewId(r.review_id);
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      for (const id of ids) if ((commentedAt.get(id) ?? 0) < started) commentCounts.set(id, counts.get(id) ?? 0);
      changed(ids);
    }),
  ]);
}

/** Numbers that came with a list from the server. Never replaces ones read here lately. */
export function seedReviews(rows: { id: string; liked: boolean; likeCount: number; commentCount?: number }[]) {
  const now = Date.now();
  const ids: string[] = [];
  for (const r of rows) {
    const id = canonicalReviewId(r.id);
    // The server's list can be half an hour old, so your own changes win for longer.
    if (now - (readAt.get(id) ?? 0) < 5 * 60_000 || now - Math.max(likedAt.get(id) ?? 0, commentedAt.get(id) ?? 0) < 35 * 60_000) continue;
    likes.set(id, { liked: r.liked, count: r.likeCount });
    if (r.commentCount !== undefined) commentCounts.set(id, r.commentCount);
    ids.push(id);
  }
  changed(ids);
}

// ─── Liking ───────────────────────────────────────────────────────────────────

/** Likes or unlikes a review. `shown` is the count on screen, for one not read yet. */
export async function setReviewLike(targetId: string, on: boolean, shown = 0): Promise<void> {
  const id = canonicalReviewId(targetId);
  const me = viewer;
  const owner = reviewOwnerId(id);
  if (!me || !owner || saving.has(id)) return; // one tap at a time
  const known = likes.get(id);
  const before = known ?? { liked: !on, count: shown };
  if (before.liked === on) return;

  const put = (state: LikeState) => { likes.set(id, state); likedAt.set(id, Date.now()); changed([id]); };
  saving.add(id);
  put({ liked: on, count: Math.max(0, before.count + (on ? 1 : -1)) });
  let ok = false;
  try {
    if (on) {
      const { error } = await supabase.from('likes').insert({ user_id: me, target_type: 'review', target_id: id, target_owner_id: owner });
      // 23505: already liked, so the filled heart is right.
      ok = !error || error.code === '23505';
      if (!error && owner !== me) {
        supabase.from('notifications').insert({ user_id: owner, type: 'like_review', actor_id: me, target_id: id })
          .then(({ error: e }) => { if (e) console.error('[reviewSocial] notification error:', e.message); });
      }
      if (!ok) console.error('[reviewSocial] like error:', error?.message);
    } else {
      const mine = () => supabase.from('likes');
      // A like left on one of their re-listens goes too, or the heart would come back.
      const again = isSongReviewId(id) ? { data: [], error: null }
        : await mine().select('target_id').eq('user_id', me).eq('target_type', 'review').eq('target_owner_id', owner).like('target_id', 'relisten_%');
      const targets = [id, ...((again.data ?? []) as { target_id: string }[]).map(r => r.target_id).filter(t => canonicalReviewId(t) === id)];
      const { error } = again.error ? again : await mine().delete().eq('user_id', me).eq('target_type', 'review').in('target_id', targets);
      ok = !error;
      if (error) console.error('[reviewSocial] unlike error:', error.message);
    }
  } catch (e) {
    console.error('[reviewSocial] like error:', e);
  }
  saving.delete(id);
  if (viewer !== me) return;
  if (!ok) put(before);
  else likedAt.set(id, Date.now());
  if (!known) loadReviews([id], true);
}

// ─── Comments ─────────────────────────────────────────────────────────────────

const isUnsaved = (c: ReviewComment) => c.id.startsWith('local_');

function putThread(id: string, list: ReviewComment[]) {
  threads.set(id, list);
  commentCounts.set(id, list.length);
  changed([id]);
}

/** Reads a review's comments. Any already here stay up while it does. */
export async function loadThread(targetId: string): Promise<void> {
  const id = canonicalReviewId(targetId);
  const started = Date.now();
  const forWhom = viewer;
  try {
    const saved = await fetchReviewComments(id);
    if (viewer !== forWhom) return;
    const seen = new Set(saved.map(c => c.id));
    // Keep what was posted while this was loading.
    const mine = (threads.get(id) ?? []).filter(c => !seen.has(c.id) && (isUnsaved(c) || (commentedAt.get(id) ?? 0) >= started));
    putThread(id, [...saved, ...mine]);
  } catch (e) {
    console.error('[reviewSocial] comments error:', e);
  }
}

let localId = 0;

export async function addReviewComment(targetId: string, comment: Pick<ReviewComment, 'body' | 'parentCommentId' | 'replyToUsername' | 'username' | 'handle' | 'avatarUrl'>): Promise<void> {
  const id = canonicalReviewId(targetId);
  const me = viewer;
  if (!me) return;
  const tempId = `local_${Date.now()}_${localId++}`;
  // A thread that hasn't loaded still has its count.
  const count = Math.max(commentCounts.get(id) ?? 0, threads.get(id)?.length ?? 0);
  threads.set(id, [...(threads.get(id) ?? []), { ...comment, id: tempId, reviewId: id, userId: me, createdAt: 'just now' }]);
  commentCounts.set(id, count + 1);
  commentedAt.set(id, Date.now());
  changed([id]);

  const realId = await insertReviewComment(id, me, comment.body, comment.parentCommentId ?? null).catch(() => null);
  if (viewer !== me) return;
  commentedAt.set(id, Date.now());
  const list = threads.get(id) ?? [];
  if (realId) {
    const there = list.some(c => c.id === realId);
    threads.set(id, there ? list.filter(c => c.id !== tempId) : list.map(c => (c.id === tempId ? { ...c, id: realId } : c)));
  } else {
    // It didn't save, so it shouldn't look like it did.
    threads.set(id, list.filter(c => c.id !== tempId));
    commentCounts.set(id, Math.max(0, (commentCounts.get(id) ?? 1) - 1));
  }
  changed([id]);
}
