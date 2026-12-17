const supabase = require('./db');
const { sendPushes, fetchTokens, rpcAll } = require('./reengagement');

// One-off "your year in music is ready" push, sent by hand from the admin
// route (no cron). It goes to everyone the Home banner shows for (5+ albums
// that year, see supabase/add-year-in-review-push.sql). Tapping it opens Home
// with the banner back in view even if they'd closed it (route
// 'year-in-review' in app/_layout.tsx; older bundles just open the app).
//
// Each person gets it once per year: every accepted send is recorded in
// reengagement_pushes as kind 'year_in_review_<year>', and the targets
// function leaves those people out, so re-running it only reaches the rest.
// The row also counts as their re-engagement push this week, so nobody gets
// a come-back push on top of it.

function messageFor(year, albumCount) {
  return {
    title: `Your ${year} in music is ready 🎧`,
    body: `${albumCount} albums, wrapped into stories to share. Tap to play your year.`,
  };
}

async function runYearInReviewPush({ year, dryRun = true, userId = null } = {}) {
  const kind = `year_in_review_${year}`;
  const targets = await rpcAll('year_in_review_push_targets', {
    p_year: year, p_only_user: userId,
  }, { order: 'user_id' });
  const byUser = new Map(targets.map(t => [t.user_id, messageFor(year, t.album_count)]));

  if (dryRun) {
    const counts = targets.map(t => t.album_count).sort((a, b) => a - b);
    return {
      dryRun: true, year, recipients: byUser.size,
      medianAlbums: counts.length ? counts[Math.floor(counts.length / 2)] : 0,
      sample: targets.slice(0, 3).map(t => messageFor(year, t.album_count)),
    };
  }

  const tokens = await fetchTokens([...byUser.keys()]);
  const messages = tokens.map(({ user_id, token }) => ({
    userId: user_id,
    token,
    payload: {
      to: token,
      ...byUser.get(user_id),
      // `reengage` + no `type`, like the other broadcast pushes: older
      // bundles open the app instead of routing an unknown type.
      data: { reengage: 'year_in_review', route: 'year-in-review', year },
      sound: 'default',
    },
  }));

  const { delivered, dead } = await sendPushes(messages, 'year-in-review');

  const rows = [...delivered].map(id => ({ user_id: id, kind, channel: 'push' }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('reengagement_pushes').insert(rows.slice(i, i + 500));
    if (error) console.error('[year-in-review] record failed:', error.message);
  }

  const result = { year, recipients: byUser.size, sent: delivered.size, deadTokens: dead.length, test: !!userId };
  console.log('[year-in-review]', JSON.stringify(result));
  return result;
}

module.exports = { runYearInReviewPush, messageFor };
