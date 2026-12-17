# Camera mode picker, editor tools, press-and-hold feel, sound leak and heat/lag

Phase of 14 to 15 December. Everything below was checked in Chromium emulation only (iPhone, Android and desktop profiles).
Nothing was run on a physical phone. The list of things that need a real device is at the end (section 8).
No database change is needed for any of this phase.

## 1. Sound kept playing when you left the For You feed (`index.html`, `bmn-studio.js`)

Cause: the reels player only paused for some pages. The Create hub, Edit profile, the story composer and the Creator Studio were not on its
"blocked" list, so the clip behind them stayed audible.

Fix: `isBlocked()` now also covers those four, and the Studio tells the player when it opens and closes (`LGTT.resume()`).
Comments and share sheets still keep the clip playing, as before. Only the current clip and its two neighbours keep a video element
with a source (was current + 2 ahead).
Test: `t_audio_leak.js` walks 13 pages (Discover, Spotlight, both profiles, inbox, Create hub, Settings, Edit profile, Studio, camera, a post
from a grid, feed closed, app hidden) and fails if any audio or video element is audible. It has a sensitivity check, so a silent test
cannot pass by accident.

## 2. Heat and lag (`bmn-perf.js`, `index.html`)

What was found with the Chromium CPU profiler on the feed: very little script work while idle, no layout, and only 4 to 5 glass blur
layers on screen. So the likely causes on a phone are long sessions, video decoders and blur. What changed:
- Hidden-tab timers are gated, the background canvas sleeps, the reel clock ticks every 500 ms when no slide is moving.
- Long-session cool-down: after 10 minutes in the foreground, decorative per-frame effects stop for the session (not saved).
- The Settings switch "Data saver" is now **Cool & light mode**: it drives the same performance governor (level 2) instead of only a style flag.
- Fewer video decoders alive (see section 1).

I could not measure temperature or GPU load here. These changes remove work, and real-device confirmation is still needed.
Known and not fixed: the glass bundle leaves about 8 listeners and 7 IntersectionObservers behind per tab change. That needs a rebuild of the
bundle, which was off limits.

## 3. Camera mode picker (`index.html`, `bmn-studio.js`)

The camera opened by the Create (+) button now has the iPhone-style carousel from your screen recording:
SLO-MO, 15S, 60S, PHOTO, PORTRAIT (Time-lapse was removed on request). Swipe or tap. A glass pill morphs to the width of the selected label, the selected
label is yellow, the ends fade out, a light haptic fires on each change.

- It is optional: VIDEO (60 s) is the default, so people who just press record get exactly what they had before.
- SLO-MO is a real-time recording with a speed preset. The Studio applies it as an ordinary clip speed (0.5x) that you can
  change afterwards. It only appears when the camera is opened from the Studio, because only the Studio can apply the speed.
  Drafts saved before the removal that still carry a time-lapse preset keep working in the Studio.
- SLO-MO asks the camera for 60 fps. The message under the picker says what the phone really gave (for example "This camera runs at 30 fps,
  so slow motion will look less smooth").
- PORTRAIT is a soft-focus effect: sharp oval in the middle, blurred surroundings, live preview and in the saved photo. The web gives no depth
  data, so it is **not** the iPhone depth effect. The camera says this on screen.
- PANO is not offered. A truthful panorama needs motion-tracked stitching that the browser camera cannot do.
- Cool & light mode and the Android/desktop light tier replace the live blur with a flat tint.
- Studio speeds are now 0.25x, 0.5x, 1x, 1.5x, 2x, 4x, 8x.

Test: `t_camera_modes.js` (32 checks per device). `t_camera_drafts.js` (73 checks per device) still passes unchanged.

## 4. Editor tools, CapCut style (`bmn-studio.js`, `bmn-studio.css`)

New **Tools** tab in the editor (after Audio). All free, all on the device, nothing uploaded.
- Mirror and Flip.
- Freeze frame (splits the video at the playhead and inserts a 2 s still).
- Fade in / Fade out (0 to 2 s).
- Sharpen, Vignette, Film grain.
- **Remove background**: green screen, blue screen, or tap any plain colour on the picture; then pick the colour that goes behind the subject
  (8 swatches). Strength and edge softness sliders. Works on photos and videos, and is baked into the posted file.
- Emoji stickers (drawn through the existing text layer, so you can drag, resize and delete them in the Text tab).
- Extra speeds (section 3).

Honest limits:
- Remove background is a **colour key**, not AI cut-out. It needs a plain, evenly lit background. A busy room will not be removed.
  An automatic person cut-out needs a machine-learning model downloaded to the phone and run on every frame. That cannot be tested here and
  would work against the heat and lag fixes, so it was not added. If you want it, it needs a real-device trial first.
- Not included, because they cannot be done truthfully in the browser here: reverse, auto captions, noise removal, AI effects, a music library.
- Untouched media is still uploaded as the original file. Any tool above (even Mirror) makes the editor re-render it, and that is tested.
- Older saved drafts open fine: the new fields default to "off".

Test: `t_studio_tools.js` (46 checks per device) reads real pixels from the preview, bakes a photo through the publish path and checks the uploaded JPEG.

## 5. Press-and-hold feel (`bmn-motion.js`, `bmn-messaging.js`)

New `BMNMotion.hold(el)`. While you hold a chat bubble or a conversation row, it sinks slightly (scale only, no filters). When the menu opens it
pops back with a small spring and the menu blooms from the bubble (as before). If you lift early, or start scrolling or swiping, it springs
back and nothing opens. Reduced motion and the lowest performance tier skip the sink completely; the long press itself still works.
Buttons already had a press response, and sheets and menus already open from the control that was pressed.
Test: `t_press_hold.js` (30 checks on iPhone and Android profiles, touch through DevTools input events).

## 6. Files changed

See the delivery message for the exact repo paths. No database file changed.

## 7. Database

No new database needs in this phase. Two earlier updates are still waiting for your decision: the full message actions update (M3) and the
Spotlight pictures update (S1). Nothing was applied.

## 8. Needs a real device (not proven by this phase)

iPhone Safari / home-screen app and one Android phone:
- Carousel feel: swipe momentum, snap, haptic, yellow label, pill morph; portrait live blur performance.
- Slo-mo frame rate actually delivered, and that the Studio plays and exports 0.25x clips on Safari.
- The new editor shader on iOS GPUs (sharpen, grain, background key), a key on real green-screen footage, freeze frame on a long video.
- Press-and-hold feel with a real finger, and that iOS does not show its own text-selection callout over it.
- Sound: switch pages with a clip playing and listen; also with the screen locked.
- Heat: use the app for 15 to 20 minutes and compare with and without Cool & light mode.
