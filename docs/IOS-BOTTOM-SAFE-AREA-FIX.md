# iPhone: the page stops before the bottom of the screen

Branch: `fix/ios-bottom-safe-area` (local, based on main `ef4570c`). Nothing has been committed, pushed or deployed.
There are no backend, database, Supabase, R2, Render, manifest or `index.html` changes.

## What is wrong

In the installed iPhone app the page ends 47pt above the bottom of the screen. Both of your screenshots end at exactly
pixel row 2390 of 2532, which is 797pt on an 844pt screen. The strip under it is not part of the page; it only shows the
page's background colour (`#000` before, the theme colour after the previous attempt).

## Root cause

1. **iOS behaviour.** WebKit lays out an installed home-screen app that uses `viewport-fit=cover` with the
   `black-translucent` status bar **one status bar short** (`innerHeight` 797 instead of 844). Other projects report the same
   thing (see Sources). It happens while the document is no taller than that short viewport.
2. **BMN.** `index.html` pins the document to that short viewport:
   `html.bmn-community-app, … body { position:static!important; height:100%!important; overflow:hidden!important }` (line ~9683).
   The document therefore never grows past 797. The app shell (`#lgtt`) and the stage (`#lgttStage`) are sized by
   `bmn-fullscreen-js` from `innerHeight` (797). Every page lives inside the stage: the feed, Profile, Messages (`#bmnMsg`,
   `position:absolute; inset:0`), Spotlight and Inbox. So every page ends at 797.
3. The Layout Lab option **"Extend app +47pt"** made the shell taller without making the document taller. iOS then cut the
   shell, and the dock with it, at 797. That is the cut-off dock in your Messages screenshot. If that option is still on on
   your phone, turn it off: triple-tap the top edge of the screen to open the Lab.

## The fix (iPhone home-screen app only)

**A. The document reaches the bottom of the screen** (`bmn-front.js`)
- `html` and `body` get an inline `min-height` equal to the physical screen height. That is 844 in portrait, and in
  landscape the short side of the screen.
- This only applies when the device is iOS, the app is installed (standalone) and Community is open.
- Per the reports, a document that is as tall as the screen is what makes WebKit give the app the full screen. Everything
  then lays out to 844 on its own, and the dock returns to its normal place (20.4pt from the bottom, above the home indicator).

**B. Safety net if a device still reports the short viewport** (`bmn-front.js` + `bmn-front.css`)
- The app shell and stage are extended to the physical bottom through the existing `window.__bmnExtra` hook in
  `bmn-fullscreen-js`, so the page itself (feed, Profile, Messages, Spotlight) runs on to the bottom edge.
- The dock keeps exactly its current physical position, inside the area iOS reports (`--bf-ios-gap` and `--bf-ios-lift`), so it
  can never be cut off.
- Scroll areas keep their bottom padding for the dock, so their last items stay reachable above it.
- The shell is extended only when iOS also reports the home-indicator inset. Without that inset, bars that pad themselves
  with it could otherwise sit under the indicator.
- The taller document is never left scrolled; only the keyboard may move it.
- If a Layout Lab "Extend app" or "100lvh" experiment is on, the Lab wins and bmn-front does not add to it.

**Unchanged**
- Android, Safari tabs and desktop: none of this code runs there.
- The dock's size, glass and interactions.
- The home indicator. No bar or rectangle is added, and no backgrounds were changed for this fix.
- The background-colour sync from the previous attempt stays only as a fallback colour behind the page.

## Files

| Path | Status |
|---|---|
| `bmn-front.js` | MODIFIED (v1.2.0) |
| `bmn-front.css` | MODIFIED |
| `tests/lib.js` | MODIFIED (test only) |
| `tests/front/iphone_env.js` | NEW (test only) |
| `tests/front/t_bottom.js` | NEW (test only) |
| `tests/front/t_probe_bottom.js` | NEW (test only) |
| `tests/front/README.md` | MODIFIED (test only) |
| `docs/IOS-BOTTOM-SAFE-AREA-FIX.md` | NEW |

## Tests

### Run here (Playwright Chromium emulation; NOT Safari, NOT a real iPhone)

`tests/front/t_bottom.js`: **89 / 89**.

The real bug is emulated as a 797pt window on an 844pt screen, with a 47pt top inset and a 34pt bottom inset, in the
installed-app mode. It runs in dark and light, on the feed, Profile, Messages and Spotlight.
- The document, body, app shell and stage all measure 844.
- Every full-width page layer at the bottom edge ends at 844 and none stops at 797. Messages (`#bmnMsg`) ends at 844.
- The dock is 64pt tall at 789, inside the reported area, and the page does not scroll.
- A forced scroll of the document is undone.
- When the window then becomes the full 844, the extension is removed and the dock goes back to 20.4pt from the bottom.
- With no bottom inset reported, the document is still full height but the shell is not extended.
- With the Layout Lab extension on, the Lab is left in control.
- The earlier checks also pass: the full-screen app in both themes, a live theme switch, rotation, returning to the app,
  Safari tab mode, Android and desktop.

Regression suites:

| Suite | Result |
|---|---|
| Front page | 17 / 17 |
| Spotlight on iPhone / Android / desktop | 42 / 36 / 36 |
| Messaging t1–t5 | 27, 20, 23, 17, 15, all passed |
| Notifications | 65 / 65 |
| Back navigation | 11 / 11 |

Limits of the emulator:
- Chromium cannot reproduce WebKit's short-viewport behaviour itself.
- It cannot screenshot pixels beyond the reported viewport.
- So these results prove the layout (sizes and positions), not the final pixels on an iPhone.

### Needs a real installed iPhone app (not done here)

1. Update the files, then fully close the app (swipe it away) and reopen it.
2. Open the Layout Lab (triple-tap the top edge) and check that "Extend app +47pt", "+34pt" and "100lvh" are **off**. Then read
   the first lines of the readout:
   - **Main fix worked:** `inner 390x844` and `screen 390x844`, and `overlay 0→844 stage 0→844`.
   - **Safety net active:** `inner` still shows 797 while `overlay`/`stage` show `0→844`.
3. In dark and light, on the feed, Profile, Messages and Spotlight: the page continues behind the home indicator with no
   separate strip, and the dock is fully visible above the home indicator.
4. Scroll Profile and Messages to the end: the last items are reachable above the dock.
5. Open a chat and type: the composer and keyboard behave as before.
6. Rotate, lock and unlock, and switch apps and come back.

## Remaining iPhone-only uncertainty

- Part A relies on WebKit giving the full screen once the document is screen-tall. That is reported by other projects but not
  verified on your device.
- If it does not happen, part B draws the page under the home indicator. This assumes iOS draws document content there.
  Your screenshots show the page's background colour there, which suggests the web view does cover it, but only the device
  can confirm it.
- If neither works, the remaining option is changing the status bar style from `black-translucent` to `black`. That needs an
  `index.html` change and a reinstall of the app, and it gives up drawing under the clock. I did not make that change.

## Sources

- [kirinnee/ferretry #668](https://github.com/kirinnee/ferretry/pull/668): document min-height fix for the short iOS standalone viewport.
- [jamesroyston/CleanTube #8](https://github.com/jamesroyston/CleanTube/pull/8): same symptom, `100lvh` approach.
- [mariusgassen/airtag-sentry #23](https://github.com/mariusgassen/airtag-sentry/pull/23): same symptom, status-bar-style approach.
- [WebKit bug 301108](https://bugs.webkit.org/show_bug.cgi?id=301108): related iOS 26 viewport/safe-area regression (open).
