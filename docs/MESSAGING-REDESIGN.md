# BMN Messages redesign (Inbox + chat + swipe-back)

Status: implemented on branch `design/messaging`, **not committed, not pushed, not deployed**. No database migration was run.
Files: `bmn-messaging.js`, `bmn-messaging.css` (both MODIFIED), tests under `tests/front/`.

## 1. What I inspected first (latest main)
- Messaging is one self-contained module (`bmn-messaging.js` / `.css`), opened from the dock Inbox tab. Nothing else renders a chat.
- It reads and writes the **legacy `public.messages` table** (plus the RPCs `bmn_mark_messages_read` and `bmn_clear_conversation`; photos are
  messages whose content starts with `bmn-img:` and live in storage). The `chat_conversations` / `chat_messages` tables exist in production but are
  **empty and used by no code**. I did not create any table and did not touch that infrastructure.
- Navigation: one sentinel history entry, popstate -> `window.__bmnMsgStepBack()` (index.html). Chat -> Inbox is `backToList()`; the next back closes the Inbox.

## 2. Root causes of the existing problems
| Problem | Root cause |
|---|---|
| Chat header looked transparent / messages showed behind it | The chat header was an absolutely positioned overlay over the scroller. It is now a normal solid flex row above the messages. |
| Swipe back only worked from a 24 px left edge | The old gesture was edge-only and had no interactive transition. |
| Opening a conversation always jumped to the bottom, list scroll lost | No scroll memory. Added per-conversation memory (kept only while no new message has arrived) and list scroll preservation. |
| Dock labels white on white with a light Messages screen | The stage keeps `data-view="feed"` while Messages is open, so the dock (and the glass copy of its labels, bmn-liquid-surfaces.css 3a) kept video-style white ink. Fixed with a `bm-msg-light` body class and two scoped rules in `bmn-messaging.css`. `bmn-glass` itself is untouched. |
| Desktop: restored reading position was yanked to the bottom | The composer auto-focus (pointer:fine) triggered the "scroll to bottom on focus" handler. Auto-focus no longer scrolls. |
| Swipe-back cancelled itself on a touch that began on a bubble | `lostpointercapture` from the touched bubble bubbles to the chat and ended the gesture. Now only the chat's own capture release counts. (Found by the new tests.) |

## 3. Production findings (read-only queries; nothing changed)
- Replies, reactions, forward / edit / unsend and groups are **disabled in production** by the module's own capability probe, because production uses
  different column names (`reply_to_message_id`, `reaction`) than the frontend probes. Aligning the frontend needs no migration but I cannot verify it against real data from here.
- **Realtime is not enabled for `messages`** (only `notifications` is published). The chat polls every 5 s. Enabling it is a database change
  (`ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;`). **Not run; needs your explicit approval.**
- **There is no genuine presence data** (`profiles.last_seen_at` exists but nothing writes it). So no online dots or "active now" are shown anywhere. Read
  receipts are shown only where `read_at` exists.

## 4. What was built
- Inbox: bold "Messages" heading with "N unread" subtitle, back arrow, saved-messages / settings / compose buttons (44 px targets), Notifications and AI Companion shortcuts kept,
  search, All / Unread filters, avatar, name, preview ("You:" prefix, Photo), real timestamps, unread badge, skeleton loading rows, proper empty states, swipe actions kept.
- Chat: solid header (back arrow with unread count, avatar, name pill with handle), clear sent/received bubbles, grouped messages, day dividers, per-message time,
  sending / sent / failed (tap to retry) / read ticks where supported, skeleton while loading, compact composer with attach, quick emoji, send.
- Swipe back: drag right anywhere in the chat; the chat follows the finger and the Inbox slides in underneath. Direction lock after 10 px (must be clearly horizontal),
  commit past 35 % of the width or on a quick flick, springs back otherwise, cancels cleanly if the finger turns back. Not started from the text box, photo strips, open sheets/menus
  or selection mode. Where reply-by-swipe is available, a drag that starts on a bubble is reserved for reply, so there the back swipe starts from the left 28 px edge.
  Reduced motion: same gesture, no animation. Back arrow, header and browser/system back all go chat -> Inbox -> close Inbox -> still inside BMN.
- No page reload anywhere (a window marker survives every test). History/popstate logic is the existing one; no second navigation system.

## 5. Tests actually run (Playwright Chromium EMULATION, not real devices)
`tests/front/t_messaging_v2.js`: **108 / 108** across iPhone dark, iPhone light, Android dark, desktop light, iPhone dark + reduced motion.
Covers: Inbox contents/timestamps/unread, no invented presence, search, open, header solid, bubbles, composer on screen, arrow back, scroll restore, history back x3,
swipe follows finger, threshold, flick, short drag springs back, direction change cancels, vertical scroll not hijacked, leftward ignored, text-box start ignored, header swipe,
reduced motion, dock ink in light, no page errors.
Regressions (all passing, same run): t_design 76, t_bottom 89, t_front 17, t_spotlight 42 (iPhone) / 36 (Android) / 36 (desktop), t1 27, t2 20, t3 23, t4 17, t5 15, t9 65, t11 11.
Touch was synthesised via CDP `Input.dispatchTouchEvent` (genuine touch pointer events in Chromium).

## 6. NOT verified - needs a real device
- iOS Safari / installed home-screen app: swipe feel and the interaction with Safari's own edge-swipe-back (the left-edge strip may be claimed by the OS; the rest of the screen is ours),
  keyboard open/close behaviour, safe-area at the composer, haptics.
- Android Chrome: the system back gesture vs ours, keyboard resize.
- Real send/receive against production (tests use a stand-in backend), photo upload and signed-URL previews.

## 7. Remaining limitations / proposals (all need your decision)
1. Align reply / reactions with production column names (frontend only, no migration).
2. Enable realtime on `messages` (database change, needs approval; proposed SQL above, not run).
3. Real presence: someone must call `bmn_touch_presence()`; then online dots become honest.
4. Group chats remain disabled in production for the same schema reason.
5. Private messages are never scanned by AI; nothing here sends message content anywhere new.

## Upload (repo paths)
MODIFIED `bmn-messaging.js`, MODIFIED `bmn-messaging.css`, NEW `tests/front/msg_seed.js`, NEW `tests/front/t_messaging_v2.js`,
MODIFIED `tests/front/README.md`, NEW `docs/MESSAGING-REDESIGN.md`.
