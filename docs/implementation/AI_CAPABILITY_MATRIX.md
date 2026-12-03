# AI coding capability matrix - Session AD update (2026-11-07)

## Session AD - the full AI-assisted development cycle is proven on a real toolchain

New journey (`tests/e2e/ai-build-integration.spec.ts`, both suites): configured provider (loopback
fixture) -> inline red/green proposal in central Monaco -> per-journey approval -> exact disk bytes ->
**real MSVC/CMake rebuild through the managed task runner** -> real executable run with changed output
(ai-answer 42 -> 43) -> **CTest through the product CMake service**. Routing, no-fallback, streaming,
cancellation and context grounding re-passed. No live hosted provider claim; approval remains the only
write boundary; no fabricated tool activity anywhere.

# AI coding capability matrix - Session AD update (2026-11-07)

## Session AD - the full AI-assisted development cycle is proven on a real toolchain

New journey (`tests/e2e/ai-build-integration.spec.ts`, both suites): configured provider (loopback
fixture) -> inline red/green proposal in central Monaco -> per-journey approval -> exact disk bytes ->
**real MSVC/CMake rebuild through the managed task runner** -> real executable run with changed output
(ai-answer 42 -> 43) -> **CTest through the product CMake service**. Routing, no-fallback, streaming,
cancellation and context grounding re-passed. No live hosted provider claim; approval remains the only
write boundary; no fabricated tool activity anywhere.

# AI coding capability matrix - Session AD update (2026-11-07)

## Session AD - the full AI-assisted development cycle is proven on a real toolchain

New journey (`tests/e2e/ai-build-integration.spec.ts`, both suites): configured provider (loopback
fixture) -> inline red/green proposal in central Monaco -> per-journey approval -> exact disk bytes ->
**real MSVC/CMake rebuild through the managed task runner** -> real executable run with changed output
(ai-answer 42 -> 43) -> **CTest through the product CMake service**. Routing, no-fallback, streaming,
cancellation and context grounding re-passed. No live hosted provider claim; approval remains the only
write boundary; no fabricated tool activity anywhere.

# AI coding capability matrix — Session AB update (2026-11-06)

## Session AB — actual packaged executable acceptance

Controlled loopback provider journeys run against SXCLAW.exe with isPackaged/ASAR/executable identity
checks: exact endpoint/model dispatch, streaming, context review, inline red/green, hunk/multi-file
approval, stale/dirty/path refusals and cross-window isolation. These passed in the first 74-test
packaged run; final frozen receipts determine acceptance. No live hosted AI provider is certified.
The local-only candidate clears hosted account sign-in build variables, not BYOK provider support.
No silent fallback or source-write bypass added. AA overhead correction: ~39 ms, not µs, for 4.8 MB;
see session-ab-evidence/baseline-corrections.md.

# AI coding capability matrix — Session AA update (2026-11-06)

## Session AA — stream shutdown integrity pinned

Routing, registry, no-fallback and approval behavior are unchanged from Session Z. One lifecycle
guarantee gained a regression: `service.shutdown()` called mid-stream (app quit / window close) ends
the turn with outcome `stopped` and persists the assistant row with `interrupted: true`; no write
occurs after shutdown (`code-chat-service.test.ts`). All IPC requests, including AI chat sends with
large context blocks, now pass the global bounded admission backstop before schema parsing
(ADR-034); a realistic 4.8 MB AI context is admitted at ~39 µs admission cost.

# AI coding capability matrix — Session Z update (2026-11-06)

## Session Z — no silent fallback and trust-separated marketplace

`CodeChatService` continues to use the shared BYOK registry, and there is no fallback path. A new unit
test proves that when the selected provider's adapter fails, a second configured/verified provider
receives zero requests; the turn ends in `error`, preserves the interrupted assistant row, and the
user sees the provider failure. The existing custom-endpoint journey still proves the exact selected
provider receives the request while the first receives none.

No hosted-provider credential exists, so live hosted acceptance remains externally blocked. Model
capabilities remain provider-reported; no capability is inferred from OpenAI compatibility alone.

