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
```

The iPhone notch is emulated with Chromium's `Emulation.setSafeAreaInsetsOverride` (top 59 px, bottom 34 px).
That is not iOS Safari: real-device checks are listed in the delivery README.

Database side (migration 004) is tested separately against a disposable local PostgreSQL:
`spotlight/db/run_trends_tests.sh`.
