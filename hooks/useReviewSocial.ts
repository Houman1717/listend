import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReviewComment } from '@/components/ReviewComments';
import { countReviewComments, fetchReviewComments, insertReviewComment } from '@/lib/reviewComments';
import { reviewOwnerId } from '@/lib/reviewTargets';
import { supabase } from '@/lib/supabase';

/** Likes and comments for a list of album reviews: real counts, and both saved. */
export function useReviewSocial(ids: string[], userId?: string) {
  const [liked, setLiked] = useState<Set<string>>(new Set());
  const [likeCounts, setLikeCounts] = useState<Map<string, number>>(new Map());
  const [commentCounts, setCommentCounts] = useState<Map<string, number>>(new Map());
  const [comments, setComments] = useState<Map<string, ReviewComment[]>>(new Map());
  const pending = useRef<Set<string>>(new Set());

  const idsKey = ids.join(',');
  useEffect(() => {
    if (!userId || ids.length === 0) return;
    let cancelled = false;
    supabase.from('likes').select('target_id, user_id')
      .eq('target_type', 'review').in('target_id', ids)
      .then(({ data }) => {
        if (cancelled || !data) return;
        const counts = new Map<string, number>();
        const mine = new Set<string>();
        for (const r of data as { target_id: string; user_id: string }[]) {
          counts.set(r.target_id, (counts.get(r.target_id) ?? 0) + 1);
          if (r.user_id === userId) mine.add(r.target_id);
        }
        setLikeCounts(counts);
        setLiked(mine);
      });
    countReviewComments(ids).then(counts => { if (!cancelled) setCommentCounts(counts); }).catch(() => {});
    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, userId]);

  const show = useCallback((id: string, on: boolean) => {
    setLiked(prev => { const n = new Set(prev); if (on) n.add(id); else n.delete(id); return n; });
    setLikeCounts(prev => new Map(prev).set(id, Math.max(0, (prev.get(id) ?? 0) + (on ? 1 : -1))));
  }, []);

  async function toggleLike(id: string) {
    if (!userId || pending.current.has(id)) return; // one toggle per review at a time
    const ownerId = reviewOwnerId(id);
    if (!ownerId) return;
    pending.current.add(id);
    const wasLiked = liked.has(id);
    show(id, !wasLiked);
    try {
      if (wasLiked) {
        const { error } = await supabase.from('likes').delete()
          .eq('user_id', userId).eq('target_type', 'review').eq('target_id', id);
        if (error) show(id, true);
      } else {
        const { error } = await supabase.from('likes').insert({
          user_id: userId, target_type: 'review', target_id: id, target_owner_id: ownerId,
        });
        // 23505: already liked on the server, so the filled heart is right.
        if (error && error.code !== '23505') show(id, false);
        else if (!error && ownerId !== userId) {
          const { error: notifErr } = await supabase.from('notifications').insert({
            user_id: ownerId, type: 'like_review', actor_id: userId, target_id: id,
          });
          if (notifErr) console.error('[useReviewSocial] notification error:', notifErr.message);
        }
      }
    } finally {
      pending.current.delete(id);
    }
  }

  function loadComments(id: string) {
    if (comments.has(id)) return;
    fetchReviewComments(id).then(list => {
      setComments(prev => (prev.has(id) ? prev : new Map(prev).set(id, list)));
    });
  }

  function addComment(id: string, body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null, handle?: string) {
    if (!userId) return;
    const tempId = `local_${Date.now()}`;
    const comment: ReviewComment = {
      id: tempId, reviewId: id, userId, body,
      parentCommentId: parentId ?? null,
      replyToUsername: replyToUsername ?? null,
      username: username ?? 'me', handle: handle ?? '@me',
      avatarUrl: avatarUrl ?? null, createdAt: 'just now',
    };
    setComments(prev => new Map(prev).set(id, [...(prev.get(id) ?? []), comment]));
    insertReviewComment(id, userId, body, parentId ?? null).then(realId => {
      if (!realId) return;
      setComments(prev => new Map(prev).set(id, (prev.get(id) ?? []).map(c => (c.id === tempId ? { ...c, id: realId } : c))));
    });
  }

  return {
    liked, toggleLike, loadComments, addComment,
    likeCount: (id: string) => likeCounts.get(id) ?? 0,
    comments: (id: string) => comments.get(id) ?? [],
    commentCount: (id: string) => comments.get(id)?.length ?? commentCounts.get(id) ?? 0,
  };
}