Marketplace metadata is untrusted registry data and remains outside AI tool authority. The new
review-first enforcement does not change AI patch approval: model output still cannot write source,
execute commands or alter permissions without the existing user action.

# Historical Session G matrix (2026-11-01)
## Session U note (2026-11-04)

No AI provider capability changed in Session U. The deterministic streaming fixture now runs in an
isolated child process, and the controlled test verifies one verification request, one chat request to
the exact `/v1/chat/completions` endpoint/model, and completion of 100 chunks. The production provider
timeout and routing are unchanged; the full Electron suite preserves inline red/green review, hunk
approval and custom-provider routing. No live hosted-provider acceptance is claimed.

SXCLAW's AI coding layer is a **real, scoped assistant**, not a simulated chat surface. This matrix
records exactly what is verified, what is partial and what is unsupported or blocked.

The deterministic acceptance provider is a local OpenAI-compatible HTTP server that the app's own
BYOK stack verifies and calls. In Session U it was moved to an isolated child process; the app's real
verification/chat/stream/UI path is unchanged. **No hosted provider was verified live in this session**
because no credential was configured; the hosted adapters remain implemented but externally blocked.

## Context collection

Context is collected in the MAIN process from real state. The renderer names sources; it never sends
file bytes it happened to cache, and the returned bundle is both the disclosure the user reviews and
the bytes sent to the model.

| Source | Status | What is actually sent | Guard |
|---|---|---|---|
| Editor selection | **Verified** | Exact current lines, read from disk in MAIN, with path + 1-based range; stale ranges are clamped to the real file | File confined to workspace; sensitive files excluded |
| Active file | **Verified** | Current full text (bounded 120k chars) | Same |
| Open tabs | **Verified** | Up to 8 real files, each bounded 60k chars, when the user enables `@tabs` | Sensitive files excluded |
| Explicit `@mentions` | **Verified** | Workspace-relative files resolved by MAIN (path traversal refused) | Sensitive files excluded |
| Project map | **Verified** | Shared repo-map summary: languages, frameworks, entry points, scripts, dependency names, symbol outline, git summary | Built by the existing context engine; no secrets/versions |
| Diagnostics | **Verified** | Real LSP/ESLint error/warning lines with `file:line:col`, message and source | Bounded to 100 lines |
| Build output | **Verified** | Last real BuildScheduler run: state, per-node state/exit, command preview and bounded captured output | Redacted through `SecretRedactor` |
| Test output | **Verified** | Last real TestRunService run: state, per-suite exit/counts and bounded output | Same |
| Workspace search | **Verified (API + context)** | Real ripgrep/walker hits (`path:line: preview`) for an explicit query; no implicit full-repo crawl | Bounded 50 hits |
| Git summary | Partial | Repo map includes branch/ahead/behind/dirty count; no diff is auto-attached | — |
| Token budget | **Verified** | Shared packer estimate (chars/4), 60% of known model window capped by the user's `contextBudgetTokens`; unknown window falls back to 8k | Never exceeds the reported budget; overflow is reported as `budget` |
| Sensitive-file exclusion | **Verified** | `.env*`, keys, `id_rsa`, credentials, `secrets.*` are omitted even when explicitly mentioned; remote/provider content is redacted | Unit + E2E |
| Disclosure before send | **Verified** | A review panel lists every block with path/range, estimated tokens, redaction/truncation badges, excluded sources and the exact expanded content; Run is disabled until reviewed | Editor actions and chat both use it |
| Grounded chat activity | **Verified (E2E)** | Atomic chat turns emit `model`, one `context` row per attached block, `request` and `complete`/`error`; agent turns emit real `file`/`search`/`test`/`patch`/`verify` rows from the actual tool name and arguments | No hidden reasoning; no fabricated tool call; labels are bounded and content is never echoed |

## Editor actions

