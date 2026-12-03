# Session AA — security audit

**2026-11-06 · Production-hardening audit of the Electron trust boundaries. Scope: main/renderer/shared
security surface as it exists in this repository. No exploit development, no live third-party service
attack, no credential handling beyond existing fixtures.**

Final gate receipt: `session-aa-evidence/final-gates.json` · Focused evidence:
`session-aa-evidence/focused-acceptance.json`

## A. Audit scope and method

Static code review plus focused runtime verification of the boundaries a compromised renderer,
compromised webview, hostile model output, or hostile extension package would have to cross:

1. IPC admission (renderer → main), 2. window/sender scoping, 3. workspace trust and path
confinement, 4. extension host lifecycle, sandboxing and permissions, 5. marketplace install path,
6. AI provider routing and streaming shutdown, 7. source-write approval boundary, 8. secret storage
and redaction, 9. webview isolation, 10. multi-window isolation.

Method constraints honored: read-only verification first; targeted fixes instead of architectural
rewrites; no assertion weakening, no baseline reapproval, no calibration manipulation anywhere in the
session.

## B. Findings and dispositions

### AA-SEC-01 (P0, fixed): unbounded structured IPC arguments admitted before schema parsing

**Location:** `apps/desktop/src/main/index.ts` global `ipcMain.handle` wrapper.

**Finding:** every IPC channel funnels through the sender-scoped wrapper, but the raw `args` array was
passed to schema parsing with no size or shape bound. Preload allowlisting constrains *which* channels
a renderer can call, not *how much* data it can push. A compromised or simply buggy renderer (or a
compromised webview) could force the main process to allocate arbitrarily large structured objects
before zod rejected them — a main-process memory-exhaustion / hang vector that takes the whole app
down, all windows included.

**Fix:** new `apps/desktop/src/main/ipc-payload.ts` — a single cheap, channel-independent admission
backstop invoked first in the global wrapper, before sender resolution and schema parsing:

- conservative byte estimate (UTF-8-ish string sizing; non-BMP counted as 4 bytes), default limit
  32 MB;
- structural caps: depth 24, 100,000 nodes — pathological nesting rejected instead of recursed;
- functions, `ArrayBuffer` and typed-array views rejected outright (never legitimately valid IPC
  arguments);
- invalid limits (0, NaN) rejected instead of silently admitting everything.

**Tests:** `ipc-payload.test.ts` — admits a realistic 4.8 MB AI context payload; rejects a 33 MB
string, a function, depth-30 nesting; rejects invalid limits.

**Measured cost:** `session-aa-evidence/ipc-admission-overhead.json` — 6.7 µs per typical small
request, 39.4 µs for a realistic 4.8 MB payload. No measurable regression.

**Explicitly not claimed:** this is a backstop, not a replacement for per-channel zod schemas, which
remain the real per-request validation layer.

### AA-SEC-02 (P1, regression added): extension host reactivation after deactivation

**Location:** `apps/desktop/src/main/extension-sandbox.ts` (verified, unchanged) +
`extension-sandbox.test.ts` (new regression).

**Finding:** install → update → rollback → uninstall all depend on stop/dispose leaving clean state so
a fresh activation of the same extension re-registers commands and re-opens channels. No test covered
the second activation, so a dispose bug (leaked command registration, stale host handle) would surface
only as user-visible breakage after update/rollback.

**Verified behavior, now pinned:** after a full activate → invoke → deactivate cycle, a fresh host
activates, reports exactly the contributed command set, and serves a new invocation
(`hello second`). The regression doubles as a guard for the Session Z uninstall-cleanup guarantee.

### AA-SEC-03 (P1, regression added): AI stream shutdown persists an interrupted assistant row

**Location:** `apps/desktop/src/main/code-chat-service.ts` (verified, unchanged) +
`code-chat-service.test.ts` (new regression).

**Finding:** app quit / window close mid-stream calls `service.shutdown()`. If an in-flight stream were
orphaned instead of terminated, the turn could hang in `streaming` state in persisted history or write
after shutdown. No test pinned this.

**Verified behavior, now pinned:** shutdown mid-stream ends the turn with outcome `stopped` and the
assistant row persisted with `interrupted: true`. No silent truncation, no post-shutdown writes.

## C. Boundaries audited and preserved without change

| Boundary | Verdict | Evidence retained from |
|---|---|---|
| Sender-derived window scope (`fromSender(event.sender)` → `runWithWindowScope`) | Preserved; unknown senders get no window scope and handlers enforce their own state requirement | `index.ts` wrapper unchanged apart from admission call |
| Per-channel zod schemas in preload/typed IPC | Preserved; admission backstop runs *before* parsing | Session AA wrapper diff |
| Extension review-first install (`E-EXT-REVIEW-REQUIRED`, sender-bound single-use review token) | Preserved | Session Z suite, re-run in AA final gates |
| Extension sandbox: one utility process per extension, max 4 LRU, permission-gated, scoped reads | Preserved | `extension-sandbox.test.ts` incl. new AA-SEC-02 |
| Webview: opaque origin, bounded, package-confined | Preserved | existing webview journeys in final suite |
| AI exact `providerId/modelId` routing, zero silent fallback | Preserved | Session Z no-fallback unit test re-run in AA gates |
| AI write boundary = explicit approval only (inline red/green, hunk approval, atomic writes) | Preserved | 4/4 focused AI source journeys + full inline/hunk journeys |
| Model output / repo / marketplace content = untrusted context | Preserved | prompt-injection and provenance journeys |
| Credentials in safeStorage-backed store; never crossing windows | Preserved | credential/redaction journeys |
| Multi-window owner-scoped events and per-window services | Preserved | multi-window focused E2E + full suite |

## D. Residual risk (honest)

- **No cryptographic extension signature verification** (Session Z limitation, unchanged): Open VSX
  signature/public-key assets are still not treated as publisher identity. Review-first limits but does
  not eliminate supply-chain risk from a reviewed-then-malicious package.
- **Admission estimator is heuristic sizing**, not a memory guarantee: a payload under the byte/node
  caps can still allocate a few tens of MB before schema parsing. Caps chosen so worst-case bounded
  allocation is survivable, not zero.
- **No fuzzing**: IPC admission, VSIX extraction and patch engine were reviewed and regression-tested,
  not fuzzed.
- **Renderer compromise assumption**: the threat model assumes preload allowlist + contextIsolation
  hold; a renderer-side XSS that reaches an allowlisted channel is contained by schemas, window scope,
  approval boundaries and now admission caps — but containment is not prevention.
- **No live hosted-provider or real marketplace package acceptance** in this session; no credentials
  were configured and no package was downloaded or installed.

## E. Repository safety during the audit

Read-only baseline recheck recorded in `session-aa-evidence/git-source-baseline.json` (unborn HEAD,
zero refs, zero tracked/staged, 32-byte index, no lock, all 1,472 Session Z source hashes unchanged,
26.45 GiB free) before any Session AA edit. No Git maintenance, staging, commit, push, install,
license acceptance or PATH change occurred at any point.
