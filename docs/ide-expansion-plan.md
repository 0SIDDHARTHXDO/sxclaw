# SXCLAW IDE expansion — implementation plan and feature matrix

**Created:** 2026-10-28 (session 7). **Source spec:** `all.txt` (Master Engineering Expansion Prompt).
**Last verified checkpoint (2026-10-30, Milestones 39–43):** typecheck 0; Vitest **354 files / 4629 tests**; build 0; redaction OK (108 files, 4 canaries); Playwright **64/64** (5.5 min). Language status: `docs/language-capability-matrix.md`. **Original baseline at session start:** typecheck 0; Vitest **334 files / 4490 tests**; build 0;
redaction OK; Playwright **34/34**. Nothing in this plan may regress that baseline.

## 0. Repository audit (verified facts, not assumptions)

- Desktop framework: **Electron 44 + React + TypeScript** monorepo (`apps/desktop` main/preload,
  `apps/renderer`, `packages/*`). Windows x64 is the only shipped target today.
- Editor: Monaco. Language servers: TypeScript/JS, JSON, YAML, Python (Pyright/pylsp); DAP:
  Python (debugpy), Node (js-debug). Content-based language detection (session 6).
- Execution: `CodeTaskService` runs detected manifest tasks + saved configs + Run Current File
  through one managed child lifecycle (trust gate, composed env, output caps, timeout, tree kill).
  Terminal: real PTY pool (E2E proven in session 6).
- Environment: real discovery/probe/composer, managed store, signed-catalog provisioning
  (optional), bundled Node 24.22.1 installer payload, E6 checklist (guidance only for
  Git/Node/Python), E9.2 Python venv honesty, E14.1 runtime pins.
- Extensions: Tier 2 (languages, snippets, themes, TextMate grammars, updates) and an
  opt-in **Tier 1 host** for packages that declare `sxclaw.tier: 1` and receive per-permission
  approval. The VS Code API is still refused. TextMate runs on the real `vscode-textmate`
  engine with inlined oniguruma WASM (lazy chunk).
- Machine toolchains available for verification here: **git, node, python, dotnet**. No C/C++
  compiler, Java/JDK, Go, Rust, Android SDK/adb, Flutter. Anything claiming those is either
  detection-only or must be honestly gated.

## 1. Feature matrix

Legend: **VERIFIED** = implemented and proven by tests/E2E in this repo; **IMPLEMENTED** = real
code, not end-to-end proven on this machine; **PARTIAL** = real but incomplete vs the master
prompt; **BLOCKED** = needs external input/assets; **NOT STARTED**.

