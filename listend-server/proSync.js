// ── Listend Pro: the server decides who has it ────────────────────────────────
// Asks RevenueCat, then writes `profiles.is_pro` with the service role. Runs on
// RevenueCat's webhook, and when the app says the store has given it Pro.
//
// Pro given by hand in Supabase is listed in pro_manual_grants and never taken
// away here, whatever RevenueCat says: they may have an old lapsed plan, or a
// trial that is about to end.
//
// Railway env vars:
//   REVENUECAT_SECRET_KEY    secret API key (sk_…, API v1), never the appl_/goog_ ones
//   REVENUECAT_WEBHOOK_AUTH  the exact Authorization header set on the webhook

const crypto = require('crypto');

const ENTITLEMENT = 'pro';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The only events that may turn Pro off: a plan ending, or being refunded. Any
// other (a transfer, say) can reach someone who has Pro by hand and an old
// lapsed subscription.
const ENDS_PRO = new Set(['EXPIRATION', 'CANCELLATION']);

/** 'active', 'expired', or 'none' when RevenueCat never gave them Pro. */
function entitlementState(subscriber, now = Date.now()) {
  const ent = subscriber?.entitlements?.[ENTITLEMENT];
  if (!ent) return 'none';
  if (ent.expires_date === null) return 'active'; // lifetime
  const ends = [ent.expires_date, ent.grace_period_expires_date]
    .map(d => Date.parse(d ?? ''))
    .filter(Number.isFinite);
  // Can't read the date: say nothing rather than take Pro off someone paying.
  if (!ends.length) return 'none';
  return Math.max(...ends) > now ? 'active' : 'expired';
}

/** The Listend accounts an event is about. RevenueCat's anonymous ids aren't ours. */
function eventUserIds(event) {
  const ids = [
    event?.app_user_id,
    event?.original_app_user_id,
    ...[event?.aliases, event?.transferred_to, event?.transferred_from].flatMap(v => (Array.isArray(v) ? v : [])),
  ];
  return [...new Set(ids.filter(id => typeof id === 'string' && UUID_RE.test(id)).map(id => id.toLowerCase()))];
}

/** False when either side is missing, so an unset env var never lets anyone in. */
function secretMatches(given, expected) {
  if (typeof given !== 'string' || !given || !expected) return false;
  const hash = s => crypto.createHash('sha256').update(s).digest();
  return crypto.timingSafeEqual(hash(given), hash(expected));
}

function createProSync({ supabase, secretKey, fetchImpl = fetch }) {
  // Throws on anything but a real answer: a failed read must never look like
  // "no entitlement".
  async function fetchState(userId) {
    if (!secretKey) throw new Error('REVENUECAT_SECRET_KEY is not set');
    const res = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${secretKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`RevenueCat → ${res.status}`);
    const { subscriber } = await res.json();
    if (!subscriber) throw new Error('RevenueCat sent no subscriber');
    return entitlementState(subscriber);
  }

  // Update, never upsert: an event can arrive after the account was deleted.
  async function writePro(userId, isPro) {
    const { error } = await supabase.from('profiles').update({ is_pro: isPro }).eq('id', userId);
    if (error) throw new Error(`profiles: ${error.message}`);
  }

  async function givenByHand(userId) {
    const { data, error } = await supabase.from('pro_manual_grants').select('user_id').eq('user_id', userId).maybeSingle();
    if (error) throw new Error(`pro_manual_grants: ${error.message}`);
    return !!data;
  }

  /**
   * For the app, after a purchase, a restore or signing in. Only ever turns Pro
   * on. Someone given Pro by hand may have an old lapsed subscription, and
   * opening the app mustn't take it off them.
   */
  async function syncFromApp(userId) {
    const { data, error } = await supabase.from('profiles').select('is_pro').eq('id', userId).maybeSingle();
    if (error) throw new Error(`profiles: ${error.message}`);
    if (data?.is_pro) return true;
    if (await fetchState(userId) !== 'active') return false;
    await writePro(userId, true);
    return true;
  }

  /** For RevenueCat's webhook, which is what turns Pro off when a plan ends. */
  async function syncFromEvent(event) {
    const results = [];
    for (const userId of eventUserIds(event)) {
      let state = await fetchState(userId);
      if (state === 'active') await writePro(userId, true);
      else if (state === 'expired' && ENDS_PRO.has(event.type)) {
        if (await givenByHand(userId)) state = 'expired, kept (given by hand)';
        else await writePro(userId, false);
      }
      results.push({ userId, state });
    }
    return results;
  }

  /**
   * Everyone who has Pro, next to what RevenueCat says. The webhook only hears
   * about plans that end while it's running, so this catches the rest: plans
   * that ended before it existed, or while it was down. With dryRun it only
   * reports. 'none' (RevenueCat has never heard of them) is never turned off
   * here, only listed.
   */
  async function checkEveryone({ dryRun = true } = {}) {
    const { data, error } = await supabase.from('profiles').select('id, username').eq('is_pro', true).order('id');
    if (error) throw new Error(`profiles: ${error.message}`);
    const members = [];
    for (const { id, username } of data) {
      const row = { id, username };
      try {
        row.revenuecat = await fetchState(id);
        row.by_hand = await givenByHand(id);
        row.should_end = row.revenuecat === 'expired' && !row.by_hand;
        if (row.should_end && !dryRun) { await writePro(id, false); row.turned_off = true; }
      } catch (err) {
        row.error = err.message;
      }
      members.push(row);
    }
    return { dryRun, total: members.length, members };
  }

  return { syncFromApp, syncFromEvent, checkEveryone };
}

module.exports = { createProSync, entitlementState, eventUserIds, secretMatches };
