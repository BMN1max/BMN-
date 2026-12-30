# BMN database migration plan (29 Dec 2026)

Status: **PROPOSAL ONLY. Nothing in this file has been applied to production.** Every fact in the "Already applied" column was read from your Supabase project with read-only queries on 29 Dec 2026.

## 1. What is already in production (no action)

| Area | Proposed file in the repo | Production state |
|---|---|---|
| Profile links, Shop switch, privacy choices | `20261222_profile_shop_links_and_privacy.sql` | Applied 24 Dec (`delivery6_profile_shop_links_privacy`) |
| Story likes | `20261223_story_likes.sql` | Applied 24 Dec (`delivery6_story_likes`) |
| Pop Ups | `spotlight/db/007_bmn_spotlight_popups.up.sql` | Applied 24 Dec (`delivery6_bmn_spotlight_popups_007`) |
| Profile cover | `P1_profile_cover.sql` | Applied (`p1_profile_cover`, column `profiles.cover_url` exists) |
| Privacy, blocks, requests | `M1_privacy_blocks_requests.sql` | Applied (`m1_privacy_blocks_requests`) |
| Groups | `M2_groups.sql` | Applied (`m2_groups`) |
| Notification message column | `M0_notifications_message_column.sql` | Applied (`notifications.message` exists) |
| Notifications v2 | `N1_notifications_v2.sql` | Applied (`notifications.data`, `dedupe_key`, `push_status`, `bmn_emit_notification` exist) |
| Board core | `B1_board_core.sql` | Applied under another migration name (all `board_*` tables and `board_assert_active`, `board_ancestors` exist) |
| Stories | table `bmn_stories` | Applied. `expires_at` defaults to now() + 24 hours in the database itself |

## 2. NOT applied yet: the complete set for your approval

Apply in this order, each one on its own, checking the app after each.

| Order | File | What it adds | Depends on | Tested on scratch Postgres 16 |
|---|---|---|---|---|
| 1 | `V1_video_features.sql` (down: `V1_video_features.down.sql`) | playlists + items, series/chapters, scheduled publish, sounds, favourite sounds, `profiles.region`, `bmn_publish_due_posts()` | existing `posts`, `profiles`, `auth.users` | Applied twice on 29 Dec, then V3, V2 and V1 rolled back in reverse order (each twice): all clean, no leftover tables |
| 2 | `V2_social_features.sql` (down + `V2_social_features_test.sql`) | communities, channels, server collections, notes, polls, events, feed preferences, search history, hidden words | existing `posts`, `auth.users` (needs nothing from V1) | Applied twice, 27 RLS checks match expectations, rolled back clean. Re-run on 29 Dec after V1 + V3: all 27 still match |
| 3 | `V3_reads.sql` (down + `V3_reads_test.sql`) NEW | `reads_books`, `reads_chapters`, `reads_library`, `reads_likes`, 3 helper functions | only `auth.users` | Applied twice, 22 RLS checks (R01-R22) match, rolled back clean twice. One bug found and fixed during testing: visitors who are not signed in could not read chapters until `reads_book_is_mine` was granted to them |

Rules built into all three: only NEW tables and functions, RLS on every table, nothing existing is altered except V1 which adds columns and two CHECK constraints to `posts` (read V1's header before approving) and `profiles.region`.

Each file hides its own app screens until the tables exist, so applying them one at a time is safe and you can stop at any point.

## 3. Found in the repo, NOT applied, NOT part of the set above (your decision)

| File | What it is | Finding |
|---|---|---|
| `M3_message_core.sql` | Message edit, unsend, delete-for-me, reactions, pins, forward, report, per-chat pin/mute/archive | Production lacks its tables (`message_edits`, `message_pins`, `conversation_settings`) and functions (`bmn_edit_message`...). The messaging screens call them. Applied on my scratch copy together with M0, M1, M2 with no errors, but **I did not write RLS tests for it in this round**. Recommend: review and test M3 separately before applying. |
| `S1_spotlight_pictures.sql` | Optional picture on Spotlight cards | Column `bmn_spotlights.image_url` is not in production. **Not validated by me**: my scratch database does not contain the Spotlight tables, so I could not run it. |

## 4. Approval request text

Nothing will be applied until you reply. If you approve, I apply only what you name, in this order: V1, then V2, then V3, one at a time, confirm each with a read-only check, and tell you the result. M3 and S1 stay unapplied unless you add them.
