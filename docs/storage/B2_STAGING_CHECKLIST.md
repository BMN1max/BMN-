# Backblaze B2 staging: exact configuration checklist and test plan

Service: `bmn-b2-staging` (Render, Frankfurt, free plan) at `https://bmn-b2-staging.onrender.com`, branch `feature/bmn-multi-storage` (draft PR #22).
Rule: **staging only.** Production services (`bmn-r2-api-2026`, `bmn-community-api`) and the production main branch are not touched by anything below.
This file lists variable NAMES only. Never paste values into chat, into the repo or into a GitHub comment. Type them straight into the Render dashboard (Environment tab).

## 1. Why staging keeps failing today (observed, read-only)

- The last three deploys of the branch show `update_failed`. The staging log shows the app stopping at start with: `SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required by the backend` (thrown in `supabase.js`, loaded by `server.js`). Render then reports "no open ports detected" because the app never reached `listen`. So the B2 routes have never run on staging.
- Variables currently set on staging (names only, read from Render today): `ALLOWED_ORIGINS`, `B2_BUCKET_NAME`, `B2_REGION`, `B2_S3_ENDPOINT`, `PUBLIC_API_URL`, `PUBLIC_SITE_URL`.

## 2. Variables to set on staging (names only)

| Name | Needed for | Set on staging today? | Notes |
|---|---|---|---|
| `SUPABASE_URL` | App will not start without it | **No** | See the decision in section 3 |
| `SUPABASE_SERVICE_ROLE_KEY` | App will not start without it | **No** | Secret. See section 3 |
| `B2_KEY_ID` | B2 uploads and playback | **No** | Create a B2 **application key limited to the staging bucket** (read + write + delete files, no "list all buckets" needed) |
| `B2_APPLICATION_KEY` | B2 uploads and playback | **No** | Secret, shown once by Backblaze when you create the key |
| `B2_BUCKET_NAME` | B2 | Yes | Must be a staging/test bucket, not a bucket that will hold production videos |
| `B2_S3_ENDPOINT` | B2 | Yes | Looks like `s3.<region>.backblazeb2.com`. See finding F1: write it **with** `https://` |
| `B2_REGION` | B2 | Yes | The region part of the endpoint, for example `us-west-004` |
| `PUBLIC_API_URL` | Playback links must point at the staging API | Yes | Must be `https://bmn-b2-staging.onrender.com` |
| `PUBLIC_SITE_URL` | CORS + links | Yes | Fine as is |
| `ALLOWED_ORIGINS` | CORS | Yes | Fine as is. The two official origins are always allowed by the code |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME` | Only to test the R2 half and the 50/50 selector | No | Optional. Use a **separate staging R2 bucket**, or leave all four unset so staging runs B2-only (the selector then uses B2 alone) |
| `R2_ENDPOINT` | Optional override | No | Leave unset unless you know you need it |
| `R2_UPLOAD_WEIGHT`, `B2_UPLOAD_WEIGHT` | Selector weights 0-100 (default 50/50) | No | For the first test set `B2_UPLOAD_WEIGHT=100` and `R2_UPLOAD_WEIGHT=0` so every upload is B2 |
| `B2_SIGN_CONTENT_LENGTH`, `R2_SIGN_CONTENT_LENGTH` | Optional strict size binding | No | Leave unset (browsers add their own length) |
| `MAX_VIDEO_BYTES`, `UPLOAD_URL_TTL_SECONDS`, `PLAYBACK_URL_TTL_SECONDS` | Optional limits | No | Defaults: 200 MiB, 30 min, 6 h |
| `PORT` | Render sets it | n/a | Do not set |
| `STRIPE_*`, `PI_WORKER_ENABLED` | Not needed for storage tests | No | Leave unset: the code answers "not configured" for those features |

Render note: the free plan sleeps after inactivity, so the first request after a pause can take about a minute.

## 3. Decision needed from you: which Supabase for staging?

The API checks every user token against the Supabase project in `SUPABASE_URL`, and the service-role key bypasses all row-level security on that project.

- **Option A (recommended):** create a second, empty Supabase project just for staging (the free plan allows two projects), make one TEST account in it, and give staging that project's URL and service-role key. Real users and real data are never reachable from staging. Downside: the staging API only accepts tokens from that test project, so the test must sign in there (the smoke script needs one token from that test account).
- **Option B:** give staging the production project's URL and key. Easiest, because your normal login works, but a bug on an unreviewed branch would hold full database power over production data. I do not recommend this.

I will not choose this for you, and I have not set anything.

## 4. Backblaze setup that the code depends on (you do these in the Backblaze console)

1. A **private** bucket for staging (not public: playback uses signed links).
2. An application key restricted to that one bucket (section 2).
3. **CORS rules on the bucket** so a browser can upload directly and the app can read bytes. Without this, uploads from the phone fail even when the server side is perfect. S3-compatible rule to add (check the field names in the Backblaze CORS screen, which may offer a form instead of JSON):
```json
[{"corsRuleName":"bmn-web","allowedOrigins":["https://bmn.us.mw","https://bmnng.vercel.app"],"allowedOperations":["s3_get","s3_head","s3_put"],"allowedHeaders":["*"],"exposeHeaders":["Content-Length","Content-Range","Accept-Ranges","ETag"],"maxAgeSeconds":3600}]
```
4. **Lifecycle rule: "Keep only the last version of the file"**. The S3 delete call on B2 only hides a file; without this rule hidden versions stay and still count toward your storage (see the deletion design).
5. Note the endpoint and region shown on the bucket page.

## 5. Test plan, in order (what each step proves)

Everything here needs your staging credentials. **Nothing below has been run against real B2 yet.** What I have run is listed in section 6.

| Step | How | Pass means |
|---|---|---|
| 1 | Set the variables, let Render redeploy | `/health` answers `{"ok":true}` |
| 2 | `node scripts/b2-staging-smoke.js` (instructions in the file header) | Bucket reachable, ticket issued, PUT accepted by Backblaze, signed playback redirect, range request returns 206, full download size matches, three download routes work, bad key refused |
| 3 | On a phone, open the staging site (or the production site pointed at staging, see note) and upload a short real video | Browser PUT is not blocked (CORS), the video plays, can be seeked, can be downloaded |
| 4 | Repeat the smoke test with `PROVIDER=r2` after R2 staging variables are set | Existing R2 routes still work next to B2 |
| 5 | Watch an existing R2 video that was uploaded before | Old `/api/media/play?key=` links keep working (the PR does not change that route) |
| 6 | Set 50/50 weights and upload 10 small videos | Both providers receive some; a provider forced unavailable (wrong key) makes uploads fall back to the other |

Note on step 3: the production web app talks to the production API. To try a phone upload against staging you need a staging web front end or a temporary override of the API address in a test copy of the site. I will prepare that when you tell me which you prefer; I did not change the front end.

## 6. What I verified myself on 29 Dec 2026

- Read PR #22's code (7 files: `routes/b2-media.js`, `routes/media.js`, `lib/media-provider-selection.js`, `server.js`, `test/b2-media.test.js`, `test/media-provider-selection.test.js`, the CI workflow).
- Read Render staging service settings, deploy list, last logs and variable NAMES (never values).
- `scripts/b2-staging-smoke.js` self-test against a small local stand-in server: 12 of 13 checks pass; the 13th fails only because my stand-in does not imitate key validation. This proves the script's logic, **not** B2.
- The earlier 12 isolated mocked tests on the branch were not re-run here (no package install is possible in this workspace). They use stubbed S3 clients, so they are not proof of real B2 behaviour.
- GitHub pull-request status and CI results: **could not check** (no GitHub API access from this session).

## 7. Findings in PR #22 that need a decision or a fix before any merge

| # | Finding | Why it matters | Suggested fix |
|---|---|---|---|
| F1 | `routes/media.js` builds its B2 client with `endpoint: process.env.B2_S3_ENDPOINT` as given, while `routes/b2-media.js` adds `https://` when missing | If the variable is written without `https://`, the distributed upload path fails on B2 and silently falls back to R2 (only a warning in the log), so the test would look healthy while B2 is never used | Use one shared client builder (add the `https://` rule to both). Until then write the variable with `https://` |
| F2 | The web app's download code is hard-wired to the R2 routes (`/api/media/download`, `/download-link`, `/download-url`) and decides nothing from the video address | A video uploaded to B2 has the address `/api/media-b2/play?key=...`. Its Download button would call the R2 route with a key that does not exist in R2 and fail. The PR adds B2 download routes but no front-end code calls them | Front end: take the route prefix from the video address (`/api/media-b2/` vs `/api/media/`). I can write this; it touches `index.html`'s download helper and `video/bmn-video.js`, so I did not do it without your go-ahead |
| F3 | Nothing in the code deletes media from R2 or B2 (no `DeleteObject` call anywhere in main) | Deleted posts leave orphan files in storage and keep using space on both providers | See `B2_DELETION_DESIGN.md` |
| F4 | The branch is 3 commits behind main (Deliveries 14-16, front end only; no backend files differ) | A plain GitHub diff of the branch against main shows front-end files "removed". They are not changed by the PR; they are just newer on main. A merge would keep them | Rebase or merge main into the branch before review |
| F5 | The selector's weights are fixed percentages; it knows nothing about how full either provider is | A provider can reach its free allowance while still receiving half of the uploads | See `STORAGE_USAGE_AND_CAPACITY_DESIGN.md` |
| F6 | `/api/media-b2/play` and `/file` are public (no sign-in), the same as the existing R2 play route; the key format is checked strictly | Same exposure as today: anyone who has a video's key can stream it | No change proposed; mentioned so the difference is not a surprise |
