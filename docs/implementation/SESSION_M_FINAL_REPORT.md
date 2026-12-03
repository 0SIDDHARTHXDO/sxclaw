# Session M — final report (2026-11-03)

## Verdict

**Session M — Partially Complete.**

Scoped extension secrets/state, a real local authentication provider, bounded `.vscode` process
tasks and Node launch configurations, and hunk-level AI decisions are implemented and verified. No
external OAuth/OIDC provider is claimed, and shell/dependency tasks, non-Node launch mappings,
incremental hunk rebasing and formal accessibility/performance certification remain open.

Nothing was committed, pushed, signed, released or deployed, and no dependencies were installed.

## Implemented and verified

### Extension SecretStorage and context state

- `context.secrets.get/store/delete/onDidChange` backed by the existing encrypted-file secret store.
  References are hashed from extension id + key; SQLite stores only an index for uninstall cleanup.
  Values are capped at 64 KB and never enter renderer state or logs.
- `globalState` and `workspaceState` implement `get/update/keys` with JSON values capped at 64 KB and
  500 keys per scope. Storage is keyed by extension + `global|workspace` + workspace id, so a
  workspace row cannot become global state.
- Host activation receives only its own snapshot; writes cross typed parent RPC. A host restart
  reloads state. Two real project windows see different `workspaceState` and a shared `globalState`.
- Uninstall removes extension state and every indexed secret.

Evidence: `extension-runtime-state.test.ts`, `extension-sandbox-state.test.ts`, and
`extension-runtime.spec.ts` (state/secret command, host stop/restart, two-window isolation).

### Extension authentication — local provider subset

- New `authentication` permission gates `vscode.authentication`.
- One real provider, `sxclaw.local`, with `getSession`, `getAccounts`, `removeSession` and
  `onDidChangeSessions`.
- Session creation requires a per-extension consent decision. Production uses a native dialog; the
  E2E decision seam is documented as a harness, never as production consent.
- Scopes are restricted to `profile`/`email`, sessions expire after 8 hours, tokens are opaque
  256-bit values in the encrypted store, metadata contains only a token reference, and another
  extension cannot read or remove the session.
- Sign-out removes the token and future silent session lookup returns none.

Evidence: `extension-auth-service.test.ts` (consent/deny/isolation/expiry/removal/unsupported
provider+scope) and the extension-runtime E2E (consent → session → sign-out).

**Not implemented:** OAuth/OIDC authorization-code + PKCE, provider registration,
`registerAuthenticationProvider`, external accounts, cloud state sync.

### `.vscode/tasks.json` — process subset

- Version `2.0.0`, up to 64 tasks, only `type: "process"`.
- Static command + argv array, `options.cwd` confined to the workspace, bounded/validated env that
  is sanitized by the task runner and kept out of renderer task rows.
- Allowlisted variables `${workspaceFolder}` / `${workspaceFolderBasename}`.
- Execution uses the existing managed runner: trust gate, composed environment, bounded output,
  cancellation, real exit status and history.
- Unsupported shell/dependency/platform/variable entries are refused and shown as notes in the Tasks
  panel.
- Evidence: `vscode-tasks.test.ts` and `vscode-config.spec.ts` with a real process task writing a
  marker from argv/env.

**Not implemented:** shell tasks, `dependsOn`/`dependsOrder`, background readiness, problem matchers
and platform overrides.

### `.vscode/launch.json` — Node subset

- Supports `type: "node"|"pwa-node"`, `request: "launch"`, program, args, cwd, stopOnEntry and
  preLaunchTask, with workspace variables.
- `preLaunchTask` resolves through detected tasks and must finish `passed` through the managed runner;
  a failed or missing task returns a typed error and starts no debugger.
- Launch uses the real first-party `node-inspector` adapter and current editor breakpoints.
- Debug panel lists configs, their pre-launch task and refused entries.
- Evidence: `vscode-launch.test.ts`; `vscode-launch.spec.ts` builds a real artifact, stops at
  `app.js:3`, reads `answer=42`, and proves a failed pre-launch blocks startup.

**Not implemented:** Python/.NET/C++/Flutter launch mappings, attach configs, env/runtimeArgs/
console/source-map options, compounds.

### Hunk-level AI approval

- MAIN computes stable hunk ids from patch/base/range and persists captured source/hash and every
  decision (migration 34).
- Inline UI offers accept/reject current hunk, accept/reject all and navigation with
  accepted/rejected/pending counts.
- Apply requires a decision for every hunk, verifies the current file hash equals the captured hash,
  applies accepted hunks to the ORIGINAL source in one atomic write through the existing
  backup/undo path, and refuses a changed source with `E-PATCH-HUNK-STALE`.
- Decisions survive restart; pending hunks are never implicitly accepted.
- Evidence: `code-hunk-diff.test.ts`, `code-patch-service.test.ts` (accept/reject/accept; stale
  refusal; persisted status), and the hunk-level AI E2E.

