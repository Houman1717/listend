import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import type { ReviewComment } from '@/components/ReviewComments';
import { useAuth } from '@/context/AuthContext';
import {
  addReviewComment, getCommentCount, getLikes, getThread, listenToReviews, loadReviews, loadThread,
  setReviewLike, setReviewViewer, type LikeState,
} from '@/lib/reviewSocial';
import { canonicalReviewId } from '@/lib/reviewTargets';

export type ReviewSocial = {
  /** `shown` is a count that came with the list, for until the real one is read. */
  likeState:    (id: string, shown?: number) => LikeState;
  commentCount: (id: string, shown?: number) => number;
  comments:     (id: string) => ReviewComment[];
  toggleLike:   (id: string, shown?: number) => void;
  loadComments: (id: string) => void;
  addComment:   (id: string, body: string, parentId?: string | null, username?: string, replyToUsername?: string, avatarUrl?: string | null, handle?: string) => void;
  refresh:      () => void;
};

/**
 * Likes and comments on reviews (albums and songs), shared by every screen: see
 * lib/reviewSocial. `ids` are read when the screen opens and whenever it's come
 * back to. The object changes when any review it has been asked about does.
 */
export function useReviewSocial(ids: string[]): ReviewSocial {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [version, changed] = useReducer((n: number) => n + 1, 0);
  const asked = useRef(new Set<string>());
  const idsKey = [...new Set(ids.filter(Boolean).map(canonicalReviewId))].join('\n');

  useEffect(() => {
    setReviewViewer(userId);
    return listenToReviews({ ids: asked.current, onChange: changed });
  }, [userId]);

  useFocusEffect(useCallback(() => {
    setReviewViewer(userId);
    if (idsKey) loadReviews(idsKey.split('\n'));
  }, [idsKey, userId]));

  return useMemo(() => {
    const ask = (id: string) => { const c = canonicalReviewId(id); asked.current.add(c); return c; };
    const likeState = (id: string, shown = 0) => getLikes(ask(id)) ?? { liked: false, count: shown };
    return {
      likeState,
      commentCount: (id, shown = 0) => getCommentCount(ask(id)) ?? shown,
      comments:     id => getThread(ask(id)) ?? [],
      toggleLike:   (id, shown) => { setReviewLike(id, !likeState(id).liked, shown); },
      loadComments: id => { loadThread(id); },
      addComment:   (id, body, parentId, username, replyToUsername, avatarUrl, handle) => {
        addReviewComment(id, {
          body, parentCommentId: parentId ?? null, replyToUsername: replyToUsername ?? null,
          username: username ?? 'me', handle: handle ?? (username ? `@${username}` : 'You'), avatarUrl: avatarUrl ?? null,
        });
      },
      refresh: () => { if (idsKey) loadReviews(idsKey.split('\n'), true); },
    };
  // version: the readers above look at the shared store, so it's what makes them new.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, idsKey]);
}
