# Create Studio, dock restoration and messaging/AI repair

Branch: `design/studio-dock-ai` (from `origin/main`). Nothing was committed, pushed, deployed or migrated.
No database change, no realtime-publication change, no new dependency, no new backend.

**Test status in one line:** every test listed here ran in Chromium (Playwright) emulation or as Node unit tests against stubs.
**Nothing was run on a physical iPhone, iPad or Android phone.** See "Needs a real device" below.

---

## 1. AI Companion: the actual failure

**Symptom:** the AI read as "not configured" and never opened or answered.

**Cause (a regression chain, found in Git history):**

| Commit / upload | What happened |
|---|---|
| Dec 3 | Multi-provider support added: gemini, groq, cloudflare, openrouter, ollama, fallback pool, cooldowns. |
| Dec 4 `c91a8cf` | `providers/registry.js` cut down to three providers (openai, openai-compatible, anthropic). |
| Dec 5 upload `358e89c` | `config.js` cut from 102 to 52 lines; `index.js` and `prompt.js` replaced by the 18+ eligibility rewrite. |

Result: with `AI_PROVIDER=gemini` or `groq` the server answered "not a supported provider", and the app showed the
Companion as unavailable. The eligibility, auth and history code was not at fault.

**Fix (server only, in `ai-companion/server/`):**
- `config.js`: provider table restored (openai, openai-compatible, anthropic, gemini, groq, cloudflare, openrouter, ollama),
  `AI_FALLBACK_ORDER`, per-provider settings, plus `AI_MAX_TOKENS_PARAM`.
- `providers/registry.js`: provider pool with fallback and cooldown restored. A lone provider is always retried (cooldown only applies when there is a pool).
- `index.js`, `conversation.js`: use the pool; the reply reports the provider and model that actually answered. The owner provider-test checks the primary provider.
- The eligibility checks, Supabase Bearer auth, history and conversation routes are unchanged. Keys stay on the server and never reach the browser.
- No canned replies were added.

**Front end:** the AI entry is one sparkle button next to search that opens an "AI shortcuts" sheet
(Ask AI, Summarise unread, Draft a message, AI settings). When AI is on but the server has no usable provider,
the owner sees exactly what is missing; everyone else sees "AI is being set up".

**What you must set in Render** (names only; values are yours):
`COMPANION_ENABLED=true`, `AI_PROVIDER` (e.g. `gemini`), `AI_MODEL`, and that provider's key: `AI_API_KEY`, or
`AI_GEMINI_API_KEY` / `AI_GROQ_API_KEY` (`GROQ_API_KEY` is also read). Optional: `AI_FALLBACK_ORDER`
(e.g. `gemini,groq`), `AI_BASE_URL`, `AI_MAX_TOKENS_PARAM`, `AI_CLOUDFLARE_ACCOUNT_ID`. Then redeploy. The full list is in
`ai-companion/README_COMPANION.md`.

**Tested:** `node --test` on the four files in `ai-companion/server/test/`: 71 + 3 + 3 + 9, all passing, using stubbed providers.
**Not tested:** a real call to Gemini, Groq or any other provider (no credentials here). I cannot confirm quota or key validity.
`providers.multi.test.js` test 1 was stale (it contradicted the later same-upstream dedupe test) and was corrected.

---

## 2. Dock

**What was wrong:** the unified glass engine (`bmn-glass/bmn-glass.css`) sets `background:none; border:0; box-shadow:none; backdrop-filter:none`
(all `!important`) on `#lgttDock` when `html.bmn-glass-on`. Only a thin overlay and rim were left, so the dock looked transparent.

**How the previous design was identified:** no Git commit ever changed the dock surface, so there was no earlier commit to revert to.
The previous look is the legacy iOS dock surface that still lives in `index.html`. I measured its computed styles with `?glass=off`
and rebuilt exactly those values on top of the engine.

**Restored (CSS only, appended to `bmn-front.css`, scoped to `#lgttDock.lgtt-dock`):** tinted dark surface `rgba(12,14,24,.30)` with a soft white gradient,
`backdrop-filter: blur(22px) saturate(1.9) brightness(1.06)`, `1px` rgba white border, inset highlight and drop shadow, a sheen layer, a light-theme variant,
and a `prefers-reduced-transparency` fallback.
`bmn-glass` was not touched. Dock position, items and navigation are unchanged.

**Not restored:** the legacy dock's white "+" tile and solid purple active pill. I did not bring them back because the brief limited this to surface, opacity, borders, shadows and depth. Say so if you want them.

---

## 3. Messaging

