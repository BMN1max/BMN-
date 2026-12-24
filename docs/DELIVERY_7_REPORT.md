# Delivery 7 report: Google sign-in / official domain, login page, glass modes

## A. Google sign-in and the domain problem

### Root cause (what the evidence shows, and what is inferred)
Observed in your Supabase Auth logs (last 24 h, read-only):
- Every Google sign-in started from the page `https://bmnng.vercel.app/` (the old address). Not one started from `https://bmn.us.mw`.
- So the installed Home Screen app (and any browser tab you used) was still running on the OLD address. The app was written to send Google "back to the page you are on" (`location.origin`), so it asked to come back to the old address. Nothing in the code was hard-coded to the old domain.

Why you were thrown to the old domain from the new one (INFERRED, I cannot read your Supabase dashboard settings from here):
- Supabase only returns people to addresses listed under Authentication > URL Configuration. If `https://bmn.us.mw` is not in "Redirect URLs", Supabase silently falls back to the "Site URL", which is still the old address. That matches exactly what you describe (sign in on the new domain, land on the old one).
- Once the old address opens inside the installed app it is a different origin from the one the Home Screen icon belongs to, so iOS opens it outside the app and the session is saved in the wrong place.

Why notifications fail on the new address (PARTLY INFERRED):
- Notification permission, the push subscription and the saved sign-in are all stored per address. An icon added from `bmnng.vercel.app` is a different app from one added from `bmn.us.mw`.
- The API (Render) only accepts browsers whose address is in its `ALLOWED_ORIGINS` list. I cannot read that value (the tool returns names only). If `https://bmn.us.mw` is not in it, every call from the new address (push key, 2FA, uploads) is refused. The code now always accepts both official addresses, so this can no longer lock you out.

### What changed
| File | Change |
|---|---|
| index.html | New first script in `<head>`: if the page is opened on `bmnng.vercel.app` or `bmn-psi.vercel.app` it forwards to `https://bmn.us.mw` with path, ?query and #hash kept (so a sign-in return is not lost). Cannot run on the official address, localhost or preview deployments, so it cannot loop. Escape hatch for testing: `localStorage['bmn-allow-legacy']='1'`. One helper `bmnAuthRedirectTo()` is now used by Google sign-in, password reset and sign-up email links (old addresses always point at `https://bmn.us.mw/`). |
| bmn-entry.js | Same helper for its Google / forgot-password / sign-up calls. New plain social-app look (see B). |
| vercel.json | Permanent (308) redirect from `bmnng.vercel.app` and `bmn-psi.vercel.app` to the same path on `https://bmn.us.mw`. Query kept by Vercel, #hash kept by the browser. |
| server.js | The two official addresses are always allowed by the API's CORS rule, in addition to `ALLOWED_ORIGINS`. |
| bmn-notifications.js | iPhone message now says to add BMN from bmn.us.mw and that an icon added from the old address does not carry over. |
| version.json | 18.3 |

The existing sign-in return handler (index.html, "finish" block) was kept: it restores the session from `#access_token` / `?code`, shows errors, and only tidies the address afterwards. It is now covered by tests (C1 to C7 below).

### What YOU must set (I did not and cannot change these)
1. Supabase dashboard > Authentication > URL Configuration
   - Site URL: `https://bmn.us.mw`
   - Redirect URLs (add): `https://bmn.us.mw/**`  and, temporarily, `https://bmnng.vercel.app/**`
   Without this the Google return can still bounce through the old address first. The new code then forwards it, but iOS may open that bounce outside the installed app. This setting is what keeps the whole round trip on the new address.
2. Google Cloud Console: nothing to change. The only address Google knows is the Supabase one (`https://pjvaozadvtkvrrmjxcsa.supabase.co/auth/v1/callback`), which did not move.
3. Render (API service `bmn-r2-api-2026`) environment: set `PUBLIC_SITE_URL` to `https://bmn.us.mw` (used for payment return links) and make sure `ALLOWED_ORIGINS` contains `https://bmn.us.mw`. Not strictly needed after the server.js change, but it keeps the settings truthful. I have not changed any Render setting.
4. On every iPhone: delete the old BMN icon, open `https://bmn.us.mw` in Safari, Share > Add to Home Screen, open from the new icon, sign in again, then turn notifications on from Settings. (Sessions and push subscriptions cannot be copied between addresses.)

### iOS limits (honest)
- An installed iPhone app belongs to one address. Apple gives no way to force a return into the standalone window from another address. The reliable approach is: same address for start and return (now the case once the Supabase list is fixed), and one clean re-install from bmn.us.mw.
- Whether an old icon, when it forwards to the new address, stays inside the app window or opens a Safari sheet is UNVERIFIED (needs your iPhone).

## B. Login page
Plain black (dark) / white (light), no glow or card, one flat red logo, flat fields, solid red main button, outlined buttons, a real Google "G" on Continue with Google, blue text links. Same buttons, ids and behaviour as before.

## C. Also in this delivery (from the earlier request)
- Settings > Appearance > Liquid Glass: Clear (default) / Frosted / Tinted, remembered, applied to every glass surface; alerts and sheets stay frosted. New file `bmn-glass-modes.css` (generated from all existing glass rules, no second glass engine).
- Plain OLED black / white pages; new black/white loading screen (the light-blue is gone).
- Microphone: voice notes and video recording retry on the iPhone's slow audio switch and show an honest message (blocked / no microphone / busy) instead of always "No microphone found".

## D. Tests ACTUALLY RUN (Chromium emulation only, no real Safari/iPhone)
- t_oauth_domain.js (NEW): 18 pass. Old hosts forward with path+query kept; hash visible to the app after the hop; no loop; official, preview and localhost hosts untouched; Google button uses https://bmn.us.mw/; sign-in return restores session once with the right tokens, tokens still in the address while restoring, address clean afterwards, installed app does not show the login screen after success; failed return creates no session and leaves a clean address; ?code is exchanged once.
- t_entry.js: 27 pass (iPhone, Android, desktop profiles).
- t_glass_modes.js: 14 pass iPhone and desktop, 14 pass Android.  t_mic.js: 4 pass.
- iPhone: t_design 76, t_settings_sync 7, t_bottom 89 (one run had a flaky video-pixel check that passed on two reruns), t_firstpaint 4, t_banner_glass 24, t_dock_create_hub 47, t_popups 23, t_stories 22, t_audio_leak 15, t_notif_preview 6.
- Android and desktop: t_design 76, t_banner_glass 23, t_settings_sync 7 (each).
- `node --check` on every changed .js; vercel.json parses.
- Tests updated on purpose (not weakened): t_bottom (black is now allowed as the dark page; light margins are white), t_firstpaint (white splash in light, black in dark).

## E. NOT testable here, needs your iPhone / Android
- Real Google sign-in end to end and the iOS standalone window behaviour.
- Whether Supabase currently falls back to the old Site URL (settings not readable from here).
- Forwarding on the live Vercel domains (my test uses mapped fake hosts; the live redirect applies after you upload vercel.json).
- Microphone fix on a real iPhone; how Clear glass looks on real WebKit; swipe-back, reload/hang after 5 minutes.

## F. Not done yet (next)
Sheet "blink twice", composer/keyboard jump, scroll-edge blur under floating buttons on every page, owner profile background, Spotlight and Search page redesigns, unifying the old "Text story" create option, reload/hang investigation.

## G. Safety
No push, merge or deploy was done; no Supabase, Render or Vercel setting was changed. Pop Up migration 007, the profile/privacy SQL and the story-likes migration are still NOT applied.
