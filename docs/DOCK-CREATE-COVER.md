# Dock surface, Create hub and profile cover photos

Branch: `design/studio-dock-ai`. Nothing was committed, pushed, merged, deployed or migrated.
AI Companion, AI provider settings and AI features were not touched in this task.
`bmn-glass` was not touched. No realtime-publication change, no new dependency, no new backend.

**Test status in one line:** everything below was tested in Chromium (Playwright) emulation, a few Node unit tests, and a
disposable local PostgreSQL for the migration. **Nothing was run on a physical iPhone or Android phone.**

---

## 1. Floating dock: what was wrong

The glass engine (`bmn-glass`, iOS tier) paints exactly one glass pill itself (`#lgttDock .lg-track__glass`, about 56 px inside the
64 px dock element) and switches the dock element's own surface off (`background:none; border:0; box-shadow:none; backdrop-filter:none`).
An earlier "dock surface restore" block in `bmn-front.css` (dark tint, 22 px blur, heavy shadow) re-painted a **second** surface on the dock
element, behind the engine's pill. That is the extra dark plate, double outline and "thick glass rectangle" in the report.

**Fix (`bmn-front.css`, tail of the file):** the restore block was removed. Under `html.bmn-glass-on` the dock element now
carries no background, border, shadow, blur or `::before`/`::after` plate (specificity raised so nothing stacked earlier can win).
The engine's own pill, its refraction rim, its blur (5 px) and tint are unchanged, so it is one lightweight glass layer.

**Create "+" fix (`bmn-refine.css`):** a generic rule forcing every dock icon to 23x23 squeezed the 40x26 Create tile so the plus collapsed
to a dot. The Create icon now keeps `40px x 26px`.

**Android / old devices:** the lite tier is untouched: the dock element is the single light surface (alpha <= .4). No blur was added anywhere.

Checked in `t_dock_create_hub.js` (iphone, android, desktop; dark and light): dock element has no own background / blur / shadow, no pseudo plate,
no extra painted layer behind the controls, exactly one dock-wide glass pill (plus at most the small active-tab indicator),
the Create plus keeps its size, five destinations present, active state moves on navigation, no page errors.
Visual screenshots (iPhone dark and light, desktop) were reviewed by eye.

Not verifiable here: real refraction against live video/backdrop, touch response feel, and Android frame rate. Those need a phone.

## 2. Create hub (`bmn-studio.js`, `bmn-studio.css`)

The Create page is the Studio's first step. It now offers, with large touch targets:

