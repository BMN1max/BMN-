# Durable storage usage accounting and capacity-aware upload distribution: design (NOT built)

## Important correction

The selector in PR #22 (`lib/media-provider-selection.js`) is a **weighted random choice** between R2 and B2 using `R2_UPLOAD_WEIGHT` and `B2_UPLOAD_WEIGHT` (default 50/50). It does not know how much either provider has stored, how much free space is left, or how large the file is. **It is not capacity-aware** and must not be described that way. Its only intelligence is: skip a provider that is not configured or has weight 0, and try the other provider if the first one cannot issue a ticket.

## What "capacity-aware" needs

1. **Know what is stored, per provider** (durable, survives restarts and redeploys: not in memory, not in a log).
2. **Know what is about to be stored** (uploads that were issued a ticket but have not finished).
3. **Know the limit** of each provider (your plan's allowance: an environment value you set from what each dashboard shows).
4. **Choose using those numbers**, and keep working when the numbers are missing.

## Proposed accounting (additive; uses the same `media_objects` table as the deletion design)

- When a ticket is issued: insert `media_objects(provider, size_bytes = the declared size, status = 'reserved', expires = ticket lifetime + 10 min)`.
- When the upload really finished: the app calls a small "confirm" endpoint (or the server checks the object with a HEAD call on first playback) which sets `status='stored'` and replaces the declared size with the real `ContentLength`. A `reserved` row that is never confirmed expires and stops counting.
- `used_bytes(provider) = sum(size_bytes) where status in ('stored','delete_pending')`, `reserved_bytes(provider) = sum where status='reserved' and not expired`. A database view gives both in one query.
- **Reconciliation (truth check):** once a day a job lists the bucket (`ListObjectsV2` prefix `uploads/`) and compares the real total with the database total. A difference over 2% writes a warning to the log. The bucket listing is the truth; the table is the fast copy. Legacy R2 files that existed before this feature are counted by the first listing run (a read-only baseline), not guessed.
- Counters are never kept as a single number that is incremented and decremented (those drift). They are always a sum over rows.

## Proposed selection

Environment (names; you set the values from the dashboards): `R2_CAPACITY_BYTES`, `B2_CAPACITY_BYTES`, `CAPACITY_HEADROOM` (default 0.90 means "treat 90% as full").

For one upload of size `s`:
1. A provider is **eligible** if it is configured, its weight is above 0, and `used + reserved + s <= capacity * headroom` (if no capacity is set for it, it is eligible and a warning is logged once per hour).
2. If no provider is eligible: answer HTTP 507 with a clear message and **do not** fall back to an over-full provider silently.
3. Among eligible providers, the weight is multiplied by a free-space factor: `factor = min(1, free_fraction / 0.25)`. A provider with more than 25% free keeps its full weight; below that, its share shrinks smoothly toward zero. Then the existing random weighted pick runs on those adjusted weights.
4. If the accounting database cannot be reached, fall back to today's plain weighted behaviour and log it. A broken counter must not stop uploads.

## Visibility for you

A small owner-only page ("Storage") showing for R2 and B2: stored, reserved, capacity, percent used, last reconciliation result, uploads in the last 24 h. Hidden from everyone else. Built only after the tables exist, and showing "not set up" rather than invented numbers until then.

## Not covered by this design (separate decisions)

- Moving existing videos between providers (never done automatically).
- Free-plan limits and egress (download bandwidth) costs: B2 and R2 price downloads differently. Capacity here means stored bytes only. Check the current pricing pages before you choose capacities; I did not look up or rely on any price or free-allowance figure.

## Tests I would write

Selection with fake usage numbers: both free, one 95% full, one full, none full (507), capacity unset (warning, eligible), accounting database down (plain weighted fallback); reservation expiry; confirm replaces declared size; reconciliation detects a seeded drift. Real B2/R2 listing needs staging credentials.