**Not implemented:** incremental apply-one-hunk followed by rebased pending hunks.

### Activation race fix

An already-open model stayed `plaintext` when contributed-language activation arrived later. Activation
now retags existing SXCLAW models through `languageIdForPath`, and the editor publishes model-language
changes to the status strip. The unchanged TextMate E2E passes again.

## Final gates

| Gate | Result |
|---|---|
| `npm run typecheck` | **exit 0** |
| `npm test` | **421 files / 5,094 passed + 6 skipped**, exit 0 |
| `npm run build` | **exit 0** — main **2,344.44 kB**, entry **2,313.39 kB**, Code **1,372.83 kB**, preload **567.54 kB**, Monaco 7,666.97 kB |
| `npm run redaction-gate` | **OK** — 108 files (35,579,314 bytes), 4/4 canaries |
| `npm run calibration` | exit 0 — **INSUFFICIENT-EVIDENCE** (19/60; gates not earned) |
| `npm run prd:coverage` | **OK** — 115 groups, 30 backlog areas |
| `npx playwright test` | **128 passed + 6 skipped (14.4m), CLEAN COMPLETE RUN**, exit 0 |

The first full Session M run was 126 passed / 2 failed / 6 skipped: the marketplace test needed the
new authentication permission count, and the TextMate test exposed the contributed-language race.
Both were fixed at root cause; the final complete run was clean.

## Security findings

- Main-process authority and sender-derived window scopes remain in place; all new host APIs cross
  typed parent RPC.
- Secrets/tokens remain encrypted at rest; no token or secret value enters renderer state or logs.
- Workspace task/launch files are untrusted: no shell strings, confined cwd, bounded env and an
  explicit variable allowlist.
- A failed pre-launch task cannot start a debugger.
- Hunk writes validate the captured current hash and never apply renderer-provided offsets.
- `vm`/iframe remain documented as NOT hard OS security boundaries.

## Measured / not measured

- Real functional journeys were measured for state/auth/tasks/launch/hunks (see gate run).
- No formal WCAG/visual-regression baseline, no large-catalog/typing benchmark, no long soak.
- Calibration remains **INSUFFICIENT-EVIDENCE** (19/60).

## Changed files (categorized)

**Added:** `apps/desktop/src/main/extension-runtime-state.ts`, `extension-auth-service.ts`,
`code-hunk-diff.ts`, `vscode-tasks.ts`, `vscode-launch.ts` + their tests;
`packages/database/src/extension-runtime-state-repository.ts`, `extension-auth-repository.ts`;
`tests/e2e/vscode-launch.spec.ts`; `docs/implementation/VSCODE_WORKSPACE_CONFIG.md`,
`SESSION_M_FINAL_REPORT.md`.

**Modified:** migrations/database/index; code-task service; code-patch service/repository;
extension service/host manager/host entry/sandbox; IPC contracts/index/preload/main; debug and task
renderer stores/panels; inline AI preview/store; extension activation/editor host; locales/CSS;
extension-runtime/AI/marketplace/task/launch tests; traceability/roadmap/risk/ADR/matrices/handoff/
memory files.

## Remaining work

1. External OAuth/OIDC + PKCE, provider registration, `registerAuthenticationProvider`, cloud state
   sync (requires provider registrations and a fresh threat model).
2. Task `dependsOn`/order, shell tasks with a reviewed trust path, background readiness and problem
   matchers.
3. Non-Node launch mappings, attach configs, env/runtimeArgs/console/source maps and compounds.
4. Incremental hunk application with rebasing, if it can be proven safe.
5. Typed chat file-read/search/test activity events, WCAG/visual-regression certification, measured
   performance workloads and P5.
6. **M10, VAVD-M5 and Flutter M12 remain incomplete.** Real .NET/C/C++/Android/Flutter acceptance
   remains environment-gated.

## Repository integrity

- No commit, push, publish, sign, release or deploy was performed; `HEAD` is still unborn and the
  baseline commit remains unauthorized.
- No dependency was installed or downloaded, and no licence was accepted.
- No destructive git command or broad deletion was used; existing/untracked user work is preserved.
- The new code introduces no credential literals: sessions store only a token reference, and the
  redaction gate passed over all 108 shipped files (35,579,314 bytes, 4/4 canaries).
- New workspace files (`tasks.json`, `launch.json`) are parsed as untrusted JSONC and never executed
  as shell strings.

## User actions requested

1. Authorize the baseline commit when you want this multi-session tree checkpointed.
2. For external OAuth/OIDC, provide the registered client/issuer details through a secure local
   configuration path (never chat); this remains unimplemented until then.
3. For M10/VAVD-M5/Flutter M12, install the official .NET/C/C++/Android/Flutter toolchains; the
   acceptance journeys stay BLOCKED rather than mocked.
4. If formal P5 certification is required, approve a WCAG/visual-regression toolchain and a
   large-catalog typing/soak budget.
