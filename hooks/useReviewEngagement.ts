import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { fetchAllRowsIn } from '@/lib/supabaseQuery';
import { fetchReviewComments, insertReviewComment, countReviewComments } from '@/lib/reviewComments';
import { reviewOwnerId } from '@/lib/reviewTargets';
import type { ReviewComment } from '@/components/ReviewComments';

export type LikeState = { liked: boolean; count: number };

export type ReviewEngagement = {
  likeState:    (targetId: string) => LikeState;
  /** Loaded comments' length once a review's comments are open, else the fetched count. */
  commentCount: (targetId: string) => number;
  comments:     (targetId: string) => ReviewComment[];
  toggleLike:   (targetId: string) => void;
  loadComments: (targetId: string) => void;
  addComment:   (targetId: string, body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null, handle?: string) => void;
};

const NO_LIKES: LikeState = { liked: false, count: 0 };

/**
 * Likes + comments for a set of review target ids (`likes` target_type 'review'
 * and `review_comments`) — the same rows album reviews use, so notifications,
 * comment likes and moderation all work unchanged. Built for song reviews;
 * album-detail still keeps its own copy of this logic.
 *
 * Likes and comment counts load independently: either failing leaves what's
 * shown rather than blanking the section.
 */
export function useReviewEngagement(targetIds: string[]): ReviewEngagement {
  const { user } = useAuth();
  const [likes, setLikes]               = useState<Map<string, LikeState>>(new Map());
  const [commentCounts, setCommentCounts] = useState<Map<string, number>>(new Map());
  const [comments, setComments]         = useState<Map<string, ReviewComment[]>>(new Map());
  const likesRef       = useRef(likes);
  likesRef.current     = likes;
  const pendingLikes   = useRef(new Set<string>());
  const loadingComments = useRef(new Set<string>());
  const idsKey = [...new Set(targetIds)].sort().join('\n');

  useEffect(() => {
    const ids = idsKey ? idsKey.split('\n') : [];
    if (ids.length === 0) return;
    let cancelled = false;
    Promise.allSettled([
      fetchAllRowsIn<any>(ids, (chunk, from, to) => supabase
        .from('likes')
        .select('user_id, target_id')
        .eq('target_type', 'review')
        .in('target_id', chunk)
        .range(from, to), 5),
      countReviewComments(ids),
    ]).then(([likesRes, countsRes]) => {
      if (cancelled) return;
      if (likesRes.status === 'fulfilled' && likesRes.value) {
        const fresh = new Map<string, LikeState>();
        for (const l of likesRes.value) {
          const st = fresh.get(l.target_id) ?? { liked: false, count: 0 };
          fresh.set(l.target_id, { count: st.count + 1, liked: st.liked || l.user_id === user?.id });
        }
        setLikes(prev => {
          const m = new Map(prev);
          // A toggle still in flight wins over what the read saw.
          for (const id of ids) if (!pendingLikes.current.has(id)) m.set(id, fresh.get(id) ?? NO_LIKES);
          return m;
        });
      }
      if (countsRes.status === 'fulfilled') {
        setCommentCounts(prev => {
          const m = new Map(prev);
          for (const id of ids) m.set(id, countsRes.value.get(id) ?? 0);
          return m;
        });
      }
    });
    return () => { cancelled = true; };
  }, [idsKey, user?.id]);

  const toggleLike = useCallback((targetId: string) => {
    const ownerId = reviewOwnerId(targetId);
    if (!user || !ownerId || ownerId === user.id) return;
    if (pendingLikes.current.has(targetId)) return; // previous tap still in flight
    pendingLikes.current.add(targetId);

    const before   = likesRef.current.get(targetId) ?? NO_LIKES;
    const wasLiked = before.liked;
    setLikes(prev => new Map(prev).set(targetId, {
      liked: !wasLiked,
      count: Math.max(0, before.count + (wasLiked ? -1 : 1)),
    }));
    const revert = () => setLikes(prev => new Map(prev).set(targetId, before));

    const op = wasLiked
      ? supabase.from('likes').delete()
          .eq('user_id', user.id).eq('target_type', 'review').eq('target_id', targetId)
      : supabase.from('likes').insert({
          user_id: user.id, target_type: 'review', target_id: targetId, target_owner_id: ownerId,
        });
    Promise.resolve(op).then(({ error }) => {
      if (error) {
        console.error('[reviewEngagement] like toggle error:', error.message);
        revert();
        return;
      }
      if (!wasLiked) {
        supabase.from('notifications').insert({
          user_id: ownerId, type: 'like_review', actor_id: user.id, target_id: targetId,
        }).then(({ error: e }) => { if (e) console.error('[reviewEngagement] like notification error:', e.message); });
      }
    }, (e) => {
      console.error('[reviewEngagement] like toggle error:', e);
      revert();
    }).finally(() => pendingLikes.current.delete(targetId));
  }, [user?.id]);

  const loadComments = useCallback((targetId: string) => {
    if (loadingComments.current.has(targetId)) return;
    loadingComments.current.add(targetId);
    fetchReviewComments(targetId).then(fetched => {
      setComments(prev => {
        const m = new Map(prev);
        // Keep anything posted while the read was in flight.
        const seen = new Set(fetched.map(c => c.id));
        const local = (m.get(targetId) ?? []).filter(c => !seen.has(c.id));
        m.set(targetId, [...fetched, ...local]);
        return m;
      });
    }).catch(e => {
      console.error('[reviewEngagement] comments load error:', e);
      loadingComments.current.delete(targetId); // let a later open retry
    });
  }, []);

  const addComment = useCallback((targetId: string, body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null, handle?: string) => {
    if (!user?.id) return;
    const tempId = `local_${Date.now()}`;
    const optimistic: ReviewComment = {
      id:              tempId,
      reviewId:        targetId,
      parentCommentId: parentId ?? null,
      replyToUsername: replyToUsername ?? null,
      userId:          user.id,
      username:        username ?? 'me',
      handle:          handle ?? '@me',
      avatarUrl:       avatarUrl ?? null,
      body,
      createdAt:       'just now',
    };
    setComments(prev => new Map(prev).set(targetId, [...(prev.get(targetId) ?? []), optimistic]));
    insertReviewComment(targetId, user.id, body, parentId ?? null).then(realId => {
      setComments(prev => {
        const list = prev.get(targetId) ?? [];
        return new Map(prev).set(targetId, realId
          ? list.map(c => c.id === tempId ? { ...c, id: realId } : c)
          : list.filter(c => c.id !== tempId));
      });
    });
  }, [user?.id]);

  return {
    likeState:    (id) => likes.get(id) ?? NO_LIKES,
    commentCount: (id) => comments.get(id)?.length ?? commentCounts.get(id) ?? 0,
    comments:     (id) => comments.get(id) ?? [],
    toggleLike,
    loadComments,
    addComment,
  };
}
