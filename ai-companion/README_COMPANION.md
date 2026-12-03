# BMN AI Companion: engine (Phase 2)

**Status:** provider adapters are implemented for OpenAI, Anthropic, Gemini and Groq. The Companion remains switched **off** until the owner configures Render secrets, reviews/applies the proposed database migrations, and explicitly enables it. The new Gemini/Groq adapters have automated stand-in tests but have **not yet been verified against live provider accounts**.

Everything here runs on the Render API (`server.js` mounts it at `/api/companion`). It is separate from human messaging (`messages`) and from Platform Intelligence.

## What it does

`POST /api/companion/chat` takes a member's message, builds a prompt (fixed rules + the member's persona + recent conversation), asks the configured AI provider for a reply, saves both messages, counts the usage, and returns the reply. Replies are returned with `"ai": true` so the app can always label them as AI.

## Environment variables (set on Render → your service → Environment)

Names only. Never put a value in GitHub, in chat, or in front-end code.

| Name | Required | Default | Meaning |
|---|---|---|---|
| `COMPANION_ENABLED` | to turn on | off | Master switch. Must be exactly `true`. Delete it or set `false` to turn the Companion off instantly. |
| `AI_PROVIDER` | yes | none | `openai`, `anthropic`, `openai-compatible`, `gemini`, `groq`, `cloudflare`, `openrouter`, or `ollama`. |
| `AI_MODEL` | yes | none | The primary model name. Fallback models use `AI_GEMINI_MODEL`, `AI_GROQ_MODEL`, `AI_CLOUDFLARE_MODEL`, `AI_OPENROUTER_MODEL`, or `AI_OLLAMA_MODEL`. |
| `AI_FALLBACK_ORDER` | no | empty | Ordered comma-separated fallback providers. No fallback provider is called unless explicitly listed and fully configured. This is the owner-controlled cost/usage allowlist. |
| `AI_API_KEY` | yes (fallback) | none | Generic provider key. Server-side only. Prefer the provider-specific key below when configuring multiple credentials. |
| `AI_GEMINI_API_KEY` | for Gemini | none | Gemini key; takes precedence over `AI_API_KEY` when `AI_PROVIDER=gemini`. |
| `AI_GROQ_API_KEY` | for Groq | none | Groq key; takes precedence over the legacy generic key. `GROQ_API_KEY` is also accepted. For older BMN setups, `AI_API_KEY` is reused for Groq only when `AI_BASE_URL` is exactly Groq's OpenAI-compatible endpoint. |
| `AI_CLOUDFLARE_API_KEY` | for Cloudflare | none | Cloudflare API token with Workers AI access. |
| `AI_CLOUDFLARE_ACCOUNT_ID` | for Cloudflare | none | Cloudflare account ID; used to build the Workers AI endpoint. |
| `AI_OPENROUTER_API_KEY` | for OpenRouter | none | OpenRouter key; model names use provider/model slugs. |
| `AI_OLLAMA_API_KEY` | for hosted Ollama | none | Optional for a self-hosted endpoint; required for Ollama Cloud. |
| `AI_BASE_URL` | for custom endpoints | provider default | Must start with `https://`; required for `openai-compatible` and `ollama`. Cloudflare builds its default from the account ID; Groq and OpenRouter have defaults. |
| `AI_ALLOW_INSECURE_URL` | no | false | Explicit development-only opt-in for an HTTP Ollama endpoint. Do not enable for production. |
| `AI_TEMPERATURE` | no | provider default | 0 to 2 (Anthropic caps at 1). Leave unset unless you want to tune style. |
| `AI_TIMEOUT_MS` | no | 25000 | Total time allowed per reply, including one retry. 3000 to 60000. |
| `AI_MAX_OUTPUT_TOKENS` | no | 600 | Longest reply. 50 to 4000. |
| `AI_CONTEXT_TOKENS` | no | 3000 | How much recent conversation is sent with each message. 500 to 32000. |
| `AI_DAILY_TOKEN_LIMIT` | no | 50000 | Tokens per member per UTC day. |
| `COMPANION_DAILY_REQUESTS` | no | 200 | Chat requests per member per UTC day. |
| `COMPANION_RATE_PER_MIN` | no | 12 | Messages per member per minute. |
| `COMPANION_MAX_INPUT_CHARS` | no | 4000 | Longest message a member can send. |
| `COMPANION_ROMANTIC_ENABLED` | no | off | Must be `true` before any "girlfriend-style / boyfriend-style" persona is honoured. Even then it also needs the member's 18+ confirmation. Leave off until you have decided how age is confirmed (see below). |

