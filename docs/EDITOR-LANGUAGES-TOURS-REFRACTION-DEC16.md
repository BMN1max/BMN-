# Editor redesign, languages, guided tours, reels repost/download, glass refraction, camera zoom (Dec 15-17)

Nothing in this change touches the database, the AI Companion, or the glass engine bundle (`bmn-glass`). No migration is needed for anything below.

## What changed, by request

| # | Request | What was done | Where |
|---|---------|---------------|-------|
| 1 | Editing page was rough; picking a video opened a text step first | Picking from the album/camera/files now goes straight to the editor. New layout: preview on top, play bar (time, big play button, undo/redo), a CapCut-style timeline (ruler, clip strip with thumbnails, text and audio lanes, fixed centre playhead you scroll under), a bottom toolbar (Edit, Filters, Text, Audio, Tools...) and a tool sheet that slides up over the timeline with a tick to close. Black in dark mode, white in light mode. Desktop gets a side column when the studio is 900px or wider (container query, so it follows the studio's own width). | `bmn-studio.js`, `bmn-studio.css` |
| 2, 3 | One video at a time; no lock-screen / Control Center / Dynamic Island player | New guard: pauses every other video when one plays, pauses off-screen and hidden-tab videos, clears the Media Session (no title, no buttons, state "none"), and marks videos as not AirPlay / Remote-Playback / PiP capable. | `bmn-media-guard.js` (new), `index.html` |
| 4 | Tap animation poor; messages shrank under the finger while scrolling; wobble | Press feedback only after 70 ms and only while the finger stays within 8 px, one smooth settle (no wobble), released if the finger drifts more than 10 px. Messages and chat rows never scale (also no hold-sink); the long-press menu timer is untouched. | `bmn-motion.js`, `bmn-messaging.js`, `index.html` |
| 5 | Settings language: remove English/Yoruba/Igbo, add world languages that really change the app | 17 languages (English, Spanish, French, Portuguese, German, Italian, Dutch, Polish, Turkish, Russian, Arabic, Hindi, Chinese, Japanese, Korean, Indonesian, Swahili). Picker sheet in Settings > Appearance > Language. All menus, buttons, settings, editor, camera and guide texts that have a dictionary entry change; English restores the exact original text. Arabic switches the page to right-to-left text direction. Remembered per device; first run follows the browser language. | `bmn-i18n.js` (new), `index.html` |
| 6 | Guides / pop-ups for new users | First-run tour (spotlight + arrow card, Back / Skip / Done) over the feed buttons (like, comment, save, repost, share/download) and the dock; one-time tips the first time someone reaches the Board, Settings, the editor, the camera, a chat, the share sheet or their own profile. "Show the app guide again" row in Settings > Help replays everything. | `bmn-tour.js` (new), `index.html` |
| 7 | Reels: repost and download missing | The old code wrote to a table named `reposts` that does not exist; the real table is `public.post_reposts` (already live, with correct RLS). Repost now works from the right rail, the share sheet and the 3-dot menu (toggle, count, persists, offline queue). "Download video" added to the share sheet and 3-dot menu. | `index.html` |
| 8 | Others must see accurate counts; owner page differed | The owner's own page hid the Following / Followers / Likes row; it is now shown to everyone the same way, from the same data. | `index.html` |
| 9 | Liquid glass should refract what is under it | Real displacement refraction at the rim of the dock, top tabs and message bar, with a faint colour split, on Chromium engines. See honest limits. | `bmn-refract.js`, `bmn-refract.css` (new), `index.html` |
| 10 | Camera: photo zoomed out and blurred after the shot; remove time-lapse; Apple-style zoom | Photo capture is now WYSIWYG (the saved picture is the live view, full sensor resolution up to ~8 MP, JPEG 0.95, review uses the same fit). Time-lapse removed (slo-mo kept). Tap the 1x chip (or long-press it) to open a circular dial; chips glide; pinch uses the same zoom. Limits are per device: video zoom only to the real lens zoom; stills can go beyond with digital zoom (at least 10x, up to 100x when the lens reports more). | `index.html` (camera), `bmn-studio.js` comment |

## Honest limits (please read)

- **iPhone Safari cannot do CSS refraction.** WebKit does not accept an SVG filter inside `backdrop-filter`. On every iOS browser `bmn-refract.js` switches itself off (`data-bmn-refract="unsupported"`) and the existing glass is unchanged. The only real-refraction path that can run on iOS is the older opt-in WebGL dock lens (`bmn-dock-refract.js`, `?dockrefract=on`), which needs CORS headers on the video host (see `glass/DOCK_REFRACTION_AND_R2_CORS.md`).
- On Chromium, refraction is on only for capable devices (desktop, or phones with >= 4 GB memory and >= 6 cores) and only while the performance governor is at level 0; it releases on reduced transparency, hidden tab or governor level 1/2. `?refract=on` forces it, `?refract=off` disables it. Android phones that sit in the light tier will normally not refract, by design (heat).
- On desktop the glass engine draws the dock itself; the refraction filter is applied under it and the rim difference is smaller than on the flat Android tier.
- Lock-screen / Dynamic Island: a web page cannot fully hide the system "Now Playing" entry. The guard removes everything the page controls (metadata, handlers, state, AirPlay/PiP marks, pausing off-screen). Whether iOS still shows a bare entry must be checked on a real iPhone.
- Video zoom: iOS Safari exposes no zoom capability, so on an iPhone the zoom control is shown for photos only (digital) and hidden in video modes. Android Chrome exposes the lens zoom where the phone allows it.
- Remove-background is a colour key, not AI. Portrait is soft focus, not depth.
- Translations: only strings that have a dictionary entry change; user content (captions, messages, names) and long legal texts stay as written. Arabic is right-to-left text, but the layout is not mirrored.
- Editor: no drag handles to trim clips on the timeline yet (trim stays in the Edit sheet).
- Settings rows marked "This device only" (private account, who can comment, who can message, downloads...) are not enforced against other people (that needs database policies and needs approval first). Rows marked "Not available yet" (two-step verification, login alerts, captions...) say so and do nothing.

## Tests (Chromium emulation; none of this was run on a real phone)

New: `t_i18n.js`, `t_tour.js`, `t_media_guard.js`, `t_camera_zoom.js`, `t_refract.js`. Updated: `t_press_hold.js`, `t_camera_modes.js`, `t_camera_drafts.js`, `t_studio.js`, `t_studio_tools.js`. See `tests/front/README.md` for commands.

Bugs the tests caught while building this: a repost helper placed in the wrong script scope (page error), the editor's "sheet" class colliding with a site-wide `.sheet` style (squeezed the editor to 560 px and added padding), zoom ramp stopping 0.2% short of its target, dock backdrop filter forced to `none` by the glass engine's id-level rules.

## Needs a real device

1. iPhone: lock screen / Control Center / Dynamic Island while a reel plays and after leaving the feed; zoom dial feel; photo sharpness after a shot; editor scrolling and play; tour card placement under the notch and home bar; language switch.
2. Android Chrome: refraction on the dock/tabs/message bar (try `?refract=on`), lens zoom range, heat after five minutes of scrolling.
3. Repost / download: repost a video from a second account and check the profile; download on Safari saves through the share sheet.