- **Inbox:** one compact search row with the AI button beside it; Notifications and AI Companion became two small pills in one row; tighter row padding; smaller unread badge; founder ring sits inside the avatar; compact filter chips. On desktop the inbox is a centred column.
- **Chat:** a soft top fade under the header; quick-reaction emojis are a slim line that hides while typing. No sending, attachment, reaction, reply, history, realtime or permission code was changed.
- **Navigation:** previous history fixes (no page reload, scroll position kept, iPhone edge-swipe, Android back) were re-run and still pass.

---

## 4. Create Studio

Files: `bmn-studio.js`, `bmn-studio.css` (new); `index.html` loads them and passes `upload`/`abort` through `window.bmnCV20`.

**Flow:** 1 Select media → 2 Edit → 3 Publish.

**Select:** the browser's own media picker (iPhone Photos library, multi-select where the browser allows it), plus camera capture buttons for video and photo.
Selection is shown as tiles before editing, with remove, replace, move earlier/later. Non-media files are refused with a message.
The site cannot read the library silently; if the picker is cancelled or blocked nothing happens and the screen stays as it is.

**Edit tools** (all working; none are placeholders): trim start/end, speed (0.5x, 1x, 1.5x, 2x), split, duplicate, rotate,
crop/aspect (original, 9:16, 4:5, 1:1, 16:9), zoom, drag to reposition, scrub and play preview, filters (10, with intensity),
brightness, contrast, saturation, warmth, text overlays (drag to place), mute, undo/redo.
Rendering is one WebGL shader used for the preview, cover frames, photo export and video export, so the preview matches the result.

**Publish:** caption, optional description, hashtags (appended to the caption text, which is how BMN already finds hashtags), cover frame choice,
progress with Cancel, error with Retry (a finished upload is reused on retry).
It uses the existing pipeline unchanged: `POST /api/media/presign-video` on the Render API, then a PUT to Cloudflare R2 for video;
`uploadCommunityFile` for photos and the thumbnail; `bmnInsertPost` for the post. An untouched single video or photo is uploaded as the original file.

**Drafts:** the Studio keeps its own draft in the browser's IndexedDB (`bmn-studio`) so an iOS page reload while the picker or camera is open returns you to your post.
It is on this device only.

**Fallback:** if WebGL is unavailable the Studio does not install and the previous Create editor stays in use.

**Changes outside the Studio files:** the app's audio guard (`bmn-audio-guard-js` in `index.html`) pauses other media whenever one plays; Studio media inside `#bmnStudio` is now exempt, otherwise preview and export stalled. The old one-file draft restore is skipped when the Studio is active. Escape and browser Back step back through the Studio.

**Tested (Chromium emulation, `tests/front/t_studio.js`, 53 checks on each of the iPhone, Android and desktop profiles):**
picker inputs, select/rearrange/remove/replace, trim, split, speed, undo/redo, crop/rotate/zoom/pan, filter output pixels, adjustments, text, mute,
playback, cover frames, real in-browser MediaRecorder export, presign + R2 PUT + thumbnail + post insert (all stubbed at the network edge), photo path,
untouched-original path, upload failure and retry, progress phases, Back and Escape, no page errors.
Layout bugs found from screenshots (edit screen wider than the phone, missing play icon, tab bar cut off) were fixed.

---

## Limitations and things that need a later phase (not faked)

- **Export is real time.** Edited video is rendered on the phone as it plays (up to 180 s total). It needs the app open and the screen on. Server-side rendering would need new backend work and approval.
- **Output format** follows `MediaRecorder`: MP4 on Safari and recent Chrome, otherwise WebM, which older iOS cannot play. Check on a real iPhone.
- **One media file per post.** The `posts` table has one media URL. Selecting several photos or clips produces one rendered video. A true multi-photo carousel needs a schema change.
- **No music library.** The Audio tab offers original sound on/off with volume, and one audio file you pick from your own device (mp3, m4a, wav, up to 40 MB). Licensed music needs a catalogue and rights. The own-audio path is covered only lightly by the emulator tests; check it on a device.
- **No audience/privacy setting** and **no hashtag column**: the database has neither, so neither is shown.
- **Drafts are local to the device;** cloud drafts would need a table.
- **A very large photo is capped at 4096 px;** clips are capped at 12 per post.
- A provider-test screen for the owner exists on the server (`/api/companion/owner/provider-test`) but has no UI in the app.

## Needs a real device (none of this was done)

iPhone Safari and the installed PWA: Photos picker multi-select and Live Photos / HEIC / HEVC files, camera capture, keyboard and safe-area behaviour in the Studio,
real MediaRecorder output and playback of the exported file, memory use on a long edit, audio capture, the edge-swipe back gesture, dock glass appearance.
Android Chrome and PWA: picker, capture, back button, export. Also a real AI provider call after you set the Render variables.
