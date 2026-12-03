# Sessions 39–43 — Pending features implementation report

**Date:** 2026-10-30. **Scope:** the five milestones of the Sessions 39–43 programme.
**Constraints honoured:** no subagents or external agents; nothing committed, pushed, signed,
published or released; no API key, token or private key written to a file, log or test; no
test, trust gate, IPC validation or redaction rule weakened; every "blocked" item below is
blocked by a named external input, never by missing code that we claimed to have.

Evidence styles are kept separate: **process/UI evidence** (unit tests over real processes,
Playwright against the built app) versus **injected/fixture evidence**. A fixture provider is
never evidence of a hosted integration, and a registry entry is never evidence of a working
extension.

---

## M1 — Cloud computers & secure pairing

**Implemented (real, local):**

- Device **identity**: one Ed25519 keypair per installation. The private key is written only
  to the OS-backed secret store (`cloud-device-key`); settings keep the public PEM, a device
  id and a SHA-256[:16] fingerprint. Reading the Computer → Cloud panel creates it on first use.
- **Pairing state machine**: a 6-digit code with a 10-minute TTL, stored in the secret store
  (not the database), wrong-code refusal, expiry refusal, already-paired refusal, and
  revocation that keeps the identity.
- **Connection honesty**: `connect()` never reports `connected`. Without a relay it records
  `state: error` with the reason and throws `E-CLOUD-NO-RELAY`; before pairing it refuses
  `E-CLOUD-NOT-PAIRED`. No remote computer is ever simulated.
- **UI**: `CloudPanel` inside the Computer workspace (the inline "not available" placeholder
  was removed). Identity facts, pairing state chip, code + expiry, confirm row, connection
  card, `ErrorAnatomy` failures, revoke. EN + HI.
- **IPC**: `cloud:status|start-pairing|confirm-pairing|revoke|connect|disconnect`, zod-validated,
  preload `safeParse` for the pair input.

**Evidence:**

- `apps/desktop/src/main/cloud-service.test.ts` — 7/7 (identity once; private key only in the
  secret store; code/wrong/right; expiry; revoke; connect before pairing; no relay; reference
  format the real secret store accepts).
- `tests/e2e/cloud.spec.ts` — 2 journeys: real fingerprint shape and public-PEM title; the app
  mints a 6-digit code; a wrong code is refused with the service's sentence; the right code
  pairs; Connect shows the relay sentence and the connection chip is `error`, never
  `connected`; revoke returns to `revoked`; the fingerprint survives a profile restart.
- Screenshots: `.utim_tmp/shots/m39-cloud-{identity,code,paired,relay-refused}.png`.

**Defect found and fixed during the work:** the secret-store reference names used a slash
(`cloud/device-key`), which the encrypted store rejects; the panel silently stayed on
"Preparing this device's key…". References are now `cloud-device-key` / `cloud-pairing-code`,
with a test that pins the accepted format, and the main handler logs the cause (never values).

**Blocked:** the relay service does not exist. `SXCLAW_CLOUD_RELAY` is unset; setting it would
only turn `E-CLOUD-NO-RELAY` into `E-CLOUD-UNREACHABLE`, not create a working remote session.

---

## M2 — Tier 1 extension host & TextMate grammars

### TextMate (real engine)

- Dependencies: `vscode-textmate@9.3.2`, `vscode-oniguruma@2.0.1`.
- The oniguruma WASM is **inlined as base64** by a build plugin
  (`wasmBase64` in `electron.vite.config.ts`) into a **lazy** chunk (`onig-*.js`, 630.9 kB).
  Reason: the packaged renderer runs from `file://`, where an emitted `.wasm` asset cannot be
  fetched. The entry chunk does not carry it.
- **CSP change:** `script-src 'self' 'wasm-unsafe-eval'` — required to instantiate the bundled
  WASM. JavaScript `eval` remains disallowed; the Tier 1 sandbox additionally sets
  `codeGeneration: { strings: false, wasm: false }`.
- `contributes.grammars` is now a supported contribution (one grammar per DECLARED language,
  file verified inside the package, ≤ 8 MB). Text is served by `ext:read-grammar`, which
  re-validates the enabled extension, the scope and the realpath.
- `textmate.ts` registers a Monaco tokens provider for non-built-in languages only; built-ins
  keep Monarch (replacing them with approximations would be a regression). `textmate-tokens.ts`
  maps the most specific scope to a Monaco token type and memoizes per-line state with a
  bounded cache.

**Evidence:**

- `apps/desktop/src/main/textmate-tokens.test.ts` — 5/5 against the **real engine and real
  WASM**: scope mapping, keyword/string/number/comment spans, capture-group function names,
  index-0 safety, cache identity.
- `apps/desktop/src/main/extension-service.test.ts` — grammar activation, `readGrammar`,
  refusal of an unknown scope, disabled extension, path traversal, foreign language, plus a
  contributed language with a grammar (16/16 in that file).
