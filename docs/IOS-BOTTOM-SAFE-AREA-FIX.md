# iPhone bottom safe-area strip: fix notes

Branch: `fix/ios-bottom-safe-area` (local, based on main `ef4570c`). Nothing has been committed, pushed or deployed.
No database, Supabase, R2, Render or manifest changes were made.

## 1. Root cause

When the Community app is open, the page canvas is forced to **pure black in both themes**:

| Rule | Where |
|---|---|
| `html.bmn-community-app, html.bmn-community-app body { background:#000 !important }` | `index.html` line ~9203. This is the rule that wins. |
| `html.bmn-community-app:not(.lab-blur) #lgtt { … background:#000 !important }` | `index.html` line ~9683 |
| `html.bmn-community-app body { background:#05070d !important }` | `index.html` line 32 (overridden by 9203) |

BMN's own layers (the feed, page surfaces and dock) paint correctly wherever they cover the screen. iOS, however, paints
from the **page canvas** (html/body) in two places:

- in any area it leaves outside the page's layout height (the home-screen-app quirk where `innerHeight` is shorter than the screen);
- around the web view behind the home indicator.

That canvas was `#000`, so the strip was black in light theme and a different black from the dark surface (`#05060d`) in dark theme.

The other suspects were checked and are **not** what paints the strip in the Community app:

- **`bmn-pwa-cross-device-dock-fix`** pads `#bmn-app-root`, which is the personal BMN page, not the Community app.
- **`bmn-fyp-search-dock-spacing-fix`** positions the old `.app-dock`, which is hidden in the Community app. Its `--lg-dock-space` is already overridden by `bmn-front.css`.
- **The manifest colours (`#070711`)** only affect the launch splash and the system background. A manifest cannot change with the theme.

None of these was proven redundant, so all were left unchanged.

The previous edge-to-edge attempt also contributed. It stretched `#lgtt` past the viewport (`window.__bmnExtra`), and if
iOS does not paint below the layout viewport, that pushes the bottom of the dock into a clipped zone. That would match
"the strip interrupts the dock". **The stretch is withdrawn.**

## 2. Files changed

| Path | Status | What |
|---|---|---|
| `bmn-front.js` | MODIFIED (v1.1.0) | The canvas follows the surface at the bottom edge. iOS gap is measured. Stretch withdrawn. |
| `bmn-front.css` | MODIFIED | `--bf-dock-b` subtracts the measured iOS gap. The value is unchanged everywhere else. |
| `tests/lib.js` | MODIFIED (test only) | `newUser` accepts `ctx` and `init` options (additive). |
| `tests/front/iphone_env.js` | NEW (test only) | iPhone 390×844, safe-area insets, `navigator.standalone`. |
| `tests/front/t_bottom.js` | NEW (test only) | 59-check regression test. |
| `tests/front/t_probe_bottom.js` | NEW (test only) | Diagnostic that lists what paints the bottom band. |
| `tests/front/README.md` | MODIFIED (test only) | How to run the new tests. |
| `docs/IOS-BOTTOM-SAFE-AREA-FIX.md` | NEW | This note. |

Not changed: `index.html`, `manifest.webmanifest`, `bmn-glass/*`, messaging, notifications, Spotlight logic, Settings and the database.

## 3. Before / after behaviour

**Canvas (html, body, #lgtt)**

- **Before:** `#000 !important` in dark and light, regardless of the view.
- **After:** `bmn-front.js` reads the first opaque surface at the bottom edge of the screen. It skips html, body, `#lgtt` and the dock. It sets that colour as an inline `!important` background on html, body and `#lgtt`.
  - Light pages use `rgb(243,245,251)`. Dark pages use their own surface, for example `rgb(5,6,13)`. The feed uses the stage colour behind the video.
  - If nothing opaque is found, it falls back to the theme colour.
  - It re-runs on: view changes, sheets opening, theme changes (including System mode following the device), rotation, `pageshow`/return to the app, and a 1-second backstop.
  - When the Community app closes, the inline styles are removed and the original rules apply again.
  - On desktop, where the stage is a centred column, `#lgtt` is left untouched so the margins keep their look.

**Dock**

- **Before:** `bottom = max(12px, 0.6 × safe-area-bottom)` (20.4 px on a 34 px home indicator). `#lgtt` was stretched by `__bmnExtra`.
- **After:** the same value whenever iOS gives the page the full screen, so dimensions, glass, indicator and position are unchanged. When iOS leaves a gap below the page (measured as `screen height − max(innerHeight, visualViewport.height)`, only on iOS home-screen apps, only 3–60 px, never while the keyboard is open), the dock offset becomes `max(8px, 20.4px − gap)`. The dock then stays about 42 px above the physical bottom instead of floating higher, and it is never clipped. `#lgtt` is no longer stretched.

The home indicator is not hidden or covered. No HTML bar or rectangle was added, and the dock was not moved up.

## 4. Tests

### Run here (Playwright Chromium emulation; not Safari, not a real device)

| Suite | Result |
|---|---|
| `tests/front/t_bottom.js`: iPhone standalone dark + light in feed, Discover, Profile, Spotlight and Inbox; live theme switch both ways; rotation; return to app; iOS gap case; Safari browser mode; Android; desktop | **59 / 59** |
| `tests/front/t_front.js` (front page) | 17 / 17 |
| `tests/front/t_spotlight.js`: iPhone / Android / desktop | 42 / 36 / 36 |
| `tests/t1–t5` (messaging) | 27, 20, 23, 17, 15, all passed |
| `tests/t9_notifications.js` | 65 / 65 |
| `tests/t11_nav_back.js` | 11 / 11 |

What `t_bottom.js` actually verifies in both themes:

- the **computed** `background-color` of html, body and `#lgtt`;
- the **decoded screenshot pixels** of the bottom 34 px (left of, right of and under the dock), compared with the page above;
- that the light band is light (luminance > 200) and the dark band is the dark surface (not pure black);
- that the dock is 64 px tall and sits 12–24 px from the bottom;
- that `#lgtt` ends at the viewport bottom.

### Needs a real device (not done; I have no iPhone or Android here)

1. iPhone, Home Screen app, **dark** theme: the strip behind the home indicator matches the page in Profile, Discover, Inbox and Spotlight, and the video continues to the bottom on the feed.
2. Same in **light** theme: there should be no black strip.
3. Switch the theme in Settings, and with System mode switch iOS appearance in Control Centre, without reopening the app.
4. Rotate to landscape and back. Lock the phone, unlock it, and swipe away and back to the app.
5. The dock sits clearly above the home indicator and is not cut off at the bottom.
6. Safari browser tab (not installed): there should be no black band above Safari's toolbar.
7. Android Chrome (installed and in the browser) and desktop: unchanged.

## 5. Remaining iPhone-only limitations

- Chromium cannot render pixels outside the layout viewport. The iOS "page shorter than the screen" case is therefore verified through the computed canvas colour and the dock arithmetic, not through screenshot pixels. Only a real iPhone shows the final pixels there.
- `manifest.webmanifest` `background_color` (`#070711`) cannot follow the theme. It affects the launch splash, and possibly the strip during the first frames before the page script runs.
- In Safari browser mode, the toolbar and its background are drawn by Safari, not the page.

## Not part of this fix

In light theme, the empty-state heading "No videos yet" on Profile is white on the light page. This is visible in the test screenshots and already exists on main. It is left for the Settings/Profile batch.