- **Video** and **Photo** tiles (library pickers: video-only / image-only, multiple).
- **Photos & videos together** (up to the Studio's clip limit).
- **Use your camera**: Record / Take photo (only on touch devices; hidden for mouse+hover desktops).
- **Text story**: closes the Studio (asks first if you have a selection) and opens the existing story composer. It is saved on this device, as stories already were.
- Once media is picked, the hub collapses to the selection with Add and Edit.

All existing behaviour is preserved: trim/split/speed/crop/rotate/filters/text/audio/export, the R2 presign upload path, drafts, publish.
Things deliberately **not** offered because they are not connected: "Go live", and text-only feed posts (the posts schema requires media).

Also fixed while here: progress label stuck on "Cover", Escape now steps back/closes, and the edit step no longer overflows the viewport.

## 3. Profile cover photos (`bmn-cover.js` NEW, `index.html`, `bmn-front.css`)

- A cover/banner separate from the avatar. Own profile: camera button on the cover and a Cover section at the top of **Edit profile**.
- Pick -> crop preview (drag to reposition, zoom 1x-3x) -> "Use this cover". The preview and the saved image are drawn by the same function, so what you see is what is saved.
- Saved as a 1280x560 JPEG (16:7) in the existing private bucket `community-media` at `<user id>/covers/<time>-<random>.jpg`, signed on read exactly like avatars.
  The database stores only the path (`profiles.cover_url`), never image data. Max source size 15 MB (bucket limit 50 MB; allowed types jpeg/png/webp/gif).
- Change replaces and deletes the old file; Remove needs a second tap and deletes the file. A failed database update removes the just-uploaded file.
  If the app's offline write queue accepts the update, files are kept and the user is told the cover will finish saving when online.
- Other people see your cover on your profile. Only the owner sees the edit controls. Security is enforced by existing RLS (`profiles` UPDATE only on your own row;
  storage writes only in your own folder), plus a CHECK in the migration that a cover path must live in your own `covers/` folder.
- Responsive: 16:7 with a 150-260 px height range, so it crops sensibly on iPhone, Android and desktop. Avatars, edit profile and account data are unchanged.

### Migration P1 (required, NOT applied)

`supabase/migrations/proposed/P1_profile_cover.sql` (+ `.down.sql`):

```sql
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text;
-- guarded CHECK: cover_url IS NULL OR (char_length(cover_url) <= 300 AND cover_url LIKE (id::text || '/covers/%'))
```

Additive, idempotent, nullable, no backfill, no policy change (existing profile RLS already covers the new column). The live schema had no cover column when inspected (read-only).
**You must apply it in Supabase with your approval** (SQL editor or `supabase db push`). It was tested on a disposable local PostgreSQL 16 (re-apply is a no-op; owner update works;
another user's row updates 0 rows; a foreign path violates the CHECK; NULL clears; down migration removes it).

**Until it is applied:** the app still works. The cover section shows a note ("needs a one-time database update") and no upload button, and the profile shows the generated cover.
If someone does hit the save path without the column, the uploaded file is removed and a clear message is shown.

## 4. Glass system

Only the dock surface was changed (section 1). The engine's refraction, tint, blur, iOS tier and the Android lite fallback were left as they are:
no blur was increased, no background was added behind floating controls, no new effects were added.

## 5. Tests run (all emulation, none on a real device)

| Suite | Result |
|---|---|
| `tests/front/t_dock_create_hub.js` (new) | iphone 46/46, android 44/44, desktop 46/46 |
| `tests/front/t_cover.js` (new) | 87/87 (iphone dark+light, android dark, desktop dark, pre-migration case) |
| `tests/front/t_studio.js` | iphone 53/53, android 53/53, desktop 53/53 |
| `t_repair` | 67/67 on iphone, android, desktop |
| `t_messaging_v2` (iphone), `t_design` (iphone), `t_bottom` (iphone) | 108/108, 76/76, 89/89 |
| `t_front` (iphone, android, desktop), `t_spotlight` | t_front 17/17 (iphone re-run); t_spotlight iphone 42/42, android 36/36, desktop 36/36 |
| `tests/t11_nav_back.js`, `t6_surfaces`, `t9_notifications`, `t10_companion` | 11/11, 48/48, 65/65, 61/61 |
| `t8_dockrefract` | skipped automatically: its video clips are not in this environment |
| AI server unit tests (not modified), per file | 71, 3, 3, 9 passing |

`tests/front/frontdb.js` (fixture only) gained `cover_url` seed data, an own-row RLS stand-in, the own-folder CHECK, and failure flags (`noCoverCol`, `failCoverUpdate`, `netCoverUpdate`).

## 6. Limitations

- Covers (like avatars) are readable only by signed-in users: the bucket's SELECT policy is `authenticated` only. Signed-out visitors see no avatars or covers. Existing behaviour; not changed.
- Covers use the Supabase bucket, as avatars do; R2 is used only for video in the current code.
- Text stories remain device-local (existing behaviour).
- Dock look, refraction quality, touch feel and Android smoothness are emulator-only.

## 7. Needs a real device

1. iPhone Safari and installed home-screen app: dock over a bright feed and a dark feed (light + dark theme): one glass pill, no dark strip, readable labels, plus visible.
2. Android Chrome (mid/low-end): dock is one light surface, animations smooth, no jank when scrolling the feed.
3. Create: pick a video, a photo, a mix; Record and Take photo open the real camera; Text story opens the composer.
4. Cover: after applying P1, upload from the camera roll (a large HEIC/portrait photo), reposition, save, change, remove; confirm EXIF rotation looks right; view the profile from a second account.
5. Confirm after P1 that `profiles.cover_url` appears and another user cannot update your row.
