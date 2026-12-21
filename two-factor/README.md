# Two-step verification by email code (+ login alerts)

Status: **built, tested locally with a fake mailbox, NOT live.** It does nothing until you add three settings on Render and deploy.

## What it does
- Settings > Privacy > "Two-step verification & login alerts" opens a Security sheet.
- **Two-step on:** after the password, a new session must enter a 6-digit code emailed to the account address (10-minute code, 5 tries, 30 s between resends). A "pass" is remembered for that session (30 days).
- **Login alerts on:** the first device is learned silently; a later NEW device gets an email (time, device, network address).
- Turning two-step on or off also needs an emailed code (off also needs a verified session).

## Files
`codes.js` (signed codes and passes, no database) · `mailer.js` · `emails.js` · `store.js` · `router.js` (`/api/2fa/*`) · `index.js` (router + `guard`) · `test/two-factor.test.js`

Settings are stored in the person's Supabase **app_metadata.bmn_security** through the admin API. No table, column or migration is added.

## To switch it on (needs your approval; nothing here has been done for you)
Render environment variable NAMES to add on the API service(s) (values are yours; never paste them in chat or into the repo):
- `TWO_FACTOR_SECRET` – a long random string, 32+ characters
- `BREVO_API_KEY` – API key from Brevo (brevo.com, free plan about 300 emails a day). **Works without owning a domain**: in Brevo add and verify ONE sender address (e.g. your Gmail) and use it as `MAIL_FROM`.
- `MAIL_FROM` – the sender address (optionally `BMN <you@gmail.com>`): for Brevo the address you verified there
- Alternative: `RESEND_API_KEY` instead of Brevo (Resend only delivers to other people once you own and verify a domain; without one it only emails the account owner)
- optional `MAIL_PROVIDER` (`brevo` or `resend`, to force one when both keys exist) and `MAIL_API_URL` (only for tests or another compatible endpoint)

Render's free web services block SMTP ports, which is why this uses the providers' HTTPS APIs. Free-mail senders (Gmail) can land in spam folders at some providers: the code email says so on screen ("check spam"), and a real domain later removes the problem. Nothing here was tested against the real Brevo service (no key was available); the request format follows Brevo's published API and is covered by the tests with a fake mailbox.

Without a mail key, `MAIL_FROM` and `TWO_FACTOR_SECRET` the routes answer "not configured", the guard lets everything through, and the app shows "Not available yet".
Deploy order: API first (it must allow the `X-BMN-2FA` header), then the website files.

## What is and is NOT protected (please read)
- The API guard blocks uploads, media actions and tips from a session without a pass.
- The app screen blocks the UI of a session without a pass.
- **Not covered:** anything the browser does straight to Supabase with the normal login token (posting, messages, follows, profile edits). The password login alone still gives that access. Truly enforcing two-step needs a Supabase-side step, for example an Auth Hook that adds a claim only after the code is verified plus a Row Level Security rule that requires it. That changes the production database/auth configuration, so it is **only a proposal** and has not been applied. Ask if you want it written out as SQL for you to review.
- Direct password reset through Supabase email links is not affected.
- Region/age are private (stored in the person's own account data). Showing them publicly would need a `profiles` schema change (proposal only).

## Tests
`node two-factor/test/two-factor.test.js` (21 checks, no network). Front-end: `tests/front/t_2fa.js` (29 checks on iPhone/Android/desktop emulation with a fake API). Real email delivery has NOT been tested.
