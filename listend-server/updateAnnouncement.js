const supabase = require('./db');
const { sendPushes, fetchTokens, rpcAll } = require('./reengagement');
const { sendReengagementEmails } = require('./reengagementEmail');

// "Listend has a whole new look" (1.1.0): a push to everyone with
// notifications on, and an email to everyone without. Who's left to reach
// comes from update_announcement_targets() (supabase/
// add-update-announcement.sql). Every accepted send is recorded in
// reengagement_pushes, so nobody gets it twice, and it counts as their
// come-back message that week.
//
// Tapping the push opens the "Welcome to the new Listend" sheet on Home
// (components/WhatsNewSheet.tsx). Older bundles just open the app.

// Underscores, not dots: Resend refuses a tag value with a dot in it.
const KIND = 'update_1_1_0';
/** Joined after this = never saw the old app, so there's nothing to announce. */
const RELEASED_AT = '2026-12-28T12:00:00Z';

// THE SWITCH. London dates, 6 pm. Nothing goes out while these are null.
// ~5,600 emails take 7 days (to 4 January); the 5th is for any that failed.
// push: that one day. emailFrom / emailUntil: every day from the first to the
// last, both included; come-back emails wait on those days.
// Kill switch without a deploy: UPDATE_ANNOUNCEMENT=off in Railway.
const SCHEDULE = { push: '2026-12-29', emailFrom: '2026-12-29', emailUntil: '2027-01-05' };

// Emails a day. The domain normally sends 300; a sudden jump to thousands is
// what gets a sender put in spam, so it steps up, most active people first.
const EMAIL_FIRST_DAY = 500;
const EMAIL_PER_DAY   = 1000;

const londonDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d);

function isSendDay(channel, today = londonDay(), schedule = SCHEDULE) {
  if (process.env.UPDATE_ANNOUNCEMENT === 'off') return false;
  if (channel === 'push') return schedule.push === today;
  return !!schedule.emailFrom && !!schedule.emailUntil && today >= schedule.emailFrom && today <= schedule.emailUntil;
}

/** How many more emails may go out today, given what each day has sent so far. */
function emailAllowance(sentBefore, sentToday) {
  return Math.max(0, (sentBefore ? EMAIL_PER_DAY : EMAIL_FIRST_DAY) - sentToday);
}

async function countSent(filter) {
  const q = supabase.from('reengagement_pushes').select('user_id', { count: 'exact', head: true }).eq('kind', KIND).eq('channel', 'email');
  const { count, error } = await filter(q);
  // Not knowing must stop the send: a wrong 0 would send a second slice.
  if (error || count == null) throw new Error(`reengagement_pushes count: ${error?.message ?? 'no count'}`);
  return count;
}

const running = { push: false, email: false };
// The day a real run last finished. A push Expo may or may not have taken isn't
// recorded as sent, so a second run the same evening could double it.
const finished = { push: null, email: null };
// Set when sends couldn't be recorded: the next run would message those people again.
let halted = false;

async function runUpdateAnnouncement({ channel = 'push', dryRun = true, userId = null } = {}) {
  if (running[channel]) return { skipped: 'already running' };
  if (!dryRun && !userId) {
    if (halted) return { skipped: 'stopped: earlier sends were not recorded' };
    if (finished[channel] === londonDay()) return { skipped: 'already ran today' };
  }
  running[channel] = true;
  try {
    const targets = await rpcAll('update_announcement_targets', {
      p_kind: KIND, p_channel: channel, p_joined_before: RELEASED_AT, p_only_user: userId,
    }, { order: 'user_id' });

    let batch = targets;
    if (channel === 'email' && !userId) {
      const midnight = `${londonDay()}T00:00:00Z`; // sends are at 18:00, so the hour London is off UTC in summer doesn't matter
      const [before, today] = await Promise.all([
        countSent(q => q.lt('sent_at', midnight)),
        countSent(q => q.gte('sent_at', midnight)),
      ]);
      // Most recently active first: they open it, which is what tells Gmail
      // the rest of the run is wanted.
      batch = [...targets]
        .sort((a, b) => (Date.parse(b.last_log) || 0) - (Date.parse(a.last_log) || 0))
        .slice(0, emailAllowance(before, today));
    }
    if (dryRun) return { channel, dryRun: true, left: targets.length, wouldSendNow: batch.length };
    if (!batch.length) return { channel, sent: 0, left: targets.length };

    let delivered;
    if (channel === 'email') {
      delivered = await sendReengagementEmails(batch.map(t => ({ ...t, kind: KIND, data: { route: 'home' } })));
    } else {
      const tokens = await fetchTokens(batch.map(t => t.user_id));
      ({ delivered } = await sendPushes(tokens.map(({ user_id, token }) => ({
        userId: user_id,
        token,
        payload: {
          to: token,
          title: 'Listend has a whole new look',
          body: "Half ratings, new album pages and more. Tap to see what's new.",
          // `reengage` + no `type`, like the other broadcast pushes: older
          // bundles open the app instead of routing an unknown type.
          data: { reengage: KIND, route: 'whats-new' },
          sound: 'default',
        },
      })), 'update-announcement'));
    }

    // A test to one account isn't recorded: they still get the real one.
    if (!userId) {
      const rows = [...delivered].map(id => ({ user_id: id, kind: KIND, channel }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from('reengagement_pushes').insert(rows.slice(i, i + 500));
        if (error) { halted = true; console.error('[update-announcement] record failed, stopping:', error.message); }
      }
      finished[channel] = londonDay();
    }
    const result = { channel, sent: delivered.size, of: batch.length, left: targets.length - delivered.size, test: !!userId };
    console.log('[update-announcement]', JSON.stringify(result));
    return result;
  } finally {
    running[channel] = false;
  }
}

module.exports = { runUpdateAnnouncement, isSendDay, emailAllowance };
