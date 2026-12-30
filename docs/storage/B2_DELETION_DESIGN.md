# Provider-aware media deletion: design (NOT built, NOT enabled)

Status: design only. Nothing in this design runs anywhere. No existing media or database record is touched by this document.

## What is true today (read from `main` and PR #22)

- The code never deletes a video file from R2 or B2 (no `DeleteObject` call exists). Removing a post removes the database row; the file stays in the bucket and keeps using space.
- A video's address tells which provider holds it: `/api/media/play?key=...` is R2 (including every video uploaded before B2), `/api/media-b2/play?key=...` is B2.
- Keys look like `uploads/<owner user id>/<random id>.<mp4|mov|webm>`. The owner is inside the key.
- B2 detail that changes the design: with bucket versioning (Backblaze default), an S3 `DeleteObject` call only adds a hide marker. The old bytes stay stored and billed until a lifecycle rule removes old versions. The staging checklist asks for "Keep only the last version" for this reason.

## Rules the design follows

1. Never delete anything automatically from the existing library. A first run is always a **dry run** that only lists what it would delete.
2. Never guess the provider. If it cannot be determined with certainty, skip the file and log it.
3. Only delete keys that match `uploads/<uuid>/<uuid>.(mp4|mov|webm)` (or the processed/thumbnail names listed below), and only when the key's owner id equals the owner of the post being deleted.
4. Delete late, not immediately: a grace period (default 7 days) so an accidental delete or a failed database write can be undone.
5. Every deletion attempt is written to an audit table.

## Data needed (new, additive; proposed only)

`media_objects(object_key primary key, provider in ('r2','b2'), owner_id, size_bytes, content_type, status in ('reserved','stored','delete_pending','deleted'), post_id null, created_at, stored_at, delete_after, deleted_at)`

- `provider` is recorded when the upload ticket is issued (the server already knows which provider it chose). That makes it authoritative for every new upload.
- For videos that already exist, no row exists. They are handled by a **backfill that only reads**: parse the provider from `posts.src`/media address (`/api/media-b2/` means b2, anything else with `/api/media/play` means r2) and insert rows in `stored` state. Posts whose address matches neither are left out and listed in a report.
- `media_deletion_log(id, object_key, provider, requested_by, reason, dry_run, result, error, at)`

## Flow

1. **Trigger.** A post is deleted (by its owner, or by a moderator). Instead of touching storage, the server sets `media_objects.status='delete_pending'` and `delete_after = now() + 7 days` for every file the post uses: the video, its thumbnail, any processed/shrunk variant (the video-shrink feature writes a second copy).
2. **Reference check before deleting.** A sweeper (a scheduled Render job, one run per day, small batches) takes rows with `delete_after < now()`. Before deleting it checks that no other live post, draft, story, or message attachment still references the same key. If one does, the row goes back to `stored`.
3. **Delete on the right provider.** The sweeper builds the client from `provider` only. `r2` uses the R2 client, `b2` the B2 client. If that provider is not configured on this service, the row is skipped, not sent to the other provider.
4. **B2 specifics.** After `DeleteObject` the sweeper does nothing more; the lifecycle rule removes the hidden version. (Alternative if lifecycle cannot be used: list versions of the key and delete each version id. That needs the `deleteFiles` capability and is a larger change.)
5. **Idempotent.** Deleting a missing key is treated as success. Result and error go to `media_deletion_log`.
6. **Account deletion.** Deleting a whole account uses the same path, one post at a time, never a "delete everything under `uploads/<user>/`" wildcard.

## Safety switches

- Environment switch `MEDIA_DELETE_MODE` with three values: `off` (default, the sweeper does nothing), `dry-run` (writes the log only), `on`. Going from `off` to `on` is always a separate decision of yours, never part of a deploy.
- `MEDIA_DELETE_MAX_PER_RUN` (default 50) so a bug cannot erase the library in one run.
- The sweeper refuses to run when `media_objects` has no rows for the provider (a broken backfill would otherwise look like "nothing is referenced").

## What I need from you before building it

1. OK to add the two tables (a separate migration, shown to you in full first).
2. Grace period: 7 days is my suggestion.
3. Whether orphan files that already exist (deleted posts from before) should ever be cleaned. My suggestion: a separate, manual, report-first tool, run by you, never automatic.

## Tests I would write (all against fakes, then one disposable object on staging)

Wrong provider is never called; key of another owner is refused; still-referenced key is kept; grace period honoured; dry run deletes nothing; limit per run enforced; delete of a missing key is a success; `off` mode does nothing. Only the last item for B2 itself needs real credentials (one disposable object on staging).
