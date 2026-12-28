-- Who still has to hear about a big update (listend-server/updateAnnouncement.js).
-- Read-only function, safe to run more than once.
--
-- p_channel 'push' : has a push token, "Listening reminders" on.
-- p_channel 'email': no push token, confirmed email, not unsubscribed.
-- Both: joined before the release, and not already told (reengagement_pushes
-- has a row of kind p_kind, either channel).
-- p_only_user is for tests: that account counts whether or not it has a token,
-- has been told or joined late, but never if it unsubscribed.
CREATE OR REPLACE FUNCTION public.update_announcement_targets(
  p_kind text,
  p_channel text,
  p_joined_before timestamptz,
  p_only_user uuid DEFAULT NULL
)
RETURNS TABLE (user_id uuid, email text, name text, last_log timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT u.id,
         CASE WHEN p_channel = 'email' THEN u.email::text END,
         COALESCE(NULLIF(btrim(p.display_name), ''), p.username),
         (SELECT max(ua.created_at) FROM user_albums ua WHERE ua.user_id = u.id)
  FROM auth.users u
  JOIN profiles p ON p.id = u.id
  LEFT JOIN email_prefs ep ON ep.user_id = u.id
  WHERE COALESCE(p.reminder_pushes, true)
    AND (p_only_user IS NULL OR u.id = p_only_user)
    AND CASE WHEN p_channel = 'email' THEN
          u.email IS NOT NULL AND u.email_confirmed_at IS NOT NULL AND COALESCE(ep.reminder_emails, true)
          AND (p_only_user IS NOT NULL OR NOT EXISTS (SELECT 1 FROM push_tokens t WHERE t.user_id = u.id))
        ELSE EXISTS (SELECT 1 FROM push_tokens t WHERE t.user_id = u.id) END
    AND (p_only_user IS NOT NULL OR (
          u.created_at < p_joined_before
          AND NOT EXISTS (SELECT 1 FROM reengagement_pushes r WHERE r.user_id = u.id AND r.kind = p_kind)));
$$;

REVOKE ALL ON FUNCTION public.update_announcement_targets(text, text, timestamptz, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_announcement_targets(text, text, timestamptz, uuid) TO service_role;