- `tests/e2e/textmate.spec.ts` — installs a grammar VSIX through a loopback Open VSX server,
  opens a `.sxlang` file, and asserts the **computed** keyword color `rgb(91,155,240)` and
  string color `rgb(79,179,168)` from the theme. Screenshot:
  `.utim_tmp/shots/m40-textmate.png`.

### Tier 1 host (opt-in, separate process)

- Manifest: `"sxclaw": { "tier": 1, "permissions": [...] }` with a `main` entry. Without that
  opt-in a `main`/`browser` entry is still refused `E-EXT-VSCODE-API`.
- Permissions: `commands`, `notifications`, `workspace-read`, `status`. **Denied until the
  user approves them**; approvals persist in `approved_permissions_json` and only permissions
  the package DECLARED can be stored.
- `extension-sandbox.ts`: fresh `vm` context with code generation disabled; a frozen `sxclaw`
  API; no `require`, `process`, filesystem or IPC; tracked timers; `deactivate` plus
  `context.subscriptions` disposables.
- `extension-host-entry.ts`: separate Electron utility process, parent-port protocol, no
  inherited environment (no secrets).
- `extension-host-manager.ts`: 6 s activation timeout, 10 s command timeout that **kills the
  host**, crash isolation with an honest `failed` state, live status events, and workspace
  reads confined to the open workspace (realpath-checked, ≤ 1 MB).
- UI: Tier 1 badge, permission chips (approved vs pending), `Allow & run`, `Run`/`Stop`,
  `Revoke`, per-command Run buttons with inline results, host messages. EN + HI.

**Evidence:**

- `extension-sandbox.test.ts` — 6/6: activate + invoke with args; permission denial; no
  `require`/`process`/`eval`/`new Function`; workspace-read gate; timer cleanup on deactivate;
  permission validator.
- `extension-service.test.ts` — Tier 1 install/opt-in, declared-permission filtering,
  launch-plan refusal before approval, revoke, missing entry, non-opted main entry.
- `tests/e2e/tier1-host.spec.ts` — install from loopback registry → chips unapproved →
  `Allow & run` → `Host running` → command reads `README.md` (`tier-one-ok`) → probe command
  returns `undefined,undefined` → Stop → Revoke. Screenshot:
  `.utim_tmp/shots/m41-tier1-host.png`.

**Honest limit (must be repeated wherever this feature is described):** Node does not treat
`vm` as a hard security boundary. The compensating controls are the separate disposable
process, a minimal environment with no secrets, per-permission user grants, timeouts and the
small API surface. This is stated in `extension-sandbox.ts` and in the plan doc; no claim of
"unbreakable sandbox" is made.

---

## M3 — Compiled-language toolchains (C/C++, Java, Rust, Go)

**Machine facts (probed in this session):** no `gcc`/`g++`/`clang`, no `javac`/`java`, no
`cargo`/`rustc`, no `go`, no `cmake`/`make`, no `mvn`, no `gradle`/`adb`, no `flutter`/`dart`.
`dotnet` exists as a launcher without an SDK; the Windows-bundled `csc.exe` is the C# path
already proven in an earlier session.

**Implemented:** a **pre-flight PATH resolution** in `CodeTaskService`. Before spawning, a bare
executable is resolved against the composed environment; when absent the run fails with
`reason: spawn-error` and a new `missingTool` field, and the output states
`<tool> was not found on PATH.` — a named refusal instead of a generic "process could not
start". The UI localizes this (`codeTaskMissingTool`, EN + HI) and the run still terminates
exactly once with no phantom success.

**Evidence:**

- `code-task-service.test.ts` — 70/70, including the missing-executable test now asserting
  `missingTool: 'cargo'` and the exact output sentence.
- `taskRunPresentation.test.ts` — 9/9, including the named-tool copy in both locales and the
  fallback for older producers.
- `tests/e2e/compiled-refusal.spec.ts` — one workspace with Rust, Go, Java, C, Flutter and
  Android projects; each generated task is launched and, on this machine, fails with the exact
  missing tool name in the output. The test checks `where`/`which` per tool, so on a machine
  that has one it requires a real terminal state instead of assuming absence.

**Blocked:** actual compiles. No compiler/JDK/cargo/go exists here; the infrastructure
(detection, templates, task generation, refusal) is verified, execution is not claimed.

---

## M4 — Android & Flutter

**Implemented/verified:** detection and task generation already existed; this session makes
their honesty verifiable:

- `flutter pub get`, `flutter test`, `flutter build apk`, Gradle wrapper tasks and
  `adb devices -l` are generated from real manifests and now refuse with `flutter` / `adb`
  named (E2E above).