| Area / requirement (all.txt) | State | Evidence / owner |
|---|---|---|
| P1 Languages & Toolchains section in the IDE | VERIFIED (panel this session) | `CodeLanguagesPanel` + `code-projects:detect` + probe-backed rows; E2E `languages.spec.ts` |
| P1.1 language catalog (syntax vs full support) | PARTIAL | Monaco grammars + `languageIdForPath` + content detection; catalog UI planned |
| P1.2 SDK manager (install/verify/update/uninstall) | PARTIAL (listed + owner artifacts) | Signed-catalog **listing/selection UI** with installed/system/manual/platform states, real Install, cancel/retry with ledger evidence; **publisher --artifact mode** pins owner-provided SDK files and requires the owner's URL. Bundled assets remain Node-only (licensing/hosting BLOCKED); install-probe is verified, create/build/run for C++/.NET/JDK/Android still needs local toolchains |
| P1.3 env auto-detection + actionable setup | PARTIAL | E6 checklist + analyzer + composer; install half for machine tools is guidance-only |
| P2 project detection + adaptive IDE | VERIFIED + monorepo cwd | `project-detection.ts` (6 tests), Languages E2E, contextual tasks (4 tests), **per-task cwd confined by the runner** (real nested npm execution proven) |
| P3 C/C++ (CMake/Make tasks, real compiler) | PARTIAL | CMake/Makefile detected tasks; a missing `cmake`/`gcc` fails pre-flight with the exact tool name in the output (`compiled-refusal.spec.ts`). No compiler on this machine → real compile E2E **BLOCKED (no toolchain)** |
| P4 C#/.NET (create/build/run/test) | IMPLEMENTED; E2E branch depends on SDK | Real `dotnet new` scaffold + verified output + named failures; `dotnet.spec.ts` proves the honest failure here and the full create/build/run on SDK machines |
| P5 Android (SDK manager, Gradle, adb, emulator) | PARTIAL | Detection + Gradle-wrapper tasks + `adb devices -l`; running them now names `adb`/`flutter` on PATH refusal (`compiled-refusal.spec.ts`). Capability chips never claim ready from a JDK alone (the Android/Flutter SDK has no probe id). SDK manager/emulator **BLOCKED (no SDK assets/hardware here)** |
| P6 templates + universal run configs | PARTIAL | node/python/empty + real `csharp-console` (dotnet new, verified output, cleanup on failure); more templates planned |
| P7 extensible architecture | IMPLEMENTED (core) | Data-driven project detection + capability declarations + one task pipeline; new adapters are additive |
| P8.1 Tier 1 extension host | IMPLEMENTED + E2E (opt-in only) | `extension-sandbox.ts` (vm, no require/process/eval) runs in a separate utility process via `extension-host-entry.ts`; `extension-host-manager.ts` enforces a 6 s activation timeout, 10 s command timeout, crash isolation and workspace-confined reads. Permissions (`commands`, `notifications`, `workspace-read`, `status`) are user-granted and persisted. E2E `tier1-host.spec.ts`. **Limit:** Node does not treat `vm` as a hard security boundary; the separate process + no secrets in env + explicit grants are the compensating controls |
| P8.2 Tier 3 VS Code host | NOT STARTED (by PRD design) | PRD A25.1 explicitly excludes it; Marketplace license forbids reuse |
| P8.3 TextMate grammars / icon themes | IMPLEMENTED for grammars; icon themes NOT STARTED | Real `vscode-textmate` + `vscode-oniguruma`; WASM inlined as base64 by a build plugin into a lazy chunk. `ext:read-grammar` serves text path-confined; built-in languages keep Monarch. E2E asserts the keyword/string computed colors of a contributed language. Icon themes still unsupported |
| P8.4 checklist install half | PARTIAL | Guidance-only for Git/Node/Python; Node installs via installer bundle |
| P8.5 AI/Git/policy gaps (A24, AI15, E19–E21, E24 triggers) | PARTIAL | See `docs/arreui-coverage.md` (partial 96 / missing 6) |
| P9 AI-native project/toolchain workflows | PARTIAL | Agent has env.inspect/deps install/run configs; project-aware create/build through tools exists; no SDK-manager agent tool |
| P10 security | VERIFIED (current surface) | No shell strings, argv vectors, path confinement, trust gates, redaction gate, download integrity |
| P11 professional IDE UX | PARTIAL (strong) | Terminal/problems/tasks/debug/command palette/status bar/tabs/search/git; build/test explorer per language = next |
| P12 acceptance suites | PARTIAL | Existing 34 E2E; new .NET journey; C++/Android suites blocked by hardware |

## 1b. Capacity & performance (session 10, measured)

