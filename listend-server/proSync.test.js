// node --test proSync.test.js
const test = require('node:test');
const assert = require('node:assert');
const { createProSync, entitlementState, eventUserIds, secretMatches } = require('./proSync');

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const PAST = '2020-01-01T00:00:00Z';
const FUTURE = '2999-01-01T00:00:00Z';
const pro = (expires_date, grace_period_expires_date = null) => ({ entitlements: { pro: { expires_date, grace_period_expires_date } } });

// `rows` is { id: is_pro }, `subs` is { id: subscriber } as RevenueCat has it.
// `byHand` lists who is in pro_manual_grants; null makes reading it fail.
function setup(rows, subs, { status = 200, byHand = [] } = {}) {
  let asked = 0;
  const supabase = { from: table => (table === 'pro_manual_grants' ? {
    select: () => ({ eq: (_, id) => ({ maybeSingle: async () => (byHand
      ? { data: byHand.includes(id) ? { user_id: id } : null, error: null }
      : { data: null, error: { message: 'down' } }) }) }),
  } : {
    select: () => ({ eq: (_, id) => ({
      maybeSingle: async () => ({ data: id in rows ? { is_pro: rows[id] } : null, error: null }),
      order: async () => ({ data: Object.keys(rows).filter(k => rows[k]).map(k => ({ id: k, username: k[0] })), error: null }),
    }) }),
    update: v => ({ eq: async (_, id) => { if (id in rows) rows[id] = v.is_pro; return { error: null }; } }),
  }) };
  const fetchImpl = async url => {
    asked++;
    const id = url.split('/').pop();
    return { ok: status < 300, status, json: async () => ({ subscriber: subs[id] ?? { entitlements: {} } }) };
  };
  return { rows, asked: () => asked, ...createProSync({ supabase, secretKey: 'sk_test', fetchImpl }) };
}

test('reads the entitlement', () => {
  assert.equal(entitlementState({ entitlements: {} }), 'none');
  assert.equal(entitlementState(pro(FUTURE)), 'active');
  assert.equal(entitlementState(pro(PAST)), 'expired');
  assert.equal(entitlementState(pro(PAST, FUTURE)), 'active');
  assert.equal(entitlementState(pro(null)), 'active');
  assert.equal(entitlementState(pro('nonsense')), 'none');
});

test('finds Listend accounts in an event, not anonymous ids', () => {
  assert.deepEqual(eventUserIds({ app_user_id: '$RCAnonymousID:abc', aliases: [A, '$RCAnonymousID:abc'] }), [A]);
  assert.deepEqual(eventUserIds({ transferred_from: [A], transferred_to: [B] }), [B, A]);
  assert.deepEqual(eventUserIds(undefined), []);
});

test('a missing secret lets nobody in', () => {
  assert.equal(secretMatches('x', undefined), false);
  assert.equal(secretMatches(undefined, 'x'), false);
  assert.equal(secretMatches('', ''), false);
  assert.equal(secretMatches('y', 'x'), false);
  assert.equal(secretMatches('x', 'x'), true);
});

test('the app can turn Pro on only when RevenueCat agrees', async () => {
  const s = setup({ [A]: false, [B]: false }, { [A]: pro(FUTURE) });
  assert.equal(await s.syncFromApp(A), true);
  assert.equal(await s.syncFromApp(B), false);
  assert.deepEqual(s.rows, { [A]: true, [B]: false });
});

test('the app never turns Pro off, even with an old lapsed subscription', async () => {
  const s = setup({ [A]: true }, { [A]: pro(PAST) });
  assert.equal(await s.syncFromApp(A), true);
  assert.deepEqual(s.rows, { [A]: true });
  assert.equal(s.asked(), 0);
});

test('events turn Pro on, and off when the plan ended', async () => {
  const s = setup({ [A]: false, [B]: true }, { [A]: pro(FUTURE), [B]: pro(PAST) });
  await s.syncFromEvent({ type: 'INITIAL_PURCHASE', app_user_id: A });
  await s.syncFromEvent({ type: 'EXPIRATION', app_user_id: B });
  assert.deepEqual(s.rows, { [A]: true, [B]: false });
});

test('cancelling a plan that is still paid up keeps Pro', async () => {
  const s = setup({ [A]: true }, { [A]: pro(FUTURE) });
  await s.syncFromEvent({ type: 'CANCELLATION', app_user_id: A });
  assert.deepEqual(s.rows, { [A]: true });
});

test('Pro given by hand survives events', async () => {
  const s = setup({ [A]: true, [B]: true }, { [B]: pro(PAST) });
  await s.syncFromEvent({ type: 'EXPIRATION', app_user_id: A });             // RevenueCat has nothing for them
  await s.syncFromEvent({ type: 'TRANSFER', transferred_from: [A], transferred_to: [B] }); // restored a lapsed plan
  assert.deepEqual(s.rows, { [A]: true, [B]: true });
});

test('RevenueCat failing changes nothing and throws', async () => {
  const s = setup({ [A]: true, [B]: false }, {}, { status: 503 });
  await assert.rejects(s.syncFromEvent({ type: 'EXPIRATION', app_user_id: A }));
  await assert.rejects(s.syncFromApp(B));
  assert.deepEqual(s.rows, { [A]: true, [B]: false });
});

test('Pro given by hand during a trial survives the trial ending', async () => {
  const s = setup({ [A]: true }, { [A]: pro(PAST) }, { byHand: [A] });
  await s.syncFromEvent({ type: 'EXPIRATION', app_user_id: A });
  assert.deepEqual(s.rows, { [A]: true });
});

test('not knowing whether it was given by hand changes nothing and throws', async () => {
  const s = setup({ [A]: true }, { [A]: pro(PAST) }, { byHand: null });
  await assert.rejects(s.syncFromEvent({ type: 'EXPIRATION', app_user_id: A }));
  assert.deepEqual(s.rows, { [A]: true });
});

test('checking everyone reports first, then ends only lapsed plans', async () => {
  const [C, D] = ['33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
  const s = setup({ [A]: true, [B]: true, [C]: true, [D]: true }, { [A]: pro(FUTURE), [B]: pro(PAST), [C]: pro(PAST) }, { byHand: [C] });
  const report = await s.checkEveryone();
  assert.deepEqual(report.members.filter(m => m.should_end).map(m => m.id), [B]);
  assert.deepEqual(s.rows, { [A]: true, [B]: true, [C]: true, [D]: true });
  await s.checkEveryone({ dryRun: false });
  assert.deepEqual(s.rows, { [A]: true, [B]: false, [C]: true, [D]: true });
});

test('checking everyone while RevenueCat is down turns nobody off', async () => {
  const s = setup({ [A]: true }, { [A]: pro(PAST) }, { status: 503 });
  const { members } = await s.checkEveryone({ dryRun: false });
  assert.match(members[0].error, /503/);
  assert.deepEqual(s.rows, { [A]: true });
});