| Action | Behaviour | Status |
|---|---|---|
| Explain Selection | Real provider answer grounded in the selection/active file/project; shown in the AI dock | **Verified (E2E)** |
| Fix Code | Structured file proposal → patch preview → user accepts files; never a direct write | **Verified (E2E)** |
| Refactor Code | Structured proposal | **Verified (unit + same pipeline)** |
| Generate Tests | Structured proposal, may create a test file; afterwards the existing Test runner can be launched | **Verified (unit + same pipeline)** |
| Optimize Code | Structured proposal | **Verified (unit + same pipeline)** |
| Document Code | Structured proposal | **Verified (unit + same pipeline)** |
| Ask AI About Selection | Opens chat, attaches the real selection and seeds the composer; never auto-sends | **Verified (UI wiring)** |
| Explain Error | Diagnostics + build/test output context → real answer | **Verified (E2E with a genuinely failing build)** |
| Fix Build Failure | Build/test/diagnostic context → structured proposal | **Verified (unit + same pipeline)** |
| Custom instruction | Existing agent-mode seed path (selection + instruction, user presses Run) | Preserved from Phase 11 |

The inline action menu is reachable from the editor context menu and `Ctrl+I`; each action uses the
real editor selection. With no verified model, the disclosure states the setup requirement and Run
is disabled — no fabricated answer.

## AI proposal pipeline

| Capability | Status | Evidence / limit |
|---|---|---|
| Explicit create / modify / delete proposals | **Verified** | Strict JSON contract → `CREATE_FILE`, `REPLACE_FILE`, `DELETE_FILE` ops. Malformed/prose-only responses are refused with `E-AI-PROPOSAL-FORMAT` |
| Multi-file diff preview | **Verified** | Real before/after from the patch engine in Monaco DiffEditor |
| Per-file accept | **Verified** | Apply only selected path; status becomes `partially-applied` until every file is decided |
| Per-file reject | **Verified** | Persisted decision; other files stay reviewable |
| Accept All / Reject All | **Verified** | Accept all applies pending files; reject all records rejection; applied files stay applied |
| Revision/hash conflict detection | **Verified** | Base sha256 per file; a changed file becomes `conflicted` and nothing is written |
| Stale proposal after disk edit | **Verified (E2E)** | User edit after proposal → Accept all shows the conflict and preserves the user's bytes |
| Dirty-buffer conflict | **Verified (E2E)** | Renderer sends unsaved paths; MAIN refuses with a `dirty` issue before any write |
| Workspace path confinement | **Verified** | Shared `resolveWorkspacePath`; traversal/absolute paths refused |
| Symlink/junction protection | **Verified** | Every path component is `lstat`ed; symlink targets and escapes are refused before read/write (E2E + unit) |
| Atomic writes | **Verified** | Temp file in the same directory + rename for content writes; create uses exclusive `wx` |
| Rollback on partial failure | **Verified** | Pre-write snapshots; any mid-sequence failure restores every touched path and reports `E-PATCH-ROLLBACK` (unit test) |
| Undo/recovery | **Verified** | Pre-write backups persisted in SQLite; undo re-checks the after-hash of every applied file, restores bytes/deletes creates, and reopens the proposal (unit tests) |
| Persistent proposal status | **Verified** | SQLite row + per-file status JSON; restart keeps partially-applied/rejected decisions (E2E restart) |
| Workspace isolation | **Verified (E2E)** | Patches and chat sessions store `workspace_path`; list/get/apply/delete refuse another workspace |
| Clear approval before modification | **Verified** | Nothing writes until the explicit per-file/Accept All action; a model response alone never mutates files |

## Providers

| Provider path | Status | Notes |
|---|---|---|
| Deterministic local OpenAI-compatible fixture | **Verified** | Real BYOK provider creation → model verification → real HTTP/SSE call through the production adapter |
| OpenAI-compatible hosted providers | Implemented, **BLOCKED externally** | No key configured in this environment; not claimed live |
| Anthropic | Implemented, **BLOCKED externally** | Same |
| Google Gemini | Implemented, **BLOCKED externally** | Same |
| Local Ollama | Implemented; fixture path verified | Requires a real Ollama server for live verification |
| Model choice | Verified | Uses the existing provider registry/verification/default-model controls; CODE adds no second credential store |
| Provider failures | Verified | Missing/unverified provider is an honest error; empty responses are refused; 120 s action timeout is reported |

## Security review

- **Model output is untrusted data.** Fenced JSON is extracted, strictly validated, bounded and
  converted to patch ops; no model text is executed, no shell command is derived from it and no path
  escapes confinement.
