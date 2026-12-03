# Provider architecture, compatibility and security (2026-10-30)

## Pipeline

`Settings → Models` → IPC (`providers:*`, zod-validated) → provider record + **secret store**
(OS-encrypted; the renderer only ever sees `configured`/`verification`, never the key) →
adapter (`packages/providers`) → `fetch` with `Authorization: Bearer` → SSE parser → stream
events → chat service → transcript.

- **Adapters:** `openai-compatible.ts` (openai, openrouter, groq, mistral, deepseek, **local**,
  ollama, **custom endpoint**), `anthropic.ts`, `google-gemini.ts`. Local/custom require a
  `baseUrl`; `local` and `ollama` may omit a key.
- **Verification** is a real call: `GET /v1/models` (discovery) and a generation check
  (`providers.verifyModel`) whose result is stored as `verification.modelId`. The chat offers a
  provider only when `enabled && configured && verification.modelId === defaultModel` —
  configured, verified and available are three distinct states in the UI.
- **Streaming:** `streamChat` sends `stream: true`, parses `data:` frames, yields
  `text_delta` / `tool_call_delta` / `usage` / `finish`. `[DONE]` → `finish: done`; a stream that
  ends without it → `finish: eof` (never a hang).
- **Retries:** 429 and 5xx retried up to 3 times, honouring `Retry-After`; other statuses fail
  immediately.
- **Cancellation:** the chat service owns a turn-level `AbortController` and a
  `CHAT_TIMEOUT_MS` deadline; Stop aborts the request. The adapter maps both to `ABORTED`.
- **Errors:** `describeAdapterError` renders a fixed, safe sentence per kind — auth, rate limit,
  network, malformed stream, invalid response, configuration, aborted, and HTTP 400/402/404/other.
  It never quotes a response body (providers sometimes echo the request) or a header.
- **Model names:** `parseOpenAiModels` now keeps the provider's `name` when present, so pickers
  show labels instead of raw ids.

## Compatibility matrix (from code, not assumption)

| Kind | Base URL | Auth | Streaming | Model list | Live-proven here |
|---|---|---|---|---|---|
| openai | default `api.openai.com/v1` | Bearer | yes | yes | **no** (needs key) |
| openrouter / groq / mistral / deepseek | their defaults | Bearer | yes | yes | **no** |
| anthropic | Anthropic API | x-api-key | yes | yes | **no** |
| google-gemini | Gemini API | query key | yes | yes | **no** |
| ollama | `127.0.0.1:11434/v1` | optional | yes | yes | **no** (not installed) |
| local / custom | required | Bearer if supplied | yes | yes | **yes**, against a loopback fixture |

## Security

- Keys live only in the OS-backed secret store (`secretStore.set(createSecretReference(ref))`);
  the database stores a reference, and no schema the renderer parses contains a key.
- There is no code path that writes a key to a config file, log, or error message; the redaction
  gate (103 shipped files, 4 canaries) passes on the final tree.
- Provider error messages are constructed, not copied — a fixture proves a key echoed in a 401
  body does not reach the user or a log (`openai-compatible.server.test.ts`).
- Trust gates, path confinement and IPC validation are untouched by this work.

## What is verified and what is not

- **Verified with real process evidence:** the client half of the hosted pipeline — request
  construction, auth header, model propagation, multi-chunk SSE, unicode/multiline, usage,
  finish/eof, 400/401/403/404/429/500 mapping, retry-then-succeed, malformed stream, empty
  stream, abort mid-stream, unreachable host, safe messages — over a real socket to a scripted
  server (`packages/providers/src/openai-compatible.server.test.ts`, 11 tests), plus the
  app-level journeys (`agent-response.spec.ts`) that register and verify a provider through the
  product and stream a reply into the transcript.
- **Not verified:** a hosted endpoint. No credential exists in this environment; every hosted row
  above is marked "no" rather than implied.

## Re-verification (2026-10-30, Milestone 43)

- `packages/providers` suite: **9 files / 123 tests pass**, including the 11 tests that talk
  to a real loopback HTTP server (`openai-compatible.server.test.ts`) and the streaming,
  abort, retry and redaction cases. `describeAdapterError` still maps every failure kind to
  a fixed safe sentence.
- The application-level chain was re-run earlier with `agent-response.spec.ts` (scripted
  loopback provider registered and verified through the product; streamed reply, tables,
  Stop). That evidence stands.
- **Live hosted call: still BLOCKED.** This repository's `.env` contains only
  `MAIN_VITE_SUPABASE_URL`, `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY` and
  `MAIN_VITE_AUTH_SITE_URL` — no AI provider credential. Nothing hosted was called and no
  hosted row above may be read as verified.
- To close it: add a key in the app's own provider settings (never in chat), run the
  verification the UI already performs, send one short prompt, and record the provider,
  model, latency and returned usage. That is the only remaining step.
