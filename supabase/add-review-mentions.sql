-- ─── @mentions in reviews ────────────────────────────────────────────────────
--
-- 1. Allow notifications.type = 'mention'.
-- 2. resolve_mentions(names) — which typed @names are real accounts. The app
--    uses it to decide which @names in a review are tappable.
-- 3. Triggers on the four review tables that notify people newly mentioned.
--    Server-side so every path that saves a review is covered.
--
-- The existing notifications INSERT webhook sends the push. `detail` is always
-- filled in, so app versions that predate 'mention' still show the right line.
--
-- Keep the @name rules in step with lib/mentions.ts. Safe to re-run.
-- ─────────────────────────────────────────────────────────────────────────────

DO $$
DECLARE
  def TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def
    FROM pg_constraint
   WHERE conname = 'notifications_type_check'
     AND conrelid = 'public.notifications'::regclass;

  IF def IS NOT NULL AND position('''mention''' IN def) = 0 THEN
    ALTER TABLE notifications DROP CONSTRAINT notifications_type_check;
    EXECUTE 'ALTER TABLE notifications ADD CONSTRAINT notifications_type_check '
         || replace(def, 'ARRAY[', 'ARRAY[''mention''::text, ');
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS profiles_username_lower_idx ON public.profiles (lower(username));

CREATE INDEX IF NOT EXISTS notifications_mention_actor_idx
  ON public.notifications (actor_id, created_at) WHERE type = 'mention';

-- Exact username first. Otherwise ignore case, but only when that is
-- unambiguous: some older usernames differ only by case.
CREATE OR REPLACE FUNCTION public.resolve_mentions(p_names text[])
RETURNS TABLE (name text, user_id uuid, username text)
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $$
  SELECT n.name, m.id, m.username
  FROM (SELECT DISTINCT u AS name FROM unnest(p_names[1:200]) u) n
  CROSS JOIN LATERAL (
    SELECT p.id, p.username,
           p.username = n.name AS exact,
           count(*) OVER () AS matches
    FROM profiles p
    WHERE lower(p.username) = lower(n.name)
    ORDER BY (p.username = n.name) DESC
    LIMIT 1
  ) m
  WHERE m.exact OR m.matches = 1;
$$;