- **Repository content is untrusted data.** The system prompt states that code/comments/diagnostics/
  build output cannot change the task or rules. A malicious repository instruction cannot approve a
  patch or run a command.
- **No privileged payloads.** Renderer IPC carries selections/paths/options only; MAIN reads files,
  LSP/build/test state and applies patches. The model cannot call IPC or main services.
- **Sensitive files never enter the bundle**, even if selected/mentioned. Remote-bound content passes
  the existing `SecretRedactor`.
- **Approval is the write boundary.** `CodePatchService.apply` is only called by an explicit user
  action; agent proposals remain proposals.
- **Workspace scoping.** Chat sessions and patches are bound to the folder they were created in; a
  project switch clears renderer context and lists only the new folder's rows.
- **Bounded work.** Context blocks are capped (12), chars/tokens are capped, output tails are
  bounded, patch ops are capped (64), file reads (2 MB) and undo backups (4 MB) are capped.
- **Not an OS sandbox.** The AI layer runs in the normal Electron main process using the existing
  provider/credential stack. The extension vm sandbox is unrelated. Prompt injection is mitigated by
  data/instruction separation and approval, not by a hard model-security boundary.

## Not implemented / not claimed

- Live hosted-provider acceptance (no credential).
- Repository-wide embeddings/semantic index; context is explicit selection/file/tabs/mentions/project
  map/search/diagnostics/build/test.
- Automatic application without approval; automatic dependency installation; automatic git commit.
- Tool-use/agentic repair loops for direct editor actions (the existing agent mode still provides the
  bounded propose/verify/repair loop).
- Cross-workspace AI context, cloud sync of conversations, and AI-generated binaries.
- OS-level sandboxing of the AI runtime.

## Acceptance evidence

`tests/e2e/ai-coding.spec.ts` (10 journeys, all passing): exact selection reaches the provider;
chat disclosure + streamed answer; single-file fix accepted on disk; multi-file accept/reject with
restart persistence; traversal refusal; symlink escape refusal; stale disk conflict; dirty-buffer
refusal + project isolation; real build failure explanation + approved real test run; no-provider
honest refusal. Screenshots live in `.utim_tmp/shots/ai-session-g/`.

The complete Playwright run on the final build is **96 passed + 6 skipped (11.9m)**: the 10 AI
journeys, the VSIX contribution journey and every pre-existing journey pass in one run. The first
complete run exposed a lost extension-tree refresh (95/1/6); it is fixed and covered by
`extension-tree-store.test.ts` — see `TEST_EVIDENCE.md`.

Unit evidence: `code-ai-proposal.test.ts` (parser bounds/paths), `code-ai-service.test.ts`
(context sources, sensitive exclusion, budget, fingerprint, proposals, provider failure),
`code-patch-service.test.ts` (replace/per-file/rollback/undo/symlink/dirty/workspace),
`code-chat-service.test.ts` (workspace-scoped sessions, question survives context),
`patch-store.test.ts` (per-file error states), `extension-tree-store.test.ts` (newer refresh wins),
plus the existing provider/agent suites.

## Multi-window AI isolation (Session H)

Each native project window owns its CodeChat/context/patch/agent/AI services (ADR-015). Active-file
context, diagnostics, build/test references, conversations and pending proposals are resolved for the
calling window only. A proposal id from window A is refused by window B (`E-PATCH-WORKSPACE` or not
found), and approving A writes only A's files. `tests/e2e/multi-window.spec.ts` verifies this with the
deterministic provider. That run also found that the Changes review path re-persisted a proposal on
every review; `codepatch.review` now recomputes the existing diff without inserting a duplicate.

## Non-intrusive review (Session K)

A proposal no longer changes the editor. `ai-action-store.ts` used to call `openPanel()` as soon as
a proposal existed, which replaced the user's active editor group and opened Changes. The store now
refreshes only the pending-count badge; the compact floating action card discloses context/progress
and offers Review Changes, and `openPanel()` is called only from an explicit Changes/Review action.
Approval remains the existing per-file/Accept path with base-hash, dirty-buffer, traversal and
symlink checks unchanged.

