# Camera-first Create, cloud drafts, and the message-menu / New group restore

Applies on top of `docs/DOCK-CREATE-COVER.md`. Nothing here was committed, pushed, deployed or migrated.

## 1. Create now opens the camera

Tapping **Create** in the dock opens the in-app camera at once (no upload page in between). The existing live camera (`openCamera` in `index.html`) is reused and extended; the Studio no longer bypasses it.

- Camera: front/rear switch, 15 s / 60 s / photo modes, record timer + indicator, flash and zoom where the device supports them, gallery button, close, safe-area aware, dark minimal UI.
- Permission denied / no camera / recording unsupported: the camera shows a clear message ("Camera access is off", "No camera was found on this device", "The camera could not start") with **Choose from library**, **Try again** and **Use the phone camera**. Desktop and unsupported browsers fall straight to the library picker.
- A **Drafts** pill in the camera's top bar opens the Drafts list.
- A recording or photo goes to the Studio editor; "Choose from library" opens the existing picker (multi-select, validation, preview). Nothing is uploaded until you confirm in the publish step.
- Editing, publish screen, categories and Publish use the existing Studio and the existing publish path (`bmnInsertPost`, R2 presign for video, `community-media` for photos). No second publishing system.
- Back / Escape / the X close only the camera and keep you in Community (fixed a bug where the X closed the whole Community overlay: `bmnBackStep` now owns the camera's history entry).

## 2. Drafts (no migration needed)

Uses the existing, empty `bmn_drafts` table (owner-only RLS `user_id = auth.uid()`, status `draft|published`).

- **Save draft** on the publish screen, and a three-way close dialog (Save draft / Discard / Keep editing) when you leave with work in progress.
- Saves caption, hashtags, cover choice, and the edit decisions (`options` JSON: clip order, trims, crop, text, filters, volume). Original media is uploaded once (video to R2, photos to `community-media/<uid>/drafts/`) and reused on later saves, so saving again updates the same row and does not re-upload.
- Drafts list: reopen (always into the editor), delete with confirmation. Another user's drafts are never listed or deletable.
- Publishing a draft removes the draft row only after the post exists. A failed publish keeps the draft and the Studio open; Retry reuses the uploaded media and publishes exactly once.

## 3. Messages: long-press menu, swipe-to-reply and New group are back

**Why they had disappeared.** The messaging module turns each feature on only when its database object answers. Your live database does not have the proposed messaging updates (M2 groups, M3 message actions) applied, so those checks failed and hid Reply, Forward, Save, Delete, Report, reactions, swipe-to-reply and New group. The redesign did not remove them.

**What changed (no database change).** The module now also works on the tables you have today:

| Action | On your current database |
|---|---|
| Reply, swipe-to-reply | Stored in the existing `messages.reply_to_message_id` column; quotes render in the bubble |
| Copy, Select | Always available |
| Forward, Save | A copy is sent as you to the chosen chat (Save sends it to yourself) |
| Edit (your messages) | Updates `content` and `edited_at` (existing policy lets the sender update) |
| Unsend for everyone (your messages) | Replaces the content with the existing unsent marker |
| Delete for me | Your own messages: sets `deleted_by_sender`. Received messages: the current policy only lets the sender change a row, so the menu says **Hide for me** and hides it on this device only |
| Report | Inserts into `content_reports` (reporter, reported user, reason, details) |
| Reactions | Existing `message_reactions(message_id, user_id, reaction)` |
| Pin | Still hidden: needs M3 |
| New group | Button is back. Until M2 is applied, tapping it opens a clear explanation instead of failing |

When M2/M3 are applied the module detects them and uses the full versions (RPCs, pins, forwarded labels, groups) automatically.

Also fixed: lifting the finger after a long press could close the menu it had just opened; the menu now ignores that release.

## 4. Database changes (all prepared, none applied)

- `supabase/migrations/proposed/P1_profile_cover.sql`: nullable `profiles.cover_url` (profile covers).
- `supabase/migrations/proposed/M2_groups.sql`: group chats.
- `supabase/migrations/proposed/M3_message_core.sql`: Pin, true server-side delete-for-me on received messages, forwarded labels, unsend flag, reactions with groups.
- `bmn_drafts`: none needed.

## 5. Limitations

- Everything was tested in an emulated browser with a synthetic camera stream. Nothing was tested on a real phone.
- Deleting a draft removes its photos but not draft videos on R2 (there is no R2 delete route), so those stay as orphans.
- Music files cannot be kept in a draft (the storage bucket does not allow audio); the editor tells you.
- Reopening a draft re-downloads its media, which needs the storage/R2 CORS setup that already serves the feed.
- A network drop exactly while a post is inserting could, rarely, publish twice (no idempotency key in the existing post insert).
- Flash and zoom depend on the phone and browser.
- Hide for me on a received message is per device until M3 is applied.

## 6. Needs a real device

1. iPhone Safari and the installed app: Create opens the camera, permission prompt, front/rear flip, record with sound, photo, torch (not offered on iPhone Safari), gallery import, X/Back.
2. Android Chrome: the same, plus flash/zoom, and a low-end phone's recording smoothness.
3. Deny camera and microphone: the fallback screen and library path.
4. Save a draft, kill the app, reopen it, continue, publish; delete a draft.
5. Messages: hold a message (menu appears and stays), swipe right on a message, forward to another chat, save, delete your own, hide a received one, report, react; tap New group.