REVOKE ALL ON FUNCTION public.resolve_mentions(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_mentions(text[]) TO authenticated, service_role;

-- Everyone @mentioned in a text. Usernames may contain . + -, so "@sam." and
-- "@sam...great" are tried as written, then without the trailing punctuation,
-- then up to the first of those characters.
CREATE OR REPLACE FUNCTION public.mentioned_user_ids(p_text text)
RETURNS SETOF uuid
LANGUAGE sql STABLE
SET search_path TO 'public'
AS $$
  WITH tokens AS (
    SELECT DISTINCT t.m[1] AS raw
    FROM regexp_matches(COALESCE(p_text, ''), '(?<![A-Za-z0-9_@/])@([A-Za-z0-9_][A-Za-z0-9_.+-]*)', 'g') AS t(m)
    LIMIT 50
  ), candidates AS (
    SELECT raw, 1 AS pri, raw AS name FROM tokens
    UNION ALL SELECT raw, 2, regexp_replace(raw, '[.+-]+$', '') FROM tokens
    UNION ALL SELECT raw, 3, regexp_replace(raw, '[.+-].*$', '') FROM tokens
  ), resolved AS (
    SELECT DISTINCT ON (c.raw) r.user_id
    FROM candidates c
    JOIN resolve_mentions(ARRAY(SELECT name FROM candidates)) r ON r.name = c.name
    ORDER BY c.raw, c.pri
  )
  SELECT DISTINCT user_id FROM resolved;
$$;

REVOKE ALL ON FUNCTION public.mentioned_user_ids(text) FROM PUBLIC, anon, authenticated;

-- JavaScript's encodeURIComponent, for song review target ids.
CREATE OR REPLACE FUNCTION public.encode_uri_component(p_text text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path TO 'public'
AS $$
  SELECT COALESCE(string_agg(
    CASE WHEN ch ~ '^[A-Za-z0-9_.!~*''()-]$' THEN ch
         ELSE regexp_replace(upper(encode(convert_to(ch, 'UTF8'), 'hex')), '(..)', '%\1', 'g')
    END, '' ORDER BY i), '')
  FROM regexp_split_to_table(p_text, '') WITH ORDINALITY AS t(ch, i);
$$;

CREATE OR REPLACE FUNCTION public.notify_review_mentions()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
SET timezone TO 'UTC'
AS $$
DECLARE
  old_review text;
  target     text;
  song_key_  text;
  stranger_quota int;
BEGIN
  -- Only the author saving their own review. Admin jobs that move or backfill
  -- rows must never notify anyone.
  IF auth.uid() IS DISTINCT FROM NEW.user_id THEN RETURN NULL; END IF;

  IF TG_OP = 'UPDATE' THEN
    old_review := OLD.review;
    IF NEW.review IS NOT DISTINCT FROM old_review THEN RETURN NULL; END IF;
  END IF;

  -- Same shapes as lib/reviewTargets.ts.
  IF TG_TABLE_NAME = 'user_albums' THEN
    target := NEW.user_id || '_' || NEW.spotify_id;
  ELSIF TG_TABLE_NAME = 're_listens' THEN
    target := 'relisten_' || NEW.user_id || '_' || NEW.spotify_id || '_' || (to_jsonb(NEW.listened_at) #>> '{}');
  ELSE
    song_key_ := to_jsonb(NEW) ->> 'song_key';
    IF song_key_ IS NULL THEN RETURN NULL; END IF;
    target := 'song_' || NEW.user_id || '_' || encode_uri_component(song_key_);
  END IF;

  -- Anyone can be mentioned, but strangers can't be spammed: at most 20 a day
  -- go to people who don't follow the author.
  SELECT 20 - count(*) INTO stranger_quota
  FROM notifications n
  WHERE n.actor_id = NEW.user_id AND n.type = 'mention'
    AND n.created_at > now() - interval '1 day'
    AND NOT EXISTS (
      SELECT 1 FROM follows f WHERE f.follower_id = n.user_id AND f.following_id = NEW.user_id
    );

  INSERT INTO notifications (user_id, type, actor_id, target_id, detail)
  SELECT r.uid, 'mention', NEW.user_id, target, 'mentioned you in a review of ' || NEW.title
  FROM (
    SELECT m.uid, fol.follows_author,
           row_number() OVER (PARTITION BY fol.follows_author ORDER BY m.uid) AS nth
    FROM (
      SELECT mentioned_user_ids(NEW.review) AS uid
      EXCEPT
      SELECT mentioned_user_ids(old_review)
    ) m
    JOIN profiles author ON author.id = NEW.user_id
    CROSS JOIN LATERAL (
      SELECT EXISTS (
        SELECT 1 FROM follows f WHERE f.follower_id = m.uid AND f.following_id = NEW.user_id
      ) AS follows_author
    ) fol
    WHERE m.uid <> NEW.user_id
      AND NOT EXISTS (
        SELECT 1 FROM blocked_users b
        WHERE (b.blocker_id = m.uid AND b.blocked_id = NEW.user_id)
           OR (b.blocker_id = NEW.user_id AND b.blocked_id = m.uid)
      )
      -- A private account's review can only be opened by its followers.
      AND (NOT COALESCE(author.is_private, false) OR fol.follows_author)
      -- Once per person per review, however often it is edited.
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = m.uid AND n.actor_id = NEW.user_id
          AND n.type = 'mention' AND n.target_id = target
      )
  ) r
  WHERE r.follows_author OR r.nth <= stranger_quota
  ORDER BY r.follows_author DESC
  LIMIT 10;

  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A mention problem must never stop someone saving their review.
  RAISE WARNING 'notify_review_mentions: %', SQLERRM;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_review_mentions() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['user_albums', 're_listens', 'song_reviews', 'song_re_listens'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS review_mentions ON public.%I', t);
    EXECUTE format(
      'CREATE TRIGGER review_mentions AFTER INSERT OR UPDATE OF review ON public.%I
         FOR EACH ROW WHEN (NEW.review LIKE ''%%@%%'')
         EXECUTE FUNCTION public.notify_review_mentions()', t);
  END LOOP;
END $$;
