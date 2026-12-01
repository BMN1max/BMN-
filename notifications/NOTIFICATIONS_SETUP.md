# BMN notifications: setup, verification and rollback

Nothing here runs by itself. Until step 1 is done the new client code falls back quietly (the Alerts tab and the
notification centre simply show what the existing `notifications` table already holds).

## What exists

| Layer | Files |
|---|---|
| Database (proposed, not applied) | `supabase/migrations/proposed/N1_notifications_v2.sql` (+ `.down.sql`) |
| Push sender on Render | `notifications/server/*`, mounted by `server.js` at `/api/push/*` |
| Browser | `bmn-notifications.js` (centre, live banner, settings, push enrolment), `sw.js` (push + click handlers) |
| UI refinement | `bmn-refine.css` (loaded last; delete the `<link>` in `index.html` to revert) |

Events (likes, comments, replies, mentions, follows, reposts, messages) are created by **database triggers**, so a
notification exists only if the real event happened. The browser can no longer insert or delete notifications.
Message notifications never contain message text. Nothing reads or scans messages.

## Order of work

1. **Read-only audit first.** In the Supabase SQL editor run `select table_name, column_name from information_schema.columns where table_name in ('notifications','user_settings','push_subscriptions')`
   and compare with the header of `N1_notifications_v2.sql`. The migration is additive (`IF NOT EXISTS`, no drops, no data rewrites).
2. Run `N1_notifications_v2.sql` in the Supabase SQL editor (staging project first if you have one).
   Rollback: `N1_notifications_v2.down.sql` (removes the triggers/functions and the new columns only; existing rows are kept).
3. Generate VAPID keys once, on any computer with Node: `node notifications/tools/generate-vapid.js`
4. Render environment variables: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:you@yourdomain`),
   `PUSH_WORKER_ENABLED=true`. Optional: `PUSH_POLL_MS`, `PUSH_BATCH`. The private key is never put in the frontend.
   Supabase service-role key is already used by the API; no new service is needed.
5. Upload the files listed in the delivery note, redeploy Render and Vercel.
6. Hard-refresh the app once so the new `sw.js` (cache v1.1.0) installs.

## Sending a system announcement (admins only, run in the SQL editor)

```sql
select public.bmn_send_system_notification('BMN update', 'Comments are faster now.', '/', null, 'announce-2026-12-01', 'info');
-- 4th argument null = everyone; or pass an array of user ids.
```

## Real iPhone test (cannot be proven in a simulator)

1. Open the site in Safari, Share, **Add to Home Screen**, open BMN from the Home Screen icon (iOS only allows Web Push for installed web apps, iOS 16.4+).
2. Settings and privacy, **Alerts**, switch **Push notifications** on, accept the iOS prompt (it must come from your tap).
3. Tap **Send a test to this device**. Lock the phone. A banner should arrive within a few seconds.
4. From a second account like, comment, follow and @mention the first account. Check each arrives in-app (bell/Messages > Notifications) and as a push when the app is closed.
5. Tap a push: BMN should open on the right clip, profile or conversation.
6. Turn Likes off in Alerts, like again: no new notification.

## Known limits (stated honestly)

* Render's free tier sleeps when idle, so a push can be delayed until the API wakes. An always-on instance fixes this. The worker retries with backoff and keeps the queue in Postgres, so nothing is lost.
* iOS delivers push only to a Home-Screen web app, and not at all if the user declined permission.
* Real push delivery to Apple/Google/Mozilla services has **not** been exercised from this workspace (no outbound access); the encryption (RFC 8291) and VAPID signing (RFC 8292) are verified against independent implementations, and the queue/worker against a local fake push service.
* R2 CORS is untouched.
