-- Year in Review announcement push (listend-server/yearInReviewPush.js).
-- Read-only function, safe to run more than once.
--
-- Everyone the Home banner would show for: 5+ albums logged in p_year, a push
-- token, "Listening reminders" on, and not already sent this year's push
-- (reengagement_pushes kind 'year_in_review_<year>'). album_count goes in
-- the push body.
CREATE OR REPLACE FUNCTION public.year_in_review_push_targets(p_year int, p_only_user uuid DEFAULT NULL)
RETURNS TABLE (user_id uuid, album_count int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT ua.user_id, count(DISTINCT ua.spotify_id)::int
  FROM user_albums ua
  JOIN profiles p ON p.id = ua.user_id
  WHERE ua.listened_at >= make_date(p_year, 1, 1)
    AND ua.listened_at <  make_date(p_year + 1, 1, 1)
    AND COALESCE(p.reminder_pushes, true)
    AND EXISTS (SELECT 1 FROM push_tokens t WHERE t.user_id = ua.user_id)
    AND NOT EXISTS (SELECT 1 FROM reengagement_pushes r
                    WHERE r.user_id = ua.user_id AND r.kind = 'year_in_review_' || p_year)
    AND (p_only_user IS NULL OR ua.user_id = p_only_user)
  GROUP BY ua.user_id
  HAVING count(DISTINCT ua.spotify_id) >= 5;
$$;

REVOKE ALL ON FUNCTION public.year_in_review_push_targets(int, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.year_in_review_push_targets(int, uuid) TO service_role;
