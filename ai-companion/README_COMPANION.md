# BMN AI Companion: engine (Phase 2)

**Status:** code only. It is switched **off**, no provider is connected, and it has **never been run against a real AI provider**. Nothing in this folder changes what members see today.

Everything here runs on the Render API (`server.js` mounts it at `/api/companion`). It is separate from human messaging (`messages`) and from Platform Intelligence.

## What it does

`POST /api/companion/chat` takes a member's message, builds a prompt (fixed rules + the member's persona + recent conversation), asks the configured AI provider for a reply, saves both messages, counts the usage, and returns the reply. Replies are returned with `"ai": true` so the app can always label them as AI.

## Environment variables (set on Render → your service → Environment)

Names only. Never put a value in GitHub, in chat, or in front-end code.

| Name | Required | Default | Meaning |
|---|---|---|---|
| `COMPANION_ENABLED` | to turn on | off | Master switch. Must be exactly `true`. Delete it or set `false` to turn the Companion off instantly. |
| `AI_PROVIDER` | yes | none | `openai`, `anthropic`, `gemini`, `groq`, `cloudflare`, `openrouter`, `ollama`, or `openai-compatible` (any host that copies the OpenAI chat shape). |
| `AI_MODEL` | yes | none | The model name your provider gives you. Nothing is assumed. |
| `AI_API_KEY` | yes | none | The provider's secret key. Server-side only. |
| `AI_<PROVIDER>_API_KEY`, `AI_<PROVIDER>_MODEL`, `AI_<PROVIDER>_BASE_URL` | for fallbacks | none | Per-provider settings, e.g. `AI_GEMINI_API_KEY`, `AI_GROQ_API_KEY` (or `GROQ_API_KEY`), `AI_CLOUDFLARE_ACCOUNT_ID`. Used for the primary or for any provider named in `AI_FALLBACK_ORDER`. |
| `AI_FALLBACK_ORDER` | no | none | Comma list, e.g. `groq,gemini`. If the primary is rate-limited, unavailable or rejects its key, the next configured provider answers. A provider that fails is rested for a short time; a lone provider is always retried. |
| `AI_BASE_URL` | only for `openai-compatible`/`ollama` | provider default | Must start with `https://`. |
| `AI_TEMPERATURE` | no | provider default | 0 to 2 (Anthropic caps at 1). Leave unset unless you want to tune style. |
| `AI_TIMEOUT_MS` | no | 25000 | Total time allowed per reply, including one retry. 3000 to 60000. |
| `AI_MAX_OUTPUT_TOKENS` | no | 600 | Longest reply. 50 to 4000. |
| `AI_CONTEXT_TOKENS` | no | 3000 | How much recent conversation is sent with each message. 500 to 32000. |
| `AI_DAILY_TOKEN_LIMIT` | no | 50000 | Tokens per member per UTC day. |
| `COMPANION_DAILY_REQUESTS` | no | 200 | Chat requests per member per UTC day. |
| `COMPANION_RATE_PER_MIN` | no | 12 | Messages per member per minute. |
| `COMPANION_MAX_INPUT_CHARS` | no | 4000 | Longest message a member can send. |
| `COMPANION_ROMANTIC_ENABLED` | no | off | Must be `true` before any "girlfriend-style / boyfriend-style" persona is honoured. Partner styles are only ever offered to members who already passed the 18+ eligibility gate (see **Update C3** below). |
| `AI_MAX_TOKENS_PARAM` | no | `max_tokens` | Which request field carries the reply-length limit for `openai-compatible`/`openai`: `max_tokens` or `max_completion_tokens` (Groq's current name; `max_tokens` is deprecated there but still accepted). Unset keeps today's behaviour. Any other value is ignored. |

Already used by the existing API and reused here: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. No new Vercel variables are needed.

The provider's **current** data-retention, training and pricing terms have not been reviewed. Review them before choosing a provider and before enabling this for members.

## API

All routes need the member's Supabase access token (`Authorization: Bearer <token>`), the same as the other protected routes. The member id always comes from that verified token, never from the request.

| Route | Purpose |
|---|---|
| `GET /api/companion/status` | `{ enabled, configured, limits, usage }`. No provider, model, key or setup details. |
| `GET /api/companion/history?limit=30&before=<ISO time>` | The member's own messages, oldest first, `has_more`. |
| `POST /api/companion/chat` | Body: `{ "message": "...", "persona": { ... } }` → `{ message, user_message, truncated, usage, ai: true }`. |

`persona` (all optional, all validated and length-capped; this is temporary until Phase 3 stores it): `companion_name`, `user_name`, `relationship` (`everyday_companion`, `best_friend`, `close_friend`, `girlfriend_style`, `boyfriend_style`, `study_partner`, `personal_assistant`, `creative_partner`, `professional_adviser`), `traits` (up to 4 of `funny`, `intelligent`, `calm`, `romantic`, `supportive`, `sarcastic`, `energetic`, `professional`), `playfulness` 0–3, `affection` 0–3, `language`, `custom_notes` (300 characters).

Errors are JSON `{ error, message }` with: 400 invalid input, 401 not signed in, 409 still answering the last message, 429 rate or daily limit (with `Retry-After`), 500/502/503/504 server or provider trouble (the message is always safe to show; provider text is never forwarded).

## Request flow

`requireUser` (signed in?) → per-address ceiling → validate input → switch on and provider configured? → per-member rate limit → one request at a time per member → daily allowance check → load recent history → build prompt → provider call (one shared timeout, one retry for rate-limit/5xx/network) → charge the provider's real token counts → save both messages → reply.

If the provider fails, nothing is saved and nothing is charged. If the provider answers but saving fails, usage is still charged and the member sees an error.

## Files

```
ai-companion/server/
  index.js            wires everything; exports createCompanion (used by server.js)
  config.js           reads environment variables (the only file that reads AI_API_KEY)
  validate.js         input validation and persona sanitising
  prompt.js           prompt builder and context selection
  providers/registry.js        provider registry, provider pool with fallback and cooldowns, retry/timeout wrapper, shared HTTP helper
  providers/gemini.js          adapter for AI_PROVIDER=gemini
  providers/openai-compatible.js   adapter for openai, openai-compatible, groq, cloudflare, openrouter, ollama
  providers/anthropic.js           adapter for AI_PROVIDER=anthropic
  providers/mock.js   TEST ONLY; cannot be selected through environment variables
  usage.js            per-member rate limiter and daily usage service
  store.js            Supabase store (production) and in-memory store (tests only)
  conversation.js     one chat turn, end to end
  router.js           HTTP routes
  test/companion.test.js
ai-companion/db/
  proposed/C1_companion_engine.sql        NOT RUN. Two tables + one function.
  proposed/C1_companion_engine.down.sql   undo (deletes Companion chat history)
  tests/c1_tests.sql, tests/run_c1_tests.sh   throwaway-Postgres tests for C1
```

To use another provider later: add one adapter file that exports `create(options)` returning `{ name, generate() }`, register it in `providers/registry.js`, and change the Render variables. Nothing else changes.

## Database (not applied)

`ai-companion/db/proposed/C1_companion_engine.sql` creates `companion_messages` and `companion_usage` and the function `companion_usage_add`. It changes no existing object. Members can read only their own rows and cannot write at all; only the Render API writes. Until it is applied (and the Companion is enabled), the routes answer "not available yet". It must be reviewed and approved before it is run.

## Privacy and security notes

- Companion tables are separate from `messages`. Platform Intelligence scans only `posts`, `comments`, `content_reports`, `profiles` and `messages`; it has no reference to the Companion and the Companion has none to it (checked by a test).
- The provider key is read only in `config.js`, only from the server environment, and is never returned, logged, or sent to the browser.
- Message text is never written to logs. Provider error bodies are not forwarded (they can echo the request).
- Conversations are **not** end-to-end encrypted: the server and the AI provider must read the text to reply. Chat text is stored readable in your Supabase database (encrypted at rest by the platform).
- The prompt tells the companion it is an AI, forbids manipulative retention tactics, sexual content, and fake searching or memories. This is guidance to a model, not a guarantee; real-model behaviour has not been tested.
- Partner-style personas need `COMPANION_ROMANTIC_ENABLED=true`. Age is no longer taken from the app: every Companion request must pass the server-side 18+ gate (Update C3), and the old client `adult_confirmed` field is ignored and dropped.
- Per-member rate limits are in memory (per server instance). Daily limits are in the database and shared.

## Tests

```
node --test ai-companion/server/test/companion.test.js      # 71 tests, no network, no database, no provider
bash ai-companion/db/tests/run_c1_tests.sh                  # needs PostgreSQL 16 server binaries; throwaway database only
```

They prove the engine's logic, limits, isolation and SQL permissions. They do **not** prove that a real provider accepts these requests, that replies are good, or that Express routes behave on Render (Express is not installed in the test sandbox, so the HTTP layer is tested through its handlers and a stand-in router).

## Not in Phase 2

Persistent personas and avatars, long-term memory, replying with web search, streaming replies, proactive messages, voice, images, the inbox entry and chat screen, member-facing delete/export, and an age check.

---

## Update: separate chats, saved preferences, and the member screen

**New API routes** (all need a signed-in member; the member id always comes from the verified token):

| Route | What it does |
|---|---|
| `POST /api/companion/chat` | `{ message, conversation_id? }`. **No `conversation_id` starts a new chat** (titled from the first words); with one it continues that chat. Returns `conversation`, `user_message`, `message`, `usage`, `ai: true`. `persona` in the body is optional and overrides the saved preferences for that message. |
| `GET /api/companion/conversations` | The member's chats, newest first (`?limit&before`). |
| `DELETE /api/companion/conversations/:id` | Deletes one chat and its messages. Another member's id returns 404. |
| `GET /api/companion/history?conversation_id=…` | Messages of one chat (without `conversation_id`: the member's newest messages across chats). |
| `GET` / `PUT /api/companion/profile` | The member's saved companion preferences (`{ persona }`, sanitised like chat personas). |
| `GET /api/companion/status` | Now also returns `romantic_enabled` (whether partner-style options may be shown). |

**New SQL (proposed, not run anywhere):** `db/proposed/C2_companion_conversations.sql` (run **after** C1) adds `companion_conversations`, `companion_profiles` and a nullable `companion_messages.conversation_id`. Same security model as C1 (read-own RLS, no browser writes). Undo: `C2_companion_conversations.down.sql` (run before C1's down script). Tests: `db/tests/c2_tests.sql`, run together with C1 by `bash ai-companion/db/tests/run_c1_tests.sh` on a throwaway local PostgreSQL.

If C2 is missing, `POST /chat` fails with "not available yet" **before** the provider is called, so no tokens are spent.

**Member screen:** `bmn-companion.js` + `bmn-companion.css` (loaded by `index.html`). Entry point: a pinned "AI Companion" row at the top of Messages. It shows honest states: not available yet (Companion off or not configured), signed out, can't reach the server. Browser tests: `node tests/t10_companion.js` (stand-in API; proves the screen, not a real AI provider) and `node tests/t11_nav_back.js`.

---

## Update C3: server-side 18+ eligibility and the Groq connectivity test

**Nothing here is applied, deployed or switched on.** `COMPANION_ENABLED` stays off and no Render variable changes.

### Who may use the Companion
Only members the **BMN owner** has marked *verified 18+*. There is no record by default, so everyone is denied until verified. The check:
- runs on the server for **every** member route (`chat`, `history`, `conversations`, delete, `profile` GET/PUT) and reads the database on each request, with no cache, so a revocation applies on the very next call;
- is made again after the provider answers and before the reply is saved, so a member revoked mid-answer gets nothing (their tokens stay counted);
- fails closed: if the record cannot be read the member is refused (503), never let through;
- never looks at the request body, query, headers or sign-in metadata. A client-sent `adult_confirmed`, `age` or `role` has no effect.
- `GET /status` still answers any signed-in member, but an unverified member sees only `{ enabled, eligible: false, owner }`.

It is separate from general BMN access: the rest of BMN works the same for everybody, minors included.

### What is stored (SQL `db/proposed/C3_companion_eligibility.sql`, proposed, not run)
`companion_eligibility`: one row per member with `status` (`verified`/`revoked`), `verified_at`, `verifier_ref` (a short note such as "owner reviewed, ref 14"), who decided, and when. `companion_eligibility_log`: an append-only record of each verify/revoke. **No date of birth, age, ID document or photo is stored.** Both tables are closed to members and the browser; only the Render API (service role) uses them, through functions that re-check the owner in SQL. Undo: `C3_companion_eligibility.down.sql`. Run order: C1, C2, C3.

### Who can verify or revoke
Only a member whose role in `public.bmn_admins` is **owner**. Admins and moderators are deliberately excluded. Two ways:
1. Calling the owner routes below with the owner's signed-in session (there is no owner screen for this yet, so on a phone the SQL editor is the practical route).
2. In the Supabase SQL editor: `SELECT public.companion_set_eligibility('<owner uuid>', '<member uuid>', 'verify', 'short reference');` and `'revoke'` to withdraw. `SELECT * FROM public.companion_list_eligibility('<owner uuid>', 50);` lists decisions.

| Route (owner only, otherwise 403) | Purpose |
|---|---|
| `GET /api/companion/owner/eligibility` | Who is verified or revoked. |
| `POST /api/companion/owner/eligibility` | `{ action: "verify"\|"revoke", username \| user_id, reference }`. A username that matches nobody gives 404, more than one gives 409. |
| `POST /api/companion/owner/provider-test` | The Groq/provider connectivity test (below). |

### The provider connectivity test
`POST /api/companion/owner/provider-test`, owner only, never on startup, at most once every 10 seconds. It sends **one** tiny request (`max tokens 8`, temperature 0, no retry, 15 s limit) with a fixed harmless prompt, and works even while `COMPANION_ENABLED` is off. It creates no conversation, writes nothing, and charges nobody's allowance. It returns only: `ok`, `category`, HTTP `status`, `latency_ms`, plus provider, model, host and which token field was used. The API key, the prompt and the reply text are never returned or logged. Categories: `ok`, `not_configured` (lists missing variable **names**), `bad_config`, `auth_rejected`, `rate_limited`, `model_or_url_not_found`, `request_rejected`, `provider_error`, `timeout`, `network`, `unexpected_response`. The tests prove this against a local stand-in for the Groq endpoint, **not** against Groq itself; the first real run is the owner's.

### Groq notes (checked against Groq's current API docs)
Endpoint `https://api.groq.com/openai/v1/chat/completions`, Bearer auth, OpenAI-style body and `usage` fields: compatible with the `openai-compatible` adapter. Groq lists `max_completion_tokens` as current and `max_tokens` as deprecated; we keep `max_tokens` until you decide, and `AI_MAX_TOKENS_PARAM=max_completion_tokens` switches it. Model and provider settings were not changed. Whether your configured model name is valid is unknown until the provider test is run.

### Before the Companion can be turned on
1. Review and apply C1, C2, C3 in order (Supabase SQL editor); confirm your own account is `owner` in `bmn_admins`.
2. Verify yourself and the first members (SQL above), recording a reference for each.
3. Deploy this code (Render and Vercel).
4. With `COMPANION_ENABLED` still off, run the provider test and read the category.
5. Only then set `COMPANION_ENABLED=true`. Turning it off again instantly stops everyone.
6. Still open: the provider's data-retention and pricing terms, a fallback provider (none exists), and a real-device check on iPhone Safari and Android.
