# Front page + Spotlight browser tests (TEST ONLY)

These tests run the real `index.html` in Playwright Chromium against a local fixture backend
(`frontdb.js`, port 8130) and a static server (port 8124). They never contact Supabase, R2 or Render.
The fixture data in `seed.js` is clearly synthetic and is never shipped.

Chromium in this environment has no H.264 decoder, so the test clips are WebM files you provide:
`MEDIA_DIR` must contain `clip1.webm` … `clip5.webm` (any short clips) and optional `thumb1.jpg` … `thumb5.jpg`.

```
MEDIA_DIR=/path/to/media tests/front/run.sh t_front.js                  # Phase 1 front page (17 checks)
MEDIA_DIR=/path/to/media tests/front/run.sh t_spotlight.js              # Spotlight + edge-to-edge, iPhone viewport
DEVICE=android MEDIA_DIR=/path/to/media tests/front/run.sh t_spotlight.js
DEVICE=desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_spotlight.js
MEDIA_DIR=/path/to/media tests/front/run.sh t_probe_notch.js            # diagnostic: what paints over an emulated notch
MEDIA_DIR=/path/to/media tests/front/run.sh t_bottom.js                 # iPhone bottom edge: short iOS viewport + safe area, both themes (89 checks)
MEDIA_DIR=/path/to/media tests/front/run.sh t_design.js                 # design phase: feed post age, profile (ordinary vs owner), Settings control centre, both themes (76 checks)
MEDIA_DIR=/path/to/media tests/front/run.sh t_probe_bottom.js           # diagnostic: what paints the bottom band
MEDIA_DIR=/path/to/media tests/front/run.sh t_messaging_v2.js          # Messages redesign: Inbox, chat, swipe-back (CDP touch), history back, scroll memory, iPhone/Android/desktop, dark/light, reduced motion (108 checks)
MEDIA_DIR=/path/to/media tests/front/run.sh t_repair.js                  # Messaging/glass/profile repair: full-screen, engine glass (CSS fallback in the lite tier), AI opt-in (stubbed /api/companion), swipe-back + finger-linked dock, browser back, avatars (bare path -> signed URL, broken-image fallback), offline cache + reconnect, profile grid tiles
MEDIA_DIR=/path/to/media tests/front/run.sh t_studio.js                  # Create Studio (53 checks): picker, select/rearrange, trim/split/speed/crop/rotate, filters, text, audio, export, publish via the real R2 presign path (stubbed at the network edge), back/Escape. DEVICE=iphone|android|desktop
MEDIA_DIR=/path/to/media tests/front/run.sh t_cover.js                   # Profile cover photo (87 checks): crop preview, 1280x560 JPEG into <uid>/covers/, replace deletes the old file, two-tap remove, failed save leaves no orphan, offline-queued save, other users' covers read-only, pre-migration (no cover_url column) state. Needs portrait.png (any tall image) in MEDIA_DIR. iphone-dark/light, android, desktop in one run
MEDIA_DIR=/path/to/media tests/front/run.sh t_camera_drafts.js          # Camera-first Create + cloud drafts (iphone/android/desktop via DEVICE): in-app camera opens first, flip/zoom/torch, record + photo -> editor, multi-import, save draft / reopen / delete, owner-only, failed upload + retry publishes once, permission-denied and unsupported fallbacks, Back/Escape. Uses a synthetic camera stream (no real camera)
MEDIA_DIR=/path/to/media tests/front/run.sh t_msg_actions.js             # Message actions on the live (original) messages schema: long-press menu, reply (reply_to_message_id), swipe-to-reply, copy, forward, save, hide/delete for me, edit, unsend, report, reactions, New group button + the explanation when the groups tables are missing. 62 checks over iphone, android, desktop in one run
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_dock_create_hub.js   # Dock surface (single glass layer, no backplate, Create plus visible, dark+light) and the Create hub tiles/inputs/story hand-off
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_upload_motion.js   # Uploader repair (Upload opens the picker, photo/video, cancel/close/back, independent of Create), liquid open/close motion, reduced motion, Quick Glass tiers, camera stream release, hidden-surface animation pausing (54 checks per device)
```

