# Uploader repair, iOS 26 style open/close motion, Quick Glass and performance

Everything below was checked in Chromium **emulation** (Playwright iPhone 14 / Pixel 7 / desktop profiles). Nothing here has been tested on a physical iPhone, real Safari or a real Android phone. See "Needs a real device" at the end.

## 1. The uploader bug: actual cause

The camera-first Create change routed `window.bmnShowCreateComposer`, `bmnCV20.open` and `bmnCV20.pick` through the Studio's `openGuarded`, which opens the in-app camera first. The Create sheet's **Upload an edit** button (`data-create="upload"`) calls `bmnShowCreateComposer`, so it opened the camera instead of the media picker. A probe confirmed it: tapping Upload produced `#bmnCam`, no file chooser.

Fix (`bmn-studio.js`): new `openUploader()` opens the Studio media step and clicks its hidden `input[data-in="lib"]` (photos and videos, multiple) in the same call stack as the tap. `bmnShowCreateComposer`, `bmnCV20.open/pick` and the camera's library fallback now call it. It has a 700 ms double-tap guard and a sign-in check. Dock Create and Record are untouched and still open the camera first.

Two related fixes found while testing:
- `index.html`: the Upload option opened the picker from a 140 ms `setTimeout`. iOS Safari is strict about file pickers outside the user-gesture call stack, so the timer was removed.
- Closing the uploader (button or system Back) also closed the Reels overlay behind it, because the Studio's own `history.back()` was seen by Reels' popstate handler. The Studio now answers through the existing `bmnBackStep` hook (`__bmnStudioBack`) and the existing `__bmnCamSwallow` flag. Reels stays open.

## 2. Liquid open/close motion (new `bmn-motion.js`)

Web Animations API only, transform and opacity. Surfaces grow out of the control that was tapped (origin tracked from capture-phase pointer/click/key events, valid 1.5 s) using a sampled damped spring (about 3% overshoot, height lagging width for a liquid squash) with a subtle edge-light rim. Close is a smootherstep pull back into the origin, fading over the last 55%.

Modes: `full` (iPhone/desktop), `lite` (Android or saver level 1: scale + fade, no rim), `fade` (prefers-reduced-motion or saver level 2: opacity only), `off` (`?motion=off`).
Wired into: Reels layers (`openLayer`/`closeLayer`: sheets, modals, menus), the in-app camera, the Studio, and messaging sheets and context menus. The camera stream is stopped synchronously on Close, before the exit animation. Inline `transition`/`animation`/`transform-origin` are restored afterwards; a dragged sheet keeps its own physics.

## 3. Quick Glass on iPhone

Review result: iPhone already runs the `ios` tier with the existing glass engine (`bmn-glass`), about 56 `.lg-glass` elements, dock/pills/sheets/modal cards bridged. Android stays on the `lite` tier (CSS-only frosted glass, no engine) and desktop keeps its profile; both unchanged. No second glass system was added.

One gap: the long-press quick menu (`.lgtt-menu`) is not in the engine's bridged families and stayed on an old blur. `Menu.open` now gives it the same `bmn-surface` / card material as `.lgtt-modal-card` on non-lite tiers. A proper fix is adding `.lgtt-menu` to `FAMILIES` in `glass/src/bridges/Surfaces.tsx` and rebuilding `bmn-glass.js`; the minified bundle was deliberately not patched.

## 4. Performance

- Decorative ambient loops (`lgttAmb`, `lgttDrift`, BMN card shine) now also pause while the camera or the Studio covers the app (existing Stage 1A gating already covered closed overlay, Inbox, Board, hidden tab, saver level, reduced motion).
- Motion uses transform/opacity only, runs no rAF loop, and holds no animation after finishing (`BMNMotion.running() === 0`).
- Camera stream is released on Close before the exit animation; the preview element drops its `srcObject`.
- Audit notes: idle rAF measured about 2 calls per 2 s after boot; the Studio/camera cycle leaves no rAF loop behind once Reels stays open (earlier the overlay closing switched the background canvas to a 30 fps rAF loop).

## 5. Tests

`tests/front/t_upload_motion.js` (54 checks per device): Upload opens the picker, not the camera; photo and video selection continue into the editor; cancel, Close, Back; Upload and Create independent in both orders; double tap opens one chooser; open/close animations complete and clean up; camera stream release; reduced motion is opacity only; Quick Glass tier per device; ambient loops paused under camera/Studio; rapid open/close; no page errors.

## 6. Needs a real device

- The iOS Safari file picker from a genuine finger tap (emulation only proves the chooser event fires).
- Real Liquid Glass look and frame pacing on an iPhone; Android and desktop frame rate with the spring motion.
- Real camera hardware (the tests use a canvas stream) and stream release on a phone.
- Reduced-motion setting on iOS and Android.
