# Dock video refraction (prototype) and the R2 CORS question

Status: **experimental, OFF by default.** Nothing here touches R2, Render, Supabase or any backend. Nothing in this document has been run
on a real iPhone yet.

## 1. What it is

`bmn-dock-refract.js` draws the playing For You video through the floating dock with a small WebGL fragment shader. One height field
covers the whole capsule: the picture is magnified everywhere (never 0 in the middle, strongest mid-dock), bent along the rim
(0 exactly on the centre line, so there is no centre/edge seam) and split a little in colour at the rim. The engine's own glass (rim
light, icons, selection lens) stays on top, and no extra backplate is added: the canvas is the first child of `#lgttDock`, clipped to the
dock's own shape. The feed's bottom shade is modelled inside the shader, so the glass shows what is really behind it.

This is real per-pixel refraction of the live video. Everything else on iOS Safari (cards, sheets, composer, buttons) is blur + rim +
tint, which is a simulation; WebKit cannot run `backdrop-filter:url(#svg)`.

### Switch

| URL | Effect |
|---|---|
| `?dockrefract=on` | on (remembered on this device) |
| `?dockrefract=debug` | on, plus a small status badge at the top-left (for phone testing) |
| `?dockrefract=off` | off and forgotten |
| nothing | **off.** The file registers `window.BMN_DOCKREFRACT` and does nothing else: no observer, no listener, no canvas, no WebGL, no attribute changes. |

### It stops completely (canvas removed, GL context released, callbacks cancelled) when

the switch is off, the feed is not the open view (Inbox, camera), the tab is hidden, the performance governor is above level 0
(`bmn-fx-1` / `bmn-fx-2`), the user prefers reduced motion or reduced transparency, the engine glass is not mounted (Android lite tier),
WebGL is unavailable or lost, the video is not readable (see below), or its own cost is too high (>9 ms CPU per frame measured on the
device; it drops to ~15 fps above 4.5 ms first).

### Scheduling

No polling timer and no loop of its own. Frames come from `requestVideoFrameCallback` on the active video (one callback per presented
frame, capped to ~33 fps). A one-shot `requestAnimationFrame` only handles a paused video or a layout change.

## 2. The legacy dock canvas (`canvas.bmn-rf`, "bmn-lg-refract") was doing invisible work

- The engine hides every `#lgttDock` child except its own host (`opacity:0 !important`), so on iOS and desktop the canvas was never visible.
- It still ran `getImageData`/`putImageData` about 20 times a second (measured), and in production it can never succeed: the feed
  videos have no `crossorigin` attribute, so the canvas is tainted and the first read throws `SecurityError`, after which the code
  gives up. It only ever worked with same-origin video (local testing).
- Change: `frame()` now idles (one 1.5 s timer, no canvas, no reads) while `html.bmn-glass-on` is present. With the engine off
  (`?glass=off`) the legacy path is exactly as before (test A9). `rf-on` is also removed in engine mode; in production it was never set.
- Verified that nothing else reads `.bmn-rf` or `rf-on` (grep of index.html, bmn-perf.js, all CSS and tests).

## 3. What WebGL needs from the video, and what R2 must send

For a cross-origin `<video>` to be readable by WebGL it must be loaded with `crossorigin="anonymous"` and every response in the chain
must carry `Access-Control-Allow-Origin`. While the switch is on, the module sets `crossorigin` on the feed videos before they get a src.

BMN's playback path is `GET /api/media/play?key=...` on Render, which answers `302` to a signed R2 URL. Tested with a local stand-in
(`tests/corsserver.js`, `tests/t8_dockrefract.js` section C, Chromium):

| Case | Result |
|---|---|
| bucket sends `Access-Control-Allow-Origin: *` | works |
| bucket sends no CORS headers | video would fail with `crossorigin`; the module detects the error, removes `crossorigin`, reloads that video, resumes playback, remembers the failure for the tab session, and the dock keeps the engine glass |
| **via the `/api/media/play` redirect**, bucket allows only the exact site origin | **does not work**: after a cross-origin redirect the browser sends `Origin: null` to the bucket (recorded in the test), so an exact-origin rule never matches |
| via the redirect, bucket sends `*` | works |

### What R2 would need (not changed; waiting for your approval)

Add one CORS rule to the media bucket **in addition to** the existing upload (PUT) rule; do not replace it:

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["range"],
    "ExposeHeaders": ["Content-Length", "Content-Range", "Accept-Ranges"],
    "MaxAgeSeconds": 86400
  }
]
```

Why `*`: because of the `Origin: null` after the redirect. It only permits browsers to *read* GET/HEAD responses of objects that are
already served by signed, expiring URLs; it does not make the bucket listable or writable. The Render API already answers CORS for the
site origin (`ALLOWED_ORIGINS`), so `/api/media/play` itself needs no change. Vercel preview URLs are not in that allow-list; there the
module's fallback applies (the 403 is treated like a missing CORS header and the video reloads without `crossorigin`).

Check from a terminal after the rule exists (replace the URL with a fresh signed link from `/api/media/play`):

```
curl -sI -H "Origin: null" -H "Range: bytes=0-1" "<signed R2 url>" | grep -i "access-control\|HTTP/"
```

Expect `access-control-allow-origin: *`. Rollback: remove the rule; the module falls back by itself.

Risk to weigh before enabling for everyone: with `crossorigin` set, any video whose server lacks the header fails once and is reloaded
(a short stall on that video). That is why the switch stays off by default.

## 4. Not verified

WebGL video textures on iOS Safari (including Low Power Mode), real frame cost on a phone, thermal behaviour over minutes, other iOS
browsers, Android (the module does not start there by design). Emulation cannot prove any of these.