Already used by the existing API and reused here: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`. No new Vercel variables are needed.

The provider's **current** data-retention, training and pricing terms have not been reviewed. Review them before choosing a provider and before enabling this for members.

## API

All routes need the member's Supabase access token (`Authorization: Bearer <token>`), the same as the other protected routes. The member id always comes from that verified token, never from the request.

| Route | Purpose |
|---|---|
| `GET /api/companion/status` | `{ enabled, configured, limits, usage }`. No provider, model, key or setup details. |
| `GET /api/companion/history?limit=30&before=<ISO time>` | The member's own messages, oldest first, `has_more`. |
| `POST /api/companion/chat` | Body: `{ "message": "...", "persona": { ... } }` → `{ message, user_message, truncated, usage, ai: true }`. |

`persona` (all optional, all validated and length-capped; this is temporary until Phase 3 stores it): `companion_name`, `user_name`, `relationship` (`everyday_companion`, `best_friend`, `close_friend`, `girlfriend_style`, `boyfriend_style`, `study_partner`, `personal_assistant`, `creative_partner`, `professional_adviser`), `traits` (up to 4 of `funny`, `intelligent`, `calm`, `romantic`, `supportive`, `sarcastic`, `energetic`, `professional`), `playfulness` 0–3, `affection` 0–3, `language`, `custom_notes` (300 characters), `adult_confirmed`.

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
  providers/registry.js        provider interface, retry/timeout wrapper, shared HTTP helper
  providers/openai-compatible.js   shared adapter for OpenAI, Groq, Cloudflare, OpenRouter and Ollama
  providers/anthropic.js           native Anthropic Messages adapter
  providers/gemini.js              native Google Gemini generateContent adapter
  providers/mock.js   TEST ONLY; cannot be selected through environment variables
  usage.js            per-member rate limiter and daily usage service
  store.js            Supabase store (production) and in-memory store (tests only)
  conversation.js     one chat turn, end to end
  router.js           HTTP routes
  test/companion.test.js
  test/providers.multi.test.js
ai-companion/db/
  proposed/C1_companion_engine.sql        NOT RUN. Two tables + one function.
  proposed/C1_companion_engine.down.sql   undo (deletes Companion chat history)
  tests/c1_tests.sql, tests/run_c1_tests.sh   throwaway-Postgres tests for C1
```

The active backend provider is selected with `AI_PROVIDER` and `AI_MODEL`. Provider-specific keys can coexist in Render; the selected provider's key is used, falling back to `AI_API_KEY` for older configurations. A legacy `openai-compatible` primary already pointed at Groq is recognised as the same upstream, so Groq is not redundantly added as its own fallback. Ollama requires a reachable HTTPS endpoint from Render; a model running only on a private laptop is not reachable by the cloud service. Puter.js is intentionally separate: it runs in the member's browser, requires that member's Puter authorization, and uses their own Puter account/usage. It is not a BMN-owned server credential and is never silently invoked. Automatic fallback follows only the explicit `AI_FALLBACK_ORDER`; it is empty by default. Auth, rate-limit and provider-unavailable responses may fall through to the next configured provider. Network errors and timeouts do not fail over because the upstream may already have accepted the request. A successful reply is persisted once, with the actual provider/model recorded in its message metadata. Puter.js remains a separate member-authorized browser-side helper and is not part of server fallback.

## Database (not applied)

`ai-companion/db/proposed/C1_companion_engine.sql` creates `companion_messages` and `companion_usage` and the function `companion_usage_add`. It changes no existing object. Members can read only their own rows and cannot write at all; only the Render API writes. Until it is applied (and the Companion is enabled), the routes answer "not available yet". It must be reviewed and approved before it is run.

## Privacy and security notes

- Companion tables are separate from `messages`. Platform Intelligence scans only `posts`, `comments`, `content_reports`, `profiles` and `messages`; it has no reference to the Companion and the Companion has none to it (checked by a test).
- The provider key is read only in `config.js`, only from the server environment, and is never returned, logged, or sent to the browser.
- Message text is never written to logs. Provider error bodies are not forwarded (they can echo the request).
- Conversations are **not** end-to-end encrypted: the server and the AI provider must read the text to reply. Chat text is stored readable in your Supabase database (encrypted at rest by the platform).
- The prompt tells the companion it is an AI, forbids manipulative retention tactics, sexual content, and fake searching or memories. This is guidance to a model, not a guarantee; real-model behaviour has not been tested.
- Partner-style personas need `COMPANION_ROMANTIC_ENABLED=true` **and** `adult_confirmed`. Right now `adult_confirmed` comes from the app, so it is not a real age check. A proper confirmation is a decision still open.
- Per-member rate limits are in memory (per server instance). Daily limits are in the database and shared.

## Tests

```
node --test ai-companion/server/test/companion.test.js      # 47 tests, no network, no database, no provider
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