- Fixed an overclaim in `language-capabilities.ts`: Android and Flutter no longer report
  build/run/test as `ready` merely because a `jdk` probe is healthy. The environment model has
  **no Flutter/Dart or Android SDK tool id**, so the SDK cannot be probed; those capabilities
  stay `needs-toolchain`. Test added (`language-capabilities.test.ts`, 6/6).

**Blocked:** no Android SDK, `adb`, emulator, Flutter or Dart on this machine, and no signed
catalog artifact is configured for them. The SDK manager remains owner-artifact-driven; nothing
was downloaded or installed.

---

## M5 — Hosted AI provider live verification

**Re-verified local evidence:** `packages/providers` **9 files / 123 tests pass**, including the
11 tests that talk to a real loopback HTTP server (streaming, unicode, usage, 400/401/404/429/
500, retry-then-succeed, malformed/empty/EOF streams, abort, unreachable host, key-echo
redaction). `describeAdapterError` maps every kind to a fixed safe sentence. The app-level chain
was proven earlier with a scripted loopback provider (`agent-response.spec.ts`).

**Blocked:** no hosted credential exists. This repository's `.env` contains only
`MAIN_VITE_SUPABASE_URL`, `MAIN_VITE_SUPABASE_PUBLISHABLE_KEY` and
`MAIN_VITE_AUTH_SITE_URL`. No hosted request was made and no hosted row is marked verified.
**To close it:** the user enters a key in the app's own provider settings (never in chat), runs
the built-in verification, sends one short prompt, and records provider/model/latency/usage.

---

## Gates (this session)

| Gate | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | exit 0, no diagnostics |
| Unit suite | `npm test` | **354 files / 4629 tests passed**, exit 0 |
| Build | `npm run build` | exit 0; entry `index-*.js` **2,066.64 kB**, `CodeWorkspaceView-*.js` 970.41 kB, Monaco chunk 7,666.97 kB, lazy `onig-*.js` 630.92 kB, `out/main/extension-host.js` 3.66 kB |
| Redaction | `npm run redaction-gate` | OK — 108 shipped files / 33,941,705 bytes, 4/4 canaries |
| Playwright | `npx playwright test` | **64 passed (5.5 m)**, exit 0 — final full run |

Two earlier full runs each failed ONE different journey (`agent-response` composer overlap,
then `environment-install` click instability under load); both passed 3×/2× in isolation, and
the composer failure exposed a real latent defect that was fixed (the transcript now re-pins
when the measured composer height changes while the reader follows). The final full run above
is clean. This is reported rather than hidden because suite-order sensitivity is real.

Bundle note: the entry chunk grew ~1.2 kB for the cloud + host wiring and the Code workspace
chunk ~17 kB for grammar activation and the Tier 1 panel. The TextMate engine itself is a
**separate lazy chunk**, so it is not paid for on startup. No performance claim is made beyond
these measured sizes.

---

## Files added / changed (summary)

**Added:** `packages/shared-contracts/src/cloud.ts`, `cloud-store.ts`;
`apps/desktop/src/main/cloud-service.ts` (+ test); `apps/renderer/src/components/CloudPanel.tsx`;
`apps/desktop/src/main/extension-sandbox.ts` (+ test), `extension-host-entry.ts`,
`extension-host-manager.ts`; `apps/renderer/src/code/textmate.ts`, `textmate-tokens.ts`,
`asset-modules.d.ts`; `apps/desktop/src/main/textmate-tokens.test.ts`;
`tests/e2e/{cloud,textmate,tier1-host,compiled-refusal}.spec.ts`.

**Changed:** shared-contracts extensions/IPC/DesktopApi; preload cloud + extensions surfaces;
main `index.ts` (cloud handlers, grammar handler, host handlers, stop-on-disable/uninstall);
extension service (grammars, tiers, permissions, launch plan); extension panel + locales (EN/HI)
+ styles; extension activation/store; `code-task-service.ts` (pre-flight), task presentation,
`language-capabilities.ts`; `electron.vite.config.ts` (wasm plugin, host entry);
`apps/renderer/index.html` (CSP); docs (`ide-expansion-plan`, `arerui-coverage`,
`language-capability-matrix`, `providers`); `package.json`/lock (two new dependencies);
`memory.txt`, `RESUME_HERE.md`.

**Not committed/pushed/released.** The baseline commit remains unauthorized.

---

## Next session starting point

1. M5's single remaining step needs the user's hosted key (entered in the app).
2. A cloud relay service is the only path to a real remote computer; until it exists,
   `E-CLOUD-NO-RELAY` is the correct answer.
3. Compiled languages stay blocked by toolchains; install a compiler/JDK/cargo/go to turn the
   named refusals into real build evidence (the tasks and runner already work).
4. Android/Flutter stay blocked by SDKs/hardware; the capability surface now refuses to
   overclaim them.
5. Optional follow-ups: icon themes; extension commands in the command palette; a Tier 1 API
   for panels/agent tools; Tier 1 command arguments/status in the UI beyond the current small
   surface.
