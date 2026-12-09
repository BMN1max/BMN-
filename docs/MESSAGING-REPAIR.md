# Messaging, Liquid Glass, navigation and profile repair

Everything here was checked in Playwright Chromium **emulation** only. Nothing was run on a real iPhone, Safari or Android phone.

## What changed (files)
| File | What |
|---|---|
| `bmn-messaging.js` | Floating glass controls restored (carry the glass engine's own selector classes so the existing engine mounts real refraction on them; the engine is untouched). AI shortcuts + AI in chats. Offline cache. Avatar hydration and fallback. Finger-linked dock pull. iOS edge-swipe guard. |
| `bmn-messaging.css` | Floating glass layout, full-screen layout (also on wide screens), AI/offline styles, elastic dock, reduced motion. |
| `index.html` | `bmnSignAvatars` (signs bare avatar paths), used by the legacy profile loaders; app avatar circle now renders the real picture (initials underneath as fallback); wide-screen stage no longer pins Messages to a phone column; profile cover image support (reads `cover_url` only if a row has it). |
| `bmn-front.css` | Profile gallery rebuilt as one even grid (3 / 4 / 5 columns, 3:4 tiles, equal gaps); cover image styles. |
| `tests/front/t_repair.js` (NEW), `t_messaging_v2.js`, `frontdb.js`, `README.md` | Tests and fixture (fixture profiles now carry bare-path avatars like production). |

## Root causes
* **Missing pictures** – production `profiles.avatar_url` holds a bare path in the *private* bucket `community-media`. Only the feed and own-profile code signed it; Messages, comments, people lists and the new profile avatar circle used the bare path (or only initials). Now signed centrally (`bmnSignAvatars`, 6 h cache) and every avatar has an initials fallback if the picture is missing or fails.
* **Swipe-back "refresh / goes dark"** – the in-app paths (arrow, swipe, browser back) are reload-free (tested). The remaining suspect is iOS Safari's own left-edge history swipe, which animates a stale page snapshot. Inside an open chat a touch that starts in the 20 px edge strip (not on a control or text field) is now claimed so the app's own swipe does the navigation. **This cannot be proven without a real iPhone.**
* **Slow swipe** – per-move style recalculation on the whole stage made the gesture lag; the dock is now moved directly (one element, rAF).

## Database findings (read-only inspection, nothing changed)
* `profiles` has **no cover column**. Covers currently use the generated, per-account gradient with the owner treatment for BMN. Profile code already shows `cover_url` if a row ever has one.
* Messaging runs on `public.messages`; `chat_*` tables are empty and unused. Realtime is not published for `messages` (the app polls every 5 s).

### Proposed, NOT run (needs your approval)
```sql
-- 1. optional cover pictures (additive, reversible: ALTER TABLE public.profiles DROP COLUMN cover_url;)
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text;
-- Files go to the existing private bucket under <user id>/covers/…, covered by the existing storage policies.
-- The profile editor still needs an upload control for covers; that is not built yet.

-- 2. instant messages instead of 5 s polling (separate approval)
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
```

## AI in Messages – privacy model
* The AI never reads a conversation on its own. Opening a chat sends nothing (tested).
* Shortcuts (summarise, reply ideas, rewrite, translate, ask) run only when a member taps one; only the visible thread text needed is sent, to the existing `/api/companion` (verified adults only).
* "AI in this chat" is a per-chat switch that starts **off**; with it on, `@ai` in a message asks the AI. Replies are private until the member taps **Share to chat**; shared AI messages are labelled AI.

## Offline
Per member, the conversation list and the last 150 messages of every opened conversation are kept in IndexedDB. Offline the cache is shown with a banner; messages that failed to send are retried and the list/thread refresh when the connection returns. The cache is cleared when a different member signs in. Production gets no new tables for this.

## Needs a real device
iOS Safari edge-swipe behaviour; real glass refraction/wobble feel and frame rate; keyboard + composer + safe areas on a physical iPhone; Android system back; images/video from the real private bucket.
