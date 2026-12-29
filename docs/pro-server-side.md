# Pro is decided by the server

Until this change the app wrote `profiles.is_pro` itself, so any signed-in member could set it on their own row through the Supabase API without paying.

## How it works now

| When | What happens |
|---|---|
| Purchase, restore or sign-in with an active plan | The app calls `POST /api/pro/sync`. The server asks RevenueCat and turns Pro on. |
| Any purchase, renewal, expiry, refund or transfer | RevenueCat calls `POST /api/webhook/revenuecat`. The server asks RevenueCat for the current state and saves it. |
| A plan runs out or is refunded | Only the webhook turns Pro off, and only when the `pro` entitlement exists, has expired, and Pro wasn't given by hand. |
| Pro given by hand in the SQL editor | Works as before: `UPDATE profiles SET is_pro = true WHERE id = '<uuid>';`. The database notes it in `pro_manual_grants`, so an old plan or a trial ending can't cancel it. Setting it to false forgets it. |
| The app sends `is_pro` itself (older versions, or someone trying it on) | The database keeps the old value and saves the rest. No error. |

Code: `listend-server/proSync.js` (tests: `node --test proSync.test.js`), `lib/proSync.ts`, `supabase/add-pro-manual-grants.sql`, `supabase/protect-is-pro.sql`.

## Order of deployment

The guard goes last. Installed versions still write `is_pro` after a purchase, so if the guard went first, those buyers would pay and get nothing.

This repo is public. Don't push the commit with this file and the SQL until step 8 is done.

1. **Keys.** In RevenueCat, create a secret API key (version 1). Make up a long random value for the webhook. In Railway, add:
   - `REVENUECAT_SECRET_KEY`: the `sk_…` key
   - `REVENUECAT_WEBHOOK_AUTH`: `Bearer <the random value>`
2. **Grants table.** Done 2026-12-29: `supabase/add-pro-manual-grants.sql` is live. It has to be there before the server, which reads it before turning Pro off.
3. **Server.** Done 2026-12-29. Push every commit but the last to `main`; Railway deploys it. Not between 17:45 and 18:30 London until 5 January, while the update push and emails go out. The startup log should show both variables as set, and the webhook address should answer 401 without the header.
4. **Webhook.** Done 2026-12-29. In RevenueCat, add a webhook to `https://listend-production.up.railway.app/api/webhook/revenuecat` with the same Authorization value, for production and sandbox. Send its test event: it should get a 200.
5. **Prove it with a sandbox purchase** Done 2026-12-29 with a Google Play test purchase on @hk: on at 18:29, renewed every 5 minutes, ended 19:03:52, and the server switched Pro off at 19:05. on a test account that has never had Pro. The Railway log must show `[webhook/revenuecat] INITIAL_PURCHASE … active`, then `EXPIRATION … expired` once the sandbox plan runs out. Go by the log, because the app still writes `is_pro` too at this point. A real member's renewal shows the same thing. **Don't go on until one of these has come through.** The test event doesn't use the secret key, so this is the first real check of it.
6. **Check everyone who has Pro.** `POST /api/admin/pro-check` lists them with what RevenueCat says, and changes nothing. The webhook only hears about plans that end after step 4, so this finds the ones that ended earlier.
   - `none` and not by hand: neither a plan nor a recorded grant. Either a grant to add (run the `UPDATE … SET is_pro = true` line for them) or someone who used the old hole (set it to false).
   - `should_end`: the plan is over. Once the list looks right, send `{"dryRun": false}` to turn those off.

   Do it again after step 8, since a few plans may end in between on older app versions.
7. **App.** Done 2026-12-29 (ios de34f50c, android 88389eda). Publish the OTA for iOS and Android. It needs step 3, and can go before or after step 8.
8. **Guard.** Done 2026-12-29, all checks passed. Run `supabase/protect-is-pro.sql`. Then check it on a test account inside a transaction that is rolled back:
   ```sql
   BEGIN;
   SELECT set_config('request.jwt.claims', '{"sub":"<test uuid>","role":"authenticated"}', true);
   SET LOCAL ROLE authenticated;
   UPDATE profiles SET is_pro = NOT is_pro WHERE id = '<test uuid>' RETURNING is_pro; -- unchanged
   ROLLBACK;
   ```
9. **Push the last commit** (this file and the SQL).

## Going back

- Guard: `DROP TRIGGER profiles_protect_is_pro ON public.profiles;`. Older app versions work as they did before.
- App: republish the previous OTA. Do this only with the guard removed, or while the webhook is working.
- Grants table: leave it.
- Server: leave it. It does nothing until it is called.

## Known limits

- If the webhook fails for longer than RevenueCat retries (about 80 minutes), a lapsed member keeps Pro until the event is retried by hand in RevenueCat, or `/api/admin/pro-check` is run with `dryRun: false`.
- A plan restored on a second Listend account moves there. The first account keeps Pro, because RevenueCat then shows nothing for it, and that alone never turns Pro off. It was like this before too.
- Sandbox purchases (TestFlight, App Review) count, as before, so Apple's reviewers can unlock Pro.
- Until the guard is on (step 8), an app version from before step 7 still removes hand-given Pro at launch from anyone with an old expired plan or trial. It happened on 2026-12-29. Granting `pro` to them in RevenueCat instead avoids it, because the app then sees an active plan.