| Item | Before | After | Evidence |
|---|---|---|---|
| Renderer entry chunk | 2,949,347 B | **2,015,866 B (−31.6%)** | `npm run build` output; CODE split to `CodeWorkspaceView-*.js` (935,755 B, loaded on first CODE open) |
| CODE section initial load | part of entry | separate lazy chunk | React.lazy + Suspense in `App.tsx`; CODE journeys, extension E2E and terminal E2E still pass |
| Startup app_ready→renderer (dev, this machine) | 488-517 ms | 537-745 ms | measured via `startup.jsonl`; difference is machine noise — NOT claimed as a win |
| Installer / unpacked | 258 MB / 928 MB | unchanged | bundled Node payload dominates; optional SDKs stay on-demand |
| Visible storage/CPU/memory diagnostics | none | Environment → Performance | `diagnostics-service.ts` (+4 tests), `system:diagnostics`/`system:cleanup-disposable`, `PerformancePanel`, E2E scope proof |
| Disposable cleanup | none | artifacts + stale installer temp only | unit tests + E2E (planted archive deleted, planted toolchain file kept) |
| Task concurrency | hard cap 24, immediate spawn | **configurable 1–16 running + 0–64 FIFO queue**, queued-state cancellation without spawn | `codeTaskSettingsSchema`, runner queue tests (limit/FIFO/cancel/queue-full), Settings → Code → Tasks UI |
| Language capability registry | none (static ceilings) | per-kind syntax/LSP/build/run/test/debug/format states from probed toolchains | `language-capabilities.ts` + 5 tests, state chips in Languages panel |
| Project scaffolds | node-ts, python, empty, csharp-console | **+ cpp-cmake, java-maven, go-mod, rust-cargo, php-composer, ruby-bundler** | `code-project-templates.ts` + 13 tests incl. import-free invariant |
| LSP adapters | TS/JS, JSON, YAML, Python | **+ clangd, gopls, rust-analyzer, jdtls, OmniSharp, Vue/Svelte** (registry only; honest needs-server) | `server-registry.ts` + 3 tests; capability registry updated |
| Formatting | none | **Prettier/Black wired** (project-local in trusted workspaces then PATH; --no-config in untrusted), Monaco action + toolbar, undoable edit, typed missing-tool errors | `format-service.ts` + 6 tests; `format.spec.ts` E2E (honest missing-formatter path) |
| ESLint → Problems | none | **Real lint service + Problems integration** (trust-gated, stdin, JSON parsing, cancel/stale guards); real execution blocked: no ESLint installed here | `lint-service.ts` + 8 tests, `lint-store.ts`, Problems merge, IPC |

Measured process metrics are Electron `app.getAppMetrics()` values; storage walks are
bounded (20k files/area, depth 12) with an honest `truncated` flag. No renderer heap
profiling or index-cache work yet.

## 1c. Milestones 22–26 (2026-10-29) — what became real

| Area | State | Evidence |
|---|---|---|
| Static web template UI journey | **VERIFIED** | `tests/e2e/new-project.spec.ts`: real dialog → `web-static` → files on disk → `src/main.js` in Monaco → linked assets → collision refused with the real cause and a sentinel file untouched. Only the OS folder picker is pinned (`OPENASSIST_E2E_PICK_FOLDER`). |
| Performance baseline | **MEASURED + REPRODUCIBLE** | `scripts/measure-baseline.mjs` → `docs/perf/baseline-2026-10-29-*.{json,md}`; A cold 943.7 ms / A warm 848.4 ms / B first CODE 919.8 ms / B reopen 324.1 ms / B after 5 s 296 ms; in-app `app_ready→renderer_loaded` 414–497 ms (Session 10: 488–517 dev). Findings + limits in `docs/perf/findings-m22.md`. |
| Optimisation | **NONE SHIPPED (evidence-backed)** | Idle Monaco-chunk prefetch implemented and A/B measured: immediate path unchanged, late path −27.5 ms → reverted; the measured driver of the first open is startup renderer contention. |
| LSP lifecycle | **REAL, VERIFIED** | Trust gate for LSP+DAP, `.cmd`→Node shim launch, full-sync `didChange`/`didClose`, one server per file, disposal on workspace switch. Real `typescript-language-server@5.3.0`: `ide-service.real-lsp.test.ts`, `tests/e2e/lsp.spec.ts`. Three real defects fixed (Windows display separators, tsserver URI spelling dropping every diagnostic, missing trust gate). |
| Debugging | **PYTHON REAL, VERIFIED; Node BLOCKED** | `ide-service.real-dap.test.ts` + `tests/e2e/debug.spec.ts` against real debugpy 1.8.22 (breakpoint bound, stop, frame, variables, continue, disconnect). Fixed the registry's unusable debugpy launch args. Node `js-debug` is not published on npm → adapter code only, honestly unclaimed. |
| Build/run/test | **VERIFIED per language + failure modes** | `tests/e2e/tasks.spec.ts`: npm build/test real stdout, failing script with exit 3 + stderr, in-panel cancellation, Python + TypeScript Run Current File, missing Go toolchain honest failure. ANSI escapes stripped at display time (found here). |
| Cross-feature diagnostics | **VERIFIED** | `tests/e2e/diagnostics-ownership.spec.ts`: real ESLint row and real tsserver row coexist; fixing the TS file clears only its own row. `tests/e2e/lsp.spec.ts` (second test) proves a workspace switch starts a fresh session, carries no old diagnostic, and honours per-workspace trust — this exposed and fixed a stale renderer LSP cache and a stale Trust-Bar verdict. |
| Reproducible fixtures | **DOCUMENTED** | `docs/integration-fixtures.md` — commands, pins, visible skips, cleanup, nothing vendored. |

