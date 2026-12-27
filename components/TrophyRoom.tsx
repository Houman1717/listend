import { StyleSheet, Text, View } from 'react-native';
import { StreakRecord } from '@/components/StreakRecord';
import type { AppColors } from '@/hooks/useAppColors';
import { hex, mix, rgb } from '@/lib/coverColor';
import { getStreakTier, STREAK_META, TIER_START, type StreakTier } from '@/lib/flipStreak';

const LEVELS = TIER_START.length - 1;
const PER_SHELF = 3;
const RECORD = 84;

/** A level not reached yet: the same record, faded into the page. */
function LockedRecord({ from, colors }: { from: number; colors: AppColors }) {
  const fade = (amount: number) => hex(mix(rgb(colors.text), rgb(colors.background), amount));
  const label = RECORD * 0.52;
  const digits = String(from).length;
  return (
    <View style={[s.centre, { width: RECORD, height: RECORD, borderRadius: RECORD / 2, backgroundColor: fade(0.88) }]}>
      {[0.9, 0.78, 0.66].map(r => (
        <View key={r} style={{ position: 'absolute', width: RECORD * r, height: RECORD * r, borderRadius: RECORD, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: fade(0.8) }} />
      ))}
      <View style={[s.centre, { width: label, height: label, borderRadius: label / 2, backgroundColor: colors.background }]}>
        <Text allowFontScaling={false} style={{ color: fade(0.5), fontWeight: '800', fontSize: label * (digits > 3 ? 0.34 : digits > 2 ? 0.42 : 0.54), letterSpacing: -label * 0.02 }}>{from}</Text>
      </View>
    </View>
  );
}

/**
 * Every streak level as a record on a shelf, in colour once it's been reached.
 * Goes by the best run ever, so losing a streak never takes one away.
 */
export function TrophyRoom({ best, art, colors }: { best: number; /** For the top level's picture disc. */ art?: string; colors: AppColors }) {
  const reached = getStreakTier(best);

  return (
    <View style={s.room}>
      <View style={s.head}>
        <Text style={[s.title, { color: colors.text }]}>Trophy room</Text>
        <Text style={[s.count, { color: colors.subtext }]}>{reached} of {LEVELS}</Text>
      </View>
      <Text style={[s.explain, { color: colors.subtext }]}>Each record is won by logging that many flips in a row.</Text>
      {Array.from({ length: Math.ceil(LEVELS / PER_SHELF) }, (_, shelf) => {
        const tiers = Array.from({ length: PER_SHELF }, (_, i) => (shelf * PER_SHELF + i + 1) as StreakTier);
        return (
          <View key={shelf} style={s.shelf}>
            <View style={s.row}>
              {tiers.map(t => (
                <View key={t} style={s.spot}>
                  {t <= reached
                    ? <StreakRecord streak={TIER_START[t]} size={RECORD} behind={colors.background} art={art} still />
                    : <LockedRecord from={TIER_START[t]} colors={colors} />}
                </View>
              ))}
            </View>
            <View style={[s.board, { backgroundColor: colors.subtext }]} />
            <View style={s.row}>
              {tiers.map(t => (
                <View
                  key={t}
                  style={s.spot}
                  accessible
                  accessibilityLabel={`${STREAK_META[t].label}, ${TIER_START[t]} in a row, ${t <= reached ? 'earned' : 'not earned yet'}. ${STREAK_META[t].caption}`}>
                  <Text style={[s.name, { color: t <= reached ? colors.text : colors.subtext }]}>{STREAK_META[t].label}</Text>
                  <Text style={[s.caption, { color: colors.subtext }]}>{STREAK_META[t].caption}</Text>
                </View>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  centre:  { alignItems: 'center', justifyContent: 'center' },
  room:    { paddingHorizontal: 16, paddingTop: 22 },
  head:    { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  title:   { fontSize: 20, fontWeight: '800', letterSpacing: -0.5 },
  count:   { fontSize: 14, fontWeight: '600' },
  explain: { fontSize: 13.5, marginTop: 3 },
  shelf:   { marginTop: 16 },
  row:     { flexDirection: 'row' },
  spot:    { flex: 1, alignItems: 'center', paddingHorizontal: 5 },
  board:   { height: 7, borderRadius: 4, marginBottom: 9 },
  name:    { fontSize: 13, lineHeight: 16, fontWeight: '800', letterSpacing: -0.2, textAlign: 'center' },
  caption: { fontSize: 12, lineHeight: 15, marginTop: 2, textAlign: 'center' },
});
