import { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import type { ColorsShape } from '@/constants/Colors';
import { StreakSheet } from '@/components/StreakSheet';
import { requestPoolArtwork } from '@/lib/flipArtwork';
import { supabase } from '@/lib/supabase';
import { StreakMark } from '@/components/StreakRecord';
import { accentHero } from '@/lib/coverColor';
import { bestFlipStreak, currentFlipStreak, streakCovers, getStreakTier, STREAK_META } from '@/lib/flipStreak';

// The Flip a Record streak as a small coloured record beside a profile's
// @handle — no text, no extra rows, so the profile stays as simple as it
// was. Only there while a streak is going. Tapping opens the StreakSheet,
// which has the way into Flip a Record.
//
// Own profile passes its history from FlipContext; another profile passes a
// userId and the coin reads their recent flips (RLS: public profiles, or
// followers of private ones — anyone else gets nothing and no coin).

type FlipRow = { status: 'pending' | 'logged' | 'didnt_listen'; artworkUrl?: string | null };
type OwnFlip = FlipRow & { id: string; title: string; artist: string };

const PAGE = 300;

export function ProfileStreakCoin({ history, userId, onOpenFlip, onSeeFlips, name, isOwn, colors, size = 20 }: {
  history?: OwnFlip[];
  userId?: string;
  /** Navigate to Flip a Record — called after the sheet closes. */
  onOpenFlip: () => void;
  /** Open this person's flips page — same. */
  onSeeFlips: () => void;
  /** Whose streak, for the sheet's title. */
  name: string;
  isOwn: boolean;
  /** The profile's theme; the sheet wears it. */
  colors: ColorsShape;
  /** Across — sized to sit beside the handle's text. */
  size?: number;
}) {
  const [fetched, setFetched] = useState<FlipRow[] | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (history || !userId) return;
    let cancelled = false;
    setFetched(null);
    (async () => {
      const all: FlipRow[] = [];
      // Back until a skip ends the streak, so a very long one still counts in full.
      while (true) {
        const { data, error } = await supabase
          .from('flip_records')
          .select('status')
          .eq('user_id', userId)
          .not('pool_id', 'is', null)
          .order('flipped_at', { ascending: false })
          .range(all.length, all.length + PAGE - 1);
        if (cancelled) return;
        if (error || !data) break;
        all.push(...(data as FlipRow[]));
        if (data.length < PAGE || all.some(f => f.status === 'didnt_listen')) break;
      }
      setFetched(all);
    })();
    return () => { cancelled = true; };
  }, [history, userId]);

  // Your own history has no covers in it, so they're looked up when the sheet opens.
  const [theirCovers, setTheirCovers] = useState<string[]>([]);
  const [ownCovers, setOwnCovers] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!open || !history) return;
    let live = true;
    history.filter(f => f.status !== 'pending').slice(0, 3).forEach(f => {
      if (f.status !== 'logged') return;
      requestPoolArtwork(f.id, f.title, f.artist, url => { if (live && url) setOwnCovers(p => ({ ...p, [f.id]: url })); });
    });
    return () => { live = false; };
  }, [open, history]);

  // Another profile's are read then too, rather than with every profile view.
  useEffect(() => {
    if (!open || history || !userId) return;
    let live = true;
    supabase
      .from('flip_records')
      .select('status, artwork_url')
      .eq('user_id', userId)
      .not('pool_id', 'is', null)
      .neq('status', 'pending')
      .order('flipped_at', { ascending: false })
      .limit(3)
      .then(({ data }) => {
        if (live && data) setTheirCovers(streakCovers(data.map(d => ({ status: d.status, artworkUrl: d.artwork_url }))));
      });
    return () => { live = false; };
  }, [open, history, userId]);

  const rows = history?.map(f => ({ ...f, artworkUrl: ownCovers[f.id] })) ?? fetched;
  if (!rows) return null;
  const streak = currentFlipStreak(rows);
  if (streak === 0) return null;
  const meta = STREAK_META[getStreakTier(streak)];
  const hero = accentHero(colors);

  return (
    <>
    <Pressable
      onPress={() => setOpen(true)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={`Flip a Record streak: ${streak} in a row, ${meta.label}`}
      style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      <StreakMark streak={streak} size={size} color={hero.text} behind={hero.bg} />
    </Pressable>
    <StreakSheet
      visible={open}
      onClose={() => setOpen(false)}
      onOpenFlip={() => { setOpen(false); onOpenFlip(); }}
      onSeeFlips={() => { setOpen(false); onSeeFlips(); }}
      streak={streak}
      best={bestFlipStreak(rows)}
      covers={history ? streakCovers(rows) : theirCovers}
      name={name}
      isOwn={isOwn}
      colors={colors}
    />
    </>
  );
}
