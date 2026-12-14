# Sign-in, new-version/offline, glass notifications, push, motion, performance, Spotlight and profiles

Everything marked "tested" was run in Chromium **emulation** (Playwright iPhone 14 / Pixel 7 / desktop profiles, fixture backend). **Nothing here has been run on a physical iPhone, Safari or Android phone.** Section 10 lists what only a real device can confirm.

## 1. New version showing the old one / "offline" after an upload (`sw.js` v1.2.0, `index.html`)
Cause: the old service worker cached only `/` and a few files and refreshed them in the background, so after a deploy the next open served the previous HTML and scripts from cache (and showed offline while the new copy was still fetching).
Now: the whole app shell (HTML plus every local script/style it references, plus the glass bundle and the two CDN scripts) is precached and re-synced as one unit. Navigation is network-first with a 3.5 s timeout, then cache, so a slow or absent network never blocks the app. The page learns about a new build from an ETag stamp injected into the HTML, shows "New version ready - tap to update", and reloads itself when you return from the background (never while you are busy). The offline reload shows the **new** version once it has been fetched once.
Tested: `t_update_offline.js` (16 checks on each device): deploy -> pill, offline reload shows the new HTML and script, script-only change detected, pill applies it, single cache.

## 2. Email sign-in / sign-up
Findings (read-only): the database trigger that creates profiles is fine. The auth log shows `429: email rate limit exceeded` on sign-up/reset. Supabase's built-in e-mail sender allows only a handful of mails per hour for the whole project and "Confirm email" is on, so after a few sign-ups **nobody can get a confirmation mail** and new accounts look broken. This cannot be fixed in code. **Dashboard actions for you (I changed nothing there):** Authentication -> SMTP: add a custom SMTP sender (Resend, Postmark, Brevo...) and raise the e-mail rate limit; optionally turn "Confirm email" off if you prefer instant accounts.
Code (`index.html`): every password field gets a show/hide eye (also in `bmnSheet` forms); inputs are set up for iOS/Android autofill; errors are translated to plain language (rate limit, not confirmed, wrong password, already registered, weak password, no connection) with a "Resend confirmation" button; e-mail is trimmed/lower-cased; password minimum 6 on sign-up; third CDN fallback for the Supabase library and retry on load.
Tested: `t_auth.js` (31 checks on each device).

## 3. Push notifications that "only show a mark"
Server side works (read-only check: 5 subscriptions, 0 failures, 21 notifications sent in 0.4-12.5 s). Client/OS side causes fixed:
- `notifications/server/payload.js`: urgency is now `high` for messages, mentions, comments and follows (it was `low`, which Android/iOS may hold back or deliver silently). Test expectation updated.
- `sw.js`: `renotify` when a tag repeats (replacing a notification with the same tag was silent), `silent:false`, vibration.
- Most users simply never enabled push. A one-time invitation card (`bmn-notifications.js`) now appears about 25 s after sign-in (max 3 times, a week apart; never over the camera, Studio or inbox) and asks on a real tap. On iPhone outside the Home Screen app it explains "Add to Home Screen" first, because iOS only delivers web push to installed web apps.
- I deliberately did **not** set the app-icon badge from the service worker: it crashed the service worker in the test browser. The page-side badge remains.
Needs real devices: Android battery-optimisation / "notification categories" settings, iOS 26/27 Focus modes and Home Screen install. If a phone still shows only a mark, check Settings -> Notifications for the app and that it was installed to the Home Screen.

## 4. Liquid Glass in-app notification (`bmn-notifications.js`, `bmn-motion.js`)
The banner is now an iOS 26-style capsule: it drops in from the top with a springy overshoot and a small squash/stretch, can be dragged (rubber-bands downward, flicks away upward), tap opens it, auto-hides after 4.2 s (paused while a finger is on it), one at a time. It has its own backing tint so text is readable over any page even where blur is unavailable (Android lite glass).
Tested: `t_banner_glass.js` (24 iPhone / 23 Android / 23 desktop checks), screenshots reviewed.