If `run.sh` reports "Permission denied" (the executable bit can be lost on upload), run it as `bash tests/front/run.sh …`.

`t_bottom.js` uses `iphone_env.js` (390×844 iPhone, safe-area top 47 / bottom 34, `navigator.standalone = true` for the
home-screen app). It reads the computed background of `html`, `body` and `#lgtt` and decodes screenshot pixels of the
bottom 34 px in every view, in dark and light, after a live theme switch, after rotation and after returning to the app.
It also emulates the real installed-app bug, where iOS reports a viewport one status bar short (797 on an 844 screen), and checks
that the document, app shell, stage and every page layer reach 844 while the dock stays inside the reported viewport.

The iPhone notch is emulated with Chromium's `Emulation.setSafeAreaInsetsOverride` (top 59 px, bottom 34 px).
That is not iOS Safari: real-device checks are listed in the delivery README.

Database side (migration 004) is tested separately against a disposable local PostgreSQL:
`spotlight/db/run_trends_tests.sh`.

`t_messaging_v2.js` uses `msg_seed.js` (synthetic conversations, a 40-message thread, an image message) and re-seeds the fixture for every
device/theme combination. Swipes are synthesised with the Chrome DevTools protocol (`Input.dispatchTouchEvent`), which produces genuine
touch pointer events in Chromium. That is emulation: it is NOT iOS Safari and NOT an Android phone. See docs/MESSAGING-REDESIGN.md for the
checks that still need a real device.

Added in the sign-in / update / glass / profile phase:

```
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_update_offline.js   # New-version layer (own ETag server on 8141): precache, deploy -> update pill, offline reload shows the NEW version (16 checks)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_auth.js              # Sign-in/up: show-password eye, plain-language errors, resend, Enter key, autofill (31 checks)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_banner_glass.js       # Liquid Glass in-app banner: drop, drag, tap, auto-hide, reduced motion, push invitation card (SHOT_DIR=... saves screenshots)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_profile_spotlight.js  # Spotlight events + pictures on the search page; followers/following/likes, avatar and cover on everyone's profile (19 checks)
```

Added in the camera / editor / press-and-hold / sound / heat phase (all Chromium emulation, none on a real phone):

```
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_camera_modes.js    # Glass mode carousel in the + camera: order, default, pill morph, tap + touch swipe, slo-mo preset reaches the Studio, no time-lapse, portrait soft focus on real pixels (32 checks; SHOT_DIR=... saves screenshots)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_studio_tools.js    # Editor Tools tab: mirror/flip, fades, sharpen/vignette/grain, colour-key remove background, stickers, freeze frame, speeds, baked photo (46 checks)
tests/front/run.sh t_press_hold.js                                                                # Bubble / row sink-pop-spring on long press, cancel on scroll, reduced motion (iPhone + Android profiles, 30 checks)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_audio_leak.js        # No audible video/audio on 13 pages once the For You feed is left (15 checks, includes a sensitivity check)
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_perf_heat.js         # Decoder count, idle wake-ups, long-session cool-down, "Cool & light mode" switch (8 checks)
```

`t_studio_tools.js` writes its own small PNG fixtures to the system temp folder. GPU load and temperature cannot be measured in this setup.
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_camera_zoom.js    # Apple-style zoom: chips, circular dial, per-device limits (hardware lens vs digital stills), saved photo matches the live view
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_media_guard.js    # one video at a time, Now Playing scrubbed, AirPlay/PiP blocked, off-screen/hidden pause
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_press_hold.js    # tap/press feedback: messages never shrink, controls settle once, finger drift releases
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_i18n.js    # 17 languages: picker, switch, restore English exactly, RTL for Arabic, remembered after reload
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_tour.js    # guided tours: first-run tour, Back/Skip/Done, skipped missing targets, translated, one-time tips, replay row
DEVICE=iphone|android|desktop MEDIA_DIR=/path/to/media tests/front/run.sh t_refract.js    # glass refraction: Chromium pixel test (rim bends stripes, middle untouched); iPhone/WebKit profile must stay off
