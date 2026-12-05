# BMN Community — Front page, Spotlight and iPhone edge-to-edge (Phases 1 + 2)

Repo: BMN1max/BMN- (main). Nothing was committed, pushed, deployed or run against production.

## Files (upload in this order)

| # | Repo path | Status | What it is |
|---|-----------|--------|------------|
| 1 | `bmn-front.js` | NEW | Turns the new layer on (`?front=classic` turns it off on one device). Shared helpers. iPhone edge-to-edge fixes. |
| 2 | `bmn-front.css` | NEW | Front page, Telegram-sized dock, Spotlight styles. Everything is scoped to `html.bmn-front`. |
| 3 | `bmn-discover.js` | NEW | Spotlight: search, featured, carousels, Top Trends, owner "Manage Spotlight". |
| 4 | `index.html` | MODIFIED | Phase 1 feed fixes, plus 3 lines loading the files above (after `bmn-spotlight.js`). |
| 5 | `spotlight/db/004_bmn_spotlight_trends.up.sql` | NEW | Migration (do **not** run yet; see below). |
| 6 | `spotlight/db/004_bmn_spotlight_trends.down.sql` | NEW | Rollback for 004. |
| 7 | `spotlight/db/trends_tests.sql` | NEW | Database tests for 004. |
| 8 | `spotlight/db/run_trends_tests.sh` | NEW | Runs those tests on a disposable local PostgreSQL only. |
| 9–16 | `tests/front/README.md`, `frontdb.js`, `frontdb_rpc.js`, `seed.js`, `run.sh`, `t_front.js`, `t_spotlight.js`, `t_probe_notch.js` | NEW | Browser tests (test-only, never shipped to users). |

Files 1–4 are all the website needs. Upload 1–3 before 4, because `index.html` loads them.

## Database: migration 004 (needs your approval; not applied)

**Before you run it, the site already works.** Spotlight shows "Popular recent posts" from the exact like and comment counts it already loads, says plainly that full trends need the server update, and shows no categories rather than guessing.

**What 004 adds (nothing existing is changed or deleted):**
- **`bmn_trending(category, hours, limit)`:** read-only. It ranks published posts from real likes, comments, saves, reposts and unique views in the window. A creator's own activity is ignored. It also returns trending hashtags and creators. Anyone can call it.
- **`bmn_featured_active()`:** read-only. Returns the owner's published featured items that are inside their date window.
- **Three new tables, all with RLS on and no direct access for anyone:**
  - `bmn_featured`: what the owner features.
  - `bmn_featured_audit`: every change.
  - `bmn_trend_category_tags`: which hashtags count as Sports, Music and so on.
- **Owner-only functions (each one checks `is_bmn_owner()` inside the database):** list, save (as a draft), publish/pause, delete.
- **5 indexes on `created_at`** (likes, comments, post_saves, post_reposts, post_views) so the 7-day window stays fast.

**To apply, after approval:**
1. Open Supabase → SQL editor.
2. Paste the whole of `004_bmn_spotlight_trends.up.sql` and run it.

It is safe to run twice. To undo it, run `004_bmn_spotlight_trends.down.sql`. The rollback refuses to delete featured items unless you first run `SET bmn.confirm_rollback = 'yes';`.

## Tests actually run (this environment)

| Suite | Where | Result |
|---|---|---|
| Migration 004: apply, re-apply, rollback and schema identical afterwards, coexists with 003, existing data unchanged, lockdown, owner gate, input validation, ranking correctness (counts, self-likes ignored, 7-day window, categories, unpublished hidden), audit | PostgreSQL 16 (disposable local) + your real baseline schema | **61 / 61 passed** |
| Spotlight + edge-to-edge, iPhone 14 viewport, emulated notch (top 59 / bottom 34) | Playwright Chromium + fixture backend | **42 / 42 passed** |
| Spotlight, Android (Pixel 7 viewport) | same | **36 / 36 passed** |
| Spotlight, desktop 1280×800 | same | **36 / 36 passed** |
| Phase 1 front page (regression) | same | **17 / 17 passed** |

Not re-run in this round: the older repo suites (messaging, Board, Companion). Only `index.html` was touched, by adding 3 script/link lines plus the Phase 1 edits.

## Needs a real iPhone (cannot be proven in an emulator)

1. **Home-screen app:**
   - The video reaches behind the Dynamic Island and down to the bottom edge.
   - No black strip and no blurred band at the top.
   - The Following/For You switch sits level with the B and search buttons, below the island, after launch, after rotating, and after returning from another app.
2. **Safari (not installed):** Safari draws its own status bar and toolbars. iOS 26 Safari also blurs content under the status bar, and a web page cannot remove that. Full edge-to-edge is only possible in the Home Screen app.
3. **Dock:** check its size and position against Telegram. It should sit above the home indicator, and the highlight capsule should land on the right tab.
4. **Spotlight:** check that rails scroll sideways smoothly without moving the page, and that the search keyboard doesn't cover the field.
5. **Sound:** check that the first-tap sound unlock works and that swiping feels right (carried over from Phase 1).

## Removed or changed behaviour (nothing removed silently)

- **Black status-bar fill:** the old iOS fill (`#bmnSbFill`) is hidden while the new layer is on, because it was a solid black bar over the notch.
- **Search icon and #hashtags:** these now open Spotlight. They previously landed on the Friends screen, which had replaced the old Discover content. Friends in the dock is unchanged.
- **Community stories carousel:** not added. BMN has no community stories backend yet, only the local "Your story", and a carousel would have needed fake content.
