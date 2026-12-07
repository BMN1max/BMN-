# BMN Community — design phase, batches 1–4

Branch `design/phase-next` (local, based on origin/main with the iOS bottom-edge fix v1.2.0). Nothing is committed, pushed or deployed.
No Supabase, R2, Render or migration changes. No data is written or invented.

## Files
| Path | Status |
|---|---|
| `index.html` | MODIFIED |
| `bmn-front.css` | MODIFIED |
| `tests/front/t_design.js` | NEW (test only) |
| `tests/front/README.md` | MODIFIED (test only) |
| `docs/DESIGN-PHASE-1.md` | NEW |

`bmn-front.js` and `bmn-glass` are untouched.

## Front page
- Each post now shows its real age (from `created_at`) next to the creator, in a quieter editorial meta line.
- Masthead identity: serif handle, gold-to-red thread. Existing feed, Discover and Spotlight are unchanged.
- **Limit:** I did not build a new "front hub" (curated sections, creators rail). There is no real data source for it that I could verify, and the brief forbids invented content. This is the biggest gap against the brief.

## Profile
- New identity layout: generated cover (decorative, from the account id; no stored cover image exists), large avatar, serif name, handle, verified badge, only real facts (Joined date, video count), bio only when the member wrote one.
- Owner: Creator · Editor · Storyteller is a quiet line with a small BMN mark (no longer a large tile). Gold/red identity, dragon background, Owner moderation, Spotlight and Intelligence buttons are kept. Followers, Following and Likes stay hidden for the owner.
- Ordinary members: same system without owner tools; Following / Followers / Likes shown.
- Tabs show icon plus label; the grid switches to a mosaic when there are 3+ items; a short fade on tab change (one-shot, off for reduced motion). Private tabs say "Only you can see this tab."
- Fixed: the owner page turned pale pink in the lower half in light theme (the light-mode dragon fade). The owner page now stays dark in both themes; active tab, tile captions and empty-state text are readable.

## Settings (control centre)
Settings opens on a home screen: your identity plus 8 areas, each with a one-line summary taken from real state.
Account · Privacy & security · Blocked & filters · Notifications · Appearance & accessibility · Playback · Storage & data · Help, install & about. Owners also get an Owner console tile.
- Back arrow inside an area returns to the home; on the home it closes Settings.
- Every row is an existing working row, moved into an area. The old tab strip stays in the DOM (hidden) so existing tests and modules still work.
- The Appearance area has a System / Light / Dark control that drives the same theme code as before (`bmnApplyAppearance`, a one-line exposure of the existing function).
- Honest labels: "This device only" (saved here, not enforced for other people), "Not available yet" (does nothing): Two-step verification, Login alerts, Captions, Language. Captions and Language are labelled because nothing in the app reads them. I did not remove any switch.
- The account card falls back to the signed-in profile when the app identity is still the "Guest" placeholder.
- **Not built:** a separate Personalisation area, a Creator tools area, and real Verification status. There is no real functionality behind them. Verification shows only the existing "Get BMN verified" request and, for owners, the Owner console.

## Tests run (Playwright Chromium emulation; NOT Safari, NOT a real iPhone or Android)
| Suite | Result |
|---|---|
| `t_design.js` (new) | 76 / 76 |
| `t_bottom.js` (iOS bottom edge) | 89 / 89 |
| `t_front.js` | 17 / 17 |
| `t_spotlight.js` iPhone / Android / desktop | 42 / 36 / 36 |
| Messaging t1–t5 | 27, 20, 23, 17, 15, all passed |
| Notifications `t9` | 65 / 65 |
| Back navigation `t11` | 11 / 11 |

## Needs a real device (not done)
- Look and feel on an installed iPhone (Safari/WebKit) and on Android: the profile cover, the Settings tiles, the owner page in light theme.
- Bottom edge and dock on the iPhone with the new Settings and Profile screens.
- Hardware/swipe back inside a Settings area: it closes Settings entirely (only the on-screen arrow goes back one level).
- Contrast was checked by eye in screenshots, not with an automated audit.

## Performance
No `backdrop-filter` on any new surface (asserted in the test). One-shot animations only, none looping. Cover is CSS gradients, no images.