## 5. Sleeker, watery motion (`bmn-motion.js`)
Interruptible damped-spring open/close (re-tapping mid-animation continues from the current scale), subtle tilt that settles, longer eased enter (600 ms) and menu (460 ms), press swell with a soft light on glass buttons (iPhone), Reduce Motion falls back to fades. Still Web Animations (transform/opacity) only, no rAF loop. Tested by `t_upload_motion.js` (54) and `t_banner_glass.js`. How it *feels* needs a real iPhone.

## 6. Lag after a long session
Measured (Chromium profiler, 30 navigation cycles): heap and DOM stay flat, idle script cost is small. Found and fixed:
- `index.html`: the page-background canvas kept repainting a full-screen gradient 8 times a second even when the glass layer had hidden it (every iPhone). It now only peeks once a second while hidden (80 -> 10 wake-ups per 10 s).
- `index.html`: the 500/800/900/1500 ms housekeeping timers now skip their work while the app is in the background; the Reels clock polls every 500 ms instead of 120 ms when there is nothing to play.
Found, **not fixed (needs your approval, bundle is off limits):** every tab change leaves about 8 event listeners (`pointerup`, `pointercancel`, `selectstart`, `blur` on window/document) and about 7 IntersectionObservers registered by the glass engine's press hook in `bmn-glass/bmn-glass.js` (source: the engine's `usePress` effect re-registers when a surface becomes visible and does not release the previous registration). Heap grows roughly 1.4 KB per navigation: harmless for minutes, but after many hundreds of navigations every tap runs hundreds of stale handlers. Proper fix = rebuild the bundle with press listeners registered once per surface and released on unmount. I did not touch the bundle.
Not measurable here: real-device memory pressure with many videos in the feed.

## 7. Spotlight events on the search page and pictures
Cause: the search icon opens the new Spotlight page (`bmn-discover.js`) but the admin events (`bmn-spotlight.js`) were still mounted only into the old Discover page. Now `#bspEvents` on the Spotlight page shows them (above the trends, hidden while typing a search, refreshed when the page opens).
Pictures: cards draw an optional `image_url` (https only, wide picture on top, falls back to the plain card if the image fails). **The database has no picture column**, so pictures cannot be stored yet: see `supabase/migrations/proposed/S1_spotlight_pictures.sql` (+ `.down.sql`). It adds one nullable column and re-creates two existing functions with one extra line each. Until it is applied the owner's Spotlight manager has a "Picture" link field that tells the owner "Saved, but the picture was NOT stored" instead of pretending. **Not applied: awaiting your approval.**

## 8. Profiles: counts, pictures and covers for everyone (`index.html`)
Followers, Following and Likes showed "-" on other people's profiles because the app only filled them for demo data. New `bmnProfileCounts` reads the public `follows`, `posts` and `post_like_counts` data (cached 45 s) and the header repaints; your own profile uses it too; following/unfollowing adjusts the number at once. Covers were missing because the feed loader signed only avatars: it now signs both, and opening someone's profile signs whatever is missing. Access rules were checked read-only: profiles, follows and likes are publicly readable and any signed-in user may read `community-media`. **No database change is needed.** Signed-out visitors cannot see pictures because the storage bucket is private; that is how it is today.
Tested: `t_profile_spotlight.js` (19 checks on each device).

## 9. Database state (read-only check, nothing changed)
Cover column (P1) and group chats (M2) are already live. Not applied: M3 (full message actions: unsend, forward, edit history) and the new S1 (Spotlight pictures). Both files are in `supabase/migrations/proposed/`.

## 10. Needs a real device
iPhone/Safari and Android Chrome: push arriving with the screen off (Focus/battery settings), how the springs and banner feel, the glass materials, long-session smoothness, Add-to-Home-Screen flow, e-mail delivery after you set up SMTP.
