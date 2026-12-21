# BMN Shop (free for now)

Listings with a photo, price, category and a link (WhatsApp, Telegram, Instagram, Facebook, TikTok, X, YouTube or a website).
Buying happens outside BMN through the seller's link. BMN does not take payments.

## Status
- Code: written and tested (`node shop/test/shop.test.js`, 22 checks, no network and no database needed).
- Database: **not created yet.** `shop/001_shop.up.sql` is a proposal. Until it is applied by the owner the API answers `503 shop_not_ready` and the app shows "The Shop is opening soon". Nothing is stored and no demo data is shown.
- Rollback: `shop/001_shop.down.sql`.

## Endpoints (`/api/shop`, behind the same 2FA guard as the rest of the API)
| Method | Path | Who | What |
|---|---|---|---|
| GET | `/categories` | anyone | categories and link types |
| GET | `/listings?q&category&link_type&seller&before&limit` | anyone | active listings, newest first |
| GET | `/mine` | signed in | your listings, with status and removal reason |
| POST | `/presign-image` | signed in | one-time upload URL for a JPEG/PNG/WebP photo under 5 MB (key is inside your own folder) |
| GET | `/image?key=` | anyone | redirect to a short-lived signed photo URL |
| POST | `/listings` | signed in | checks, then publishes |
| DELETE | `/listings/:id` | owner | delete |
| POST | `/listings/:id/report` | signed in | report (3 different people hide it) |

## What is checked before a listing goes live (automatic, server side)
1. **Words** (`moderation.js`): weapons and ammunition, drugs and controlled medicines, adult content, fake or stolen goods and documents, get-rich-quick / investment / advance-fee scams, organ, human and wildlife trade, anything meant to harm people, and selling people's private data (ID numbers, leaked data). It reads past spaced or number-swapped spellings ("g u n", "w33d") and allows everyday uses ("glue gun", "weed killer", "nude lipstick", "bath bomb"). Title, description and category are all checked. Prices and lengths are limited.
2. **Links** (`links.js`): https only; no passwords, odd ports, IP addresses, internal hosts, punycode look-alikes, URL shorteners, risky domain endings, app/installer/archive files; brand imitation (e.g. `paypal-login.com`); a chosen link type must match the link.
3. **Is the link alive and safe** : DNS lookup, private-network (SSRF) refusal, a single request that never reads the page body, redirects checked. Dead domains and internal addresses are refused. Big social sites are not fetched (they block bots), so they only get the rules above. A slow or blocking site is accepted but re-checked later. Optional: set `GOOGLE_SAFE_BROWSING_KEY` to also check Google's phishing/malware list.
4. **Photo** (optional, off by default): set `SHOP_IMAGE_MODERATION=true` and `ANTHROPIC_API_KEY` and each photo is checked for nudity, sexual content, weapons, drugs and minors in unsafe situations. It fails closed: if the check cannot run the listing waits (503, "try again in a minute"). Without these settings photos are **not** inspected; reports are the safety net. Photos are re-encoded in the app (location data removed) and the server checks type and size.
5. **Abuse limits**: 30 active listings per member (`SHOP_MAX_ACTIVE`), no duplicates within 24 h, posting paused for 24 h after 3 severe rejections, write and read rate limits.

After publishing: links are re-checked every 6 hours (`SHOP_RECHECK_MINUTES`, 0 = off) on a rolling batch and dead, unsafe or invalid ones are removed. Three reports from different people remove a listing (`SHOP_REPORTS_TO_HIDE`). Every decision is written to `shop_moderation_log`.

## Settings (names only; values are set by the owner on Render)
`ANTHROPIC_API_KEY` and `SHOP_IMAGE_MODERATION` (optional photo check, costs API credit), `SHOP_MODERATION_MODEL`, `GOOGLE_SAFE_BROWSING_KEY` (optional), `SHOP_MAX_ACTIVE`, `SHOP_RECHECK_MINUTES`, `SHOP_REPORTS_TO_HIDE`. Photos use the existing R2 bucket settings (same ones the video upload uses).

## Honest limits
- Rules catch the obvious and the common tricks; a determined person can still write something that slips through. That is why there are reports, the automatic re-check, the photo check (optional) and the per-member pause.
- A link that is fine today can be changed by its owner tomorrow; the re-check reduces but does not remove that.
- Seller identity is not verified. The app warns buyers before they leave BMN.
- Not tested against the real database, real R2 or real Safe Browsing / Anthropic services (no access from the test machine): those parts are covered by fakes only.