## 1d. Milestones 27–31 (2026-10-29) — LSP features, Node debugging, preview, C#

| Area | State | Evidence |
|---|---|---|
| LSP hover / definition / references / document symbols | **VERIFIED (real server)** | `ide-service.real-lsp.test.ts` (cross-file definition to `src/model.ts:1`, references from `model.ts` back to `app.ts`, symbols with real line numbers) and `tests/e2e/lsp-features.spec.ts` (hover popup, F12, Shift+F12 peek, outline). Capability-gated from the server's advertised set; queries cancellable (`$/cancelRequest`); late results dropped after a session/workspace change. |
| LSP capability accuracy / cancellation | **VERIFIED (unit + scripted)** | `lsp-client.test.ts` (11 tests: framing, split chunks, timeout, cancel, late response, unsupported, both symbol shapes) and 5 more in `ide-service-lifecycle.test.ts`. |
| Node.js debugging | **VERIFIED (real process)** | First-party CDP→DAP adapter (`node-inspector-adapter.ts`): real `node --inspect-brk`, bound breakpoint, stop at `main.js:3`, frame `add`, `total=42`, continue→exited. `ide-service.real-node-dap.test.ts` + `tests/e2e/debug.spec.ts`. js-debug is documented as not provisionable standalone. |
| Static preview | **VERIFIED** | `preview-service.test.ts` (MIME, HEAD/405, six traversal forms incl. out-of-root symlink, port fallback, stop) and `tests/e2e/preview.spec.ts` (real window: CSS applied, module JS interaction, raw traversal 404, close releases the port, creation→preview, workspace switch stops it). |
| Compiled-language workflow (C#) | **VERIFIED (installed compiler)** | `csharp-framework` template + `csc` detection/tasks; `csharp-framework.spec.ts`: real build → `app.exe` → run → stdout → real `CS####` error with a non-zero exit → clean rebuild. |
| Cross-feature | **VERIFIED** | creation→preview→switch, ESLint+LSP ownership, Node+Python debug sessions, per-workspace trust, stale-cache disposal. |

## 1e. Milestone 32 — startup investigation (2026-10-29)

The unexplained A-warm shift from M27–31 is **environmental, not code**: an interleaved A/B
against a variant with the M27–M30 startup-path delta removed shows no measurable difference
(48 ms median, 20–44 % spread, byte-identical renderer bundles), and a fixed CPU probe taken
beside every sample varies 15 %. Attribution: Electron boot ≈290 ms → main init ≈135 ms
(SQLite 70, memory 39) → window load ≈365 ms (115 ms entry-chunk eval long task) → auth gate at
427 ms after the renderer origin. No optimisation shipped; instrumentation is gated behind
`OPENASSIST_STARTUP_TRACE=1`. See `docs/perf/findings-m32.md`.

## 1f. Milestone 33 — baseline inventory and startup attribution (2026-10-29)

- Baseline commit **still pending authorization**; `docs/baseline-inventory.md` lists the exact
  payload. A private signing key (`outputs/catalog-multi/sxclaw-private.pem`) and the 1.2 GB
  `release-ship-2/` directory were not covered by the old ignore rules and now are.
- Control-probe baseline: A cold **980.8 ms** (5.3 % spread), A warm **897.6 ms**, B first
  **881.0 ms**, B late **280.2 ms**; probe 8.7–9.1 ms at ~3 % spread.
- Entry chunk (1,946,891 B, 320 modules): app code 959 kB, react-dom 561 kB, zod 246 kB,
  shared-contracts 184 kB, lucide 84 kB. Profiled execution inside the chunk is **~60 ms, 82–85 %
  of it zod's module-level schema construction**; React DOM and the 236 kB of locale data are not
  execution costs.
- Both startup long tasks are now attributed: 112–133 ms = entry parse/eval; 102–106 ms = the
  authenticated shell's first render, bracketed by `app-render` → `app-effects-complete`.
- **No optimisation shipped**: both targets (zod module init, shell render split) need their own
  before/after protocol and a 30-import-site audit respectively. See `docs/perf/findings-m33.md`.

## 1g. Milestones 34–37 — product redesign and startup attribution (2026-10-30)

- **Workspaces:** `agent` (conversation + task list), `computer` (this machine: device,
  tools & skills, remote & cloud), `code` (the IDE), `meetings`. The IDE no longer contains
  any automation navigation — verified by `tests/e2e/workspaces.spec.ts`.
- **Agent:** a real conversation rail (task list from `useChat`, one controller) replaces the
  40 px gradient "New task" block; the right panel is five conversation-context tabs.
- **Computer:** engine status lives here (once), sections render the existing panels through
  `PanelContent`; Cloud computers states its unavailability.
- **Response surface:** markdown renderer extracted to `MessageMarkdown.tsx` (pure), pipe
  tables added, mounted-fixture test asserts structure; composer refined.
- **Startup:** the M33 "unattributed 118 ms" is 73–97 ms of Playwright click latency plus
  2.3 ms of app work (`docs/perf/findings-m37.md`). The zod split was **refuted, not
  attempted** (`docs/perf/findings-m36.md`): `toSxError` validates through zod at 43 call
  sites, so the schema graph cannot leave the renderer without weakening validation.
- **Layout:** minimum-window overflow (4 px clipping) and short-height composer overlap found
  by measurement and fixed.

## 2. Delivery order for this session

1. **Shared project detection** (pure, fixture-tested) — the adaptive-IDE foundation.
2. **Contextual tasks** from detection: CMake, Gradle wrapper (Java/Android), Flutter, Maven,
   dotnet (run + solution), keeping the existing pipeline.
3. **.NET vertical**: `csharp-console` template through real `dotnet new`, verified build/run E2E.
4. **Languages & Toolchains sidebar panel** (real data: detected projects, capability levels,
   toolchain health; honest missing states with the Environment door).
5. Gates, memory.txt checkpoints (15-minute cadence), RESUME_HERE, final report with blockers.

## 3. Explicit non-goals this session

- Installing Android SDK/system images, C/C++ compilers, JDKs, or Flutter SDKs on the user's
  machine without consent; no silent downloads; no mock "installed" states.
- Icon themes (TextMate grammars and the opt-in Tier 1 host landed in sessions 39–43).
- A cloud relay: pairing and device identity are real, but `connect()` refuses with
  `E-CLOUD-NO-RELAY` because no relay service exists.
- Hosted AI provider calls: no key exists in this environment; the pipeline is verified
  against a real loopback HTTP server, not a hosted endpoint.
- Claims of Visual Studio/Android Studio parity.

## 4. Acceptance gates for every increment

`npm run typecheck` (0) → targeted Vitest → `npm run build` → full Vitest → `npm run
redaction-gate` → `npx playwright test` → memory.txt checkpoint → RESUME_HERE update.

## 1h. Response-workspace verification with a deterministic provider (2026-10-30)

`tests/e2e/agent-response.spec.ts` (new, 2 journeys) closes the "no live provider" gap for
the LOCAL chain: it starts a scripted OpenAI-compatible SSE server on loopback, configures it
through the app's own provider API as a `local` provider, runs the real model **verification**
the product requires, then drives the composer. Verified: a request streams into the transcript
and renders heading/list/fenced code (with language label + copy)/table; the turn becomes a
real session in the agent rail; a second run with a deliberately slow stream shows real
partial content, and Stop ends it with the "stopped" status. This is fixture-model evidence,
**not** hosted-provider evidence — no key exists in this environment.