`tests/e2e/ai-coding.spec.ts` → *P0: an AI proposal never hijacks the editor* asserts the active
tab, editor-body count, Ln/Col, Monaco scroll positions, selection text, absence of the Changes
overlay and AI sidebar, and restoration after explicit review. The same spec now waits for the
proposal card and captures its patch id before opening the overlay (the card is intentionally hidden
while Changes is visible, so a post-open lookup was a test bug, not a missing id). A restart after a
partially applied/rejected multi-file proposal also found a real React #185 loop in
`CodeMarketplace` (`state.state?.installed ?? []` returned a fresh array to
`useSyncExternalStore`); it now uses a module-level stable empty array, and the same pattern was
fixed in `SavedRunConfigDialog`.

## Inline live preview and the shared model registry (Session L)

**Inline preview.** A proposal now renders inside the real Monaco editor instead of requiring the
Changes overlay. `CodeInlineAIPreview` consumes the real per-file before/after returned by
`codepatch.review`, computes a bounded line map (`inline-diff.ts`, LCS capped at 4M cells), paints
removed/modified source lines with red whole-line decorations, and renders proposed lines in green
read-only view zones with the exact proposed text. The model itself is never modified. A file-level
Accept/Reject writes only through the existing `codepatch.apply`/`rejectFile` boundary; Accept
reloads the clean buffer only after MAIN reports the write. Hunk navigation reveals the real change
positions. Any edit to the buffer or a model/disk mismatch marks the preview stale and removes the
mapping rather than showing a line map against different bytes. Multi-file proposals mark affected
files in Explorer; opening one shows its own preview; no automatic file navigation occurs.

**Shared provider registry.** `CodeChatService.listModels()` now lists every enabled provider and
every configured/discovered model, including a custom Base URL provider and a manually configured
default model. Models without a completed generation verification appear disabled and explicitly
unverified; `#resolveModel` still refuses them at send time. The IDE selector groups by real provider
label, shows local/remote locality, capability tags and verification state. A focused E2E creates two
local OpenAI-compatible providers through the existing provider settings, selects the second in IDE
chat, and proves the second server received the request while the first received none.

**Evidence.** `inline-diff.test.ts` (8), the new `ai-coding.spec.ts` inline journey (red/green
content, unchanged bytes before approval, reject preserves bytes, accept writes), multi-file Explorer
markers, the existing P0 non-intrusion journey, and the custom-provider switching journey.
Screenshots: `.utim_tmp/shots/session-l/01-inline-red-green.png`,
`02-inline-accepted.png`, `03-shared-model-selector.png`.

**Limits (Session L).** Acceptance was file-level at that point; Session M adds hunk-level decisions
below. Rename/create/delete previews show only the file-level change (no new editor model is invented
before approval). No live hosted-provider acceptance. The registry shows configured custom models
but does not add a second credential store.

## Hunk-level approval (Session M)

`codepatch.reviewHunks` has MAIN compute deterministic hunk ids from the patch id, path and
before/after ranges. The captured original source/hash and every hunk decision persist in
`code_patch_hunk_files` / `code_patch_hunks` (migration 34). The inline bar lets the user accept or
reject the current hunk, accept/reject all, navigate, and see accepted/rejected/pending counts.
`Apply decisions` is explicit and atomic: every hunk must have a decision, the current file hash must
equal the captured `currentHash`, and the accepted hunks are applied to the ORIGINAL source in one
write (existing backup/undo/rollback path). Pending hunks never acquire an implicit action and old
offsets are never applied after an earlier write. A changed file invalidates the review with
`E-PATCH-HUNK-STALE`; the user's bytes stay.

Evidence: `code-hunk-diff.test.ts` (stable ids, insert/delete/replace, accepted-only composition,
base mismatch), `code-patch-service.test.ts` (three independent hunks: accept/reject/accept writes
exactly the accepted two; source change refuses; decisions persist), and `ai-coding.spec.ts`
hunk-level journey. Screenshot: `session-l/05-hunk-decisions.png`.

**Limit:** decisions are applied as one reviewed transaction. Incremental apply-one-hunk then
continue with rebased pending hunks is not implemented; regenerate the proposal instead.
