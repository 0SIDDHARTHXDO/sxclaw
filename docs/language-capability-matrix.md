# Language & IDE capability matrix (Session Y update, 2026-11-05)

## Session Y — Flutter/Dart project boundary

SXCLAW now distinguishes Flutter applications, Flutter packages/plugins and standalone Dart
packages/console programs from bounded pubspec/lockfile/package-config metadata. The existing Explorer
shows configuration files, entry points, Dart source, tests, declared assets/fonts, platform
directories and dependencies with workspace-scoped persisted selection. A standalone Dart project is
not offered Flutter hot reload; only a Flutter application with resolved package roots has a run-ready
candidate state.

The managed task surface adds bounded per-file `flutter test <file>` and `dart test <file>` rows;
`pub get`/`dart pub get` require explicit network consent. Dart's documented `dart language-server
--protocol=lsp` is registered, but no SDK/server exists, so completion/diagnostics/navigation are
BLOCKED. Real Flutter run/debug/hot reload/DevTools and device acceptance remain BLOCKED; M10/
VAVD-M5/M11/Flutter M12 stay incomplete.

## Session X — Android project/readiness boundary

Java/Kotlin Android projects are recognized from a bounded literal Gradle subset: app/library modules,
scoped identities, conventional Java/Kotlin source roots, resources, assets, unit/instrumented test
sources, manifests, Gradle files, namespace/application ID and SDK declarations. Existing Explorer
navigation, copy/reveal, filtering and persisted module/variant/device selection are integrated rather
than duplicated. Dynamic settings, convention/catalog-aliased plugins, custom source sets, flavor
combinations, merged manifests and an evaluated dependency/variant graph remain **unresolved**.

Android build types are limited to statically supported unflavoured targets. Build/rebuild/clean/local
JVM test planning is typed and routed through the managed runner; instrumented tests are explicitly
blocked. No JDK, Android SDK, verified Gradle distribution, ADB, emulator/image or AVD is installed, so
real Gradle compilation, JVM tests, APK install/launch, official boot and Java/Kotlin debugging remain
**BLOCKED**. Android source syntax/highlighting is not Android classpath completion, generated-symbol
navigation or semantic rename.

No mobile acceptance is inferred from the desktop Java template, Node/Python debuggers, Flutter adapters
or Android fixture tests. M10, VAVD-M5 and Flutter M12 remain incomplete. See
`ANDROID_CAPABILITY_MATRIX.md`, `ANDROID_GRADLE_WORKFLOW.md` and `SESSION_X_FINAL_REPORT.md`.

## Session W — .NET SDK readiness and project safety

.NET 9.0.7 runtime is installed, but no SDK/MSBuild/NetCoreDbg/C# LSP exists. SXCLAW now resolves the
selected host's SDKs and workspace-confined `global.json` (supported rollForward/prerelease), reports
runtime-vs-SDK/per-project build readiness truthfully, exposes richer passive solution metadata
(stable ids, packages, framework references, test-project markers), uses `--no-restore` for detected
tasks, refuses Build/Test without assets, and offers only an explicit warned Restore. Real .NET
compile/run/test/debug and Roslyn/OmniSharp semantics remain **BLOCKED**; no fake SDK success is claimed.

## Session V — real CTest Explorer

Installed CTest 3.31.6 now provides the C++ Test Explorer: JSON v1 case discovery, real test numbers,
labels, disabled/skip metadata, source locations, exact selected-test execution, JUnit per-test output,
rerun-failed, managed cancellation and per-window state isolation. Execution uses the existing managed
runner; the renderer cannot supply argv. Verification is the real MSVC/Ninja `session-v-ctest.spec.ts`
(3 tests) plus 15 unit tests.

Native LLDB-DAP/GDB and clangd remain absent after a targeted 2026-11-05 inventory. Native breakpoint
and C++ semantic acceptance are **still blocked**, not complete. See `SESSION_V_TOOLCHAIN_APPROVAL.md`.

## Session U — CMake presets and editor recovery

C++ project tools now recognize a verified CMake preset subset and execute configure/build/test through
the installed CMake/CTest CLI. Real MSVC/Ninja Debug and Release presets, target run, CTest and a genuine
compiler failure are verified. Compiler-kit/preset contradictions are refused; build directory, File API
metadata, artifacts and clangd compilation database use the resolved preset directory. Included preset
files/conditions/environment macros and out-of-workspace build dirs are reported unsupported.

Editor sessions restore 30 tabs' real content, pins, active tab, cursor, selection and viewport; missing
files show Retry, stale reads cannot cross workspaces, and external conflicts stay explicit. Native
debugger and clangd semantic runtime remain blocked; no IntelliSense/debug completion is claimed.

## Session T — current C++ capability boundary

MSVC19.44, CMake3.31 and Ninja1.12 exist. Real Debug/Release builds, execution, CTest and EXE/PDB
identity checks pass. Native LLDB-DAP/GDB and clangd remain absent in the previously bounded inventory.
C++ semantic intelligence and native debugging are therefore **not runtime verified**.

The exact CMake compilation database is now parsed/validated with project/configuration isolation.
Optional existing clangd selection feeds the existing LSP manager with a private validated-entry snapshot,
unchanged command strings/argv, disabled workspace config and no query-driver. Fingerprints/watchers
invalidate owning sessions and renderer caches; headers without a matching database entry stay unsupported.
Real completion/definition/diagnostics remain a separate external-tool acceptance gate.

Native stdio DAP mappings and transport validation are corrected, with six readiness levels and
unavailable Debug controls disabled. Static PDB identity and initialize-only success cannot create a
Runtime Verified status. Project hierarchy now persists nested state/filter/selection/scroll; literal
SLN/SLNX metadata is not evaluated Visual Studio compatibility. See implementation/SESSION_T_ACCEPTANCE.md.

Older host claims/table counts below are historical where superseded by this section. No SDK installs,
provider secret exposure or mobile milestone completion is inferred.

## Session S (2026-11-04)

Real MSVC+Ninja Debug/Release configuration, target runs, CTest and generated compile commands are
verified. Actual CMake codemodel-v2 target/source/artifact metadata replaces guessed target details
after Configure. Passive SLN/SLNX/CSProj/VCXProj hierarchy and source opening are implemented; these
are metadata capabilities, not evaluated MSBuild or SDK compilation. No clangd/native DAP was found,
so real C++ semantic LSP/debugging remains blocked. Native profile parsing and PE/PDB preflight do not
promote native debugging to verified. .NET SDK/Android/Flutter acceptance stays blocked.


## Session R correction (2026-11-04; supersedes older host claims below)

MSVC 19.44.35228 x64, CMake 3.31.6-msvc6, Ninja 1.12.1 and MSBuild 17.14.51.32402 are installed
in Visual Studio BuildTools outside PATH. Selected-toolchain managed runner and actual Electron UI
now configure/build/run genuine C++ (`native-answer=42`, `cmake-answer=42`, `ui-native-answer=42`),
and a real compiler-error case fails correctly. Native debugging remains blocked: no compatible DAP
was found. C#/C++/Java source now routes to registered language-service families, but missing servers
are still missing; no Roslyn/clangd acceptance is claimed.

Existing SDK path selection is available in Environment with workspace/user scope and revalidation.
.NET project metadata/build/run actions are implemented but SDK/debugger acceptance remains blocked.
Android nested-module paths and selected SDK env propagation are improved; actual Android/Flutter
build/device/debug remains blocked. See `implementation/SESSION_R_FINAL_REPORT.md` and
`implementation/SESSION_R_ACCEPTANCE.md`. M10/VAVD-M5/Flutter M12 remain incomplete.


Evidence-based status for every ecosystem the master prompt names. **Legend:** ✅ verified
in this repo/machine · ◐ real but partial (stated gap) · ✗ not implemented · ⛔ blocked by
this machine (no toolchain) — note that ⛔ rows still have the *infrastructure* implemented
where safe, and never claim execution. Machine facts: Windows 10 x64; installed: git,
Node 24, Python 3.12; dotnet launcher **without SDK**; no MSVC/MinGW/gcc/clang, no JDK,
Go, Rust, Android SDK/adb, Flutter/Dart, PHP, Ruby.

Execution pipeline shared by all: one managed child lifecycle (trust gate, composed env,
bounded output, timeout, tree kill, per-task cwd confined to the workspace). Syntax
highlighting is Monaco's bundled grammars + extension-provided language configs; detection
is extension → contributed associations → content sniffing (shebang/patterns with a margin).

| Language / ecosystem | 1 Syntax + detection | 2 Edit/workspace | 3 Create/scaffold | 4 Toolchain detect | 5 SDK install/update/repair/uninstall | 6 Build & run | 7 Test & debug | 8 IntelliSense (LSP) | 9 Format/lint/diagnostics | 10 Terminal + errors | 11 E2E evidence |
|---|---|---|---|---|---|---|---|---|---|---|---|
| **JavaScript** | ✅ Monaco `javascript`; `.js/.jsx/.mjs/.cjs`; content heuristics | ✅ Monaco editing, tabs/split, trust, cwd | ✅ `node-ts` template (JS/TS) | ✅ node probe (`node --version`) + content | ◐ bundled Node 24 installer payload auto-hydrates; catalog/manager for more (owner-hosted); uninstall = store dir removal not yet a UI action | ✅ `npm run` scripts, `node file`; E2E real npm ci + run-file — **verified** | ✅ tests = npm test tasks (E2E); **debug VERIFIED end-to-end** — first-party CDP inspector bridge: bound breakpoint, stop, frame, variables, continue, exit (service test + UI E2E) | ✅ typescript-language-server — **REAL handshake + tsserver diagnostics verified** (service test + UI E2E, Milestone 23); hover/definition/references/symbols implemented, diagnostics is the verified path | ✅ LSP diagnostics in Problems with didChange retraction (E2E); **Prettier + ESLint real** (install-required; fixture-provisioned) | ✅ real PTY E2E + exit codes/stderr | ✅ `environment-install`, `run-file`, `terminal`, `code-journeys` |
| **TypeScript** | ✅ `.ts/.tsx/.mts/.cts`; content type-sniff | ✅ | ✅ `node-ts` | ✅ node | ◐ as Node | ✅ Node 24 type stripping via run-file (E2E); build via `tsc` scripts | ✅ tests via npm (E2E); **debug VERIFIED** through the same inspector bridge (TypeScript files are debugged as Node) | ✅ REAL tsserver: handshake, type diagnostics, didChange withdrawal (verified) | ✅ LSP diagnostics in Problems (verified); Prettier real (install-required) | ✅ | ✅ run-file E2E (`.ts`) |
| **Python** | ✅ Monaco `python`; `.py/.pyi`; shebang/content | ✅ | ✅ `python` template | ✅ python probe | ◐ venv lifecycle (`deps:venv` / venv-pip); managed Python install needs owner catalog artifact | ✅ `python file` (composed env/venv), pytest; **run-file E2E for `.py`** (Milestone 25) | ✅ pytest task; **debug VERIFIED end-to-end** — real debugpy 1.8.22: breakpoint bound, stop at the intended line, frame/variables, continue, disconnect (service test + UI E2E) | ✅ pyright/pylsp registry + client | ✅ LSP diagnostics; deps honesty; **Black wired** (install required) | ✅ | ◐ service tests + E9.1/E9.2 tests |
| **C** | ✅ Monaco `c` | ✅ Existing editor/workspace | ◐ CMake scaffold | ✅ Selected MSVC/compiler discovery | No install authorized | ✅ Installed MSVC/CMake path; C++ real acceptance fixture, C-only certification separate | ✅ CTest pipeline; native debugging blocked | ◐ Validated database + optional clangd; runtime semantics blocked | ◐ Native diagnostics from real builds; semantic LSP blocked | ✅ Managed output/terminal | Session T static/configuration tests and genuine C++ build/CTest journeys |
| **C++** | ✅ Monaco `cpp` | ✅ | ✅ `cpp-cmake` | ✅ MSVC19.44/CMake/Ninja | No install authorized | ✅ Real Debug/Release build/run | ✅ **Real CTest case Explorer** (labels/disabled/exact selection/JUnit/cancel); LLDB/GDB runtime blocked | ◐ Exact database, safe snapshot/config lifecycle; clangd absent | ✅ Real compiler errors and real CTest failure output; semantic acceptance blocked | ✅ | `session-v-ctest.spec.ts` (3 real E2E), 15 CTest unit tests, `professional-projects.spec.ts`, native multi-window, database/static artifact tests; runtime debugger/LSP not claimed |
| **C# / .NET** | ✅ Monaco `csharp`; `.cs`; `.sln/.csproj` detection; content | ✅ | ✅ `csharp-console` via real `dotnet new` (output-only without SDK) | ✅ **Host/runtime 9.0.7 + SDK/global.json resolver; runtime-only not SDK-ready** | ◐ explicit toolchain selection; no SDK artifact hosted | ✅ **VERIFIED without the SDK**: plain `.cs` projects build with Windows `csc.exe`; SDK path/commands, restore assets and framework-scoped artifact planning are verified statically, **real SDK build BLOCKED** | ◐ test task only for declared test projects; no runtime test/DAP | ✅ OmniSharp/Roslyn adapter registered (needs-server) | ✗ | ✅ | ✅ `csharp-framework.spec.ts`, `dotnet.spec.ts`, W SDK/project E2E; runtime .NET blocked |
| **Java** | ✅ Monaco `java`; `.java`; content | ✅ | ✅ `java-maven` (Java 17 layout + main class) | ✅ `jdk` tool id + probe | ⛔ no JDK artifact | ⛔; Maven/Gradle tasks generated (wrapper-gated) | ⛔ | ✅ JDT (jdtls) adapter registered (needs-server) | ✗ | ✅ | ⛔ (no JDK) |
| **Kotlin / Android** | ✅ Kotlin/XML via Monaco; Android project detection (Gradle settings/manifest) | ✅ | ✗ Android project creation | ◐ `jdk` only; no Android SDK tool id/probe | ⛔ no SDK/license flow | ⛔; `assembleDebug`, `installDebug`, `adb devices -l` tasks generated | ⛔ | ✗ | ✗ | ✅ | ⛔ (no SDK/adb/device) |
| **Go** | ✅ Monaco `go`; `.go`; `package main` | ✅ | ✅ `go-mod` (module + main package) | ✅ `go` probe | ⛔ | ⛔; `go build/test` tasks (root+nested) | ⛔ | ✅ gopls adapter registered (needs-server) | ✗ | ✅ | ⛔ |
| **Rust** | ✅ Monaco `rust`; `.rs`; detection | ✅ | ✅ `rust-cargo` (Cargo.toml + main) | ✅ `rust` probe | ⛔ | ⛔; `cargo build/test` tasks | ⛔ | ✅ rust-analyzer adapter registered (needs-server) | ✗ | ✅ | ⛔ |
| **PHP** | ✅ Monaco `php`; `.php`; `<?php` | ✅ | ✅ `php-composer` (composer.json + strict-types script) | ✅ `php` probe | ⛔ | `.php` run-file runner (needs php absent here) | ✗ | ✗ | ✗ | ✅ | ⛔ |
| **Ruby** | ✅ Monaco `ruby`; `.rb`; `puts/end` heuristics | ✅ | ✅ `ruby-bundler` (Gemfile + script) | ✅ `ruby` probe | ⛔ | `.rb` run-file runner | ✗ | ✗ | ✗ | ✅ | ⛔ |
| **Dart / Flutter** | ✅ Dart via Monaco; `pubspec.yaml` + flutter dep detection | ✅ | ✗ | ✗ no flutter/dart tool id | ⛔ | ⛔; `flutter pub/test/build apk` tasks generated | ⛔ | ✗ | ✗ | ✅ | ⛔ |
| **Shell** | ✅ `shell`; `.sh`; shebang | ✅ | ✗ | ◐ via terminal shells | n/a | `.sh` run-file on POSIX; **real PTY terminal E2E** (Windows default shells) | n/a | n/a | n/a | ✅ E2E | ✅ `terminal.spec.ts` |
| **SQL** | ✅ Monaco `sql`; detection by SELECT/CREATE patterns | ✅ | ✗ | n/a | n/a | ✗ (no SQL runner) | ✗ | ✗ | ✗ | ✅ | ✗ |
| **HTML/CSS/JS web** | ✅ `html/css/javascript`; `.html`, content `<!DOCTYPE>` | ✅ | ✗ static site template | n/a | n/a | ✅ **built-in static preview**: loopback-only server, workspace-confined, opens a sandboxed window (E2E: CSS + module JS + DOM interaction, traversal 404, port release) | ✗ | ✅ html/css/json workers (Monaco) | ◐ HTML/CSS diagnostics via LSP servers (json/yaml registered; html/css not registered as LSP) | ✅ | ◐ none for dev-server flow |
| **JSON / YAML / XML / Markdown / Dockerfile** | ✅ language ids + content Dockerfile detection | ✅ | n/a | n/a | n/a | n/a | n/a | ✅ vscode-json/yaml servers in registry (install required) | ◐ JSON schema validation via server when installed | ✅ | ◐ |
| **Vue / React / Svelte ecosystems** | ◐ `.vue/.svelte` not in the static map (plaintext/content); React/JSX/TSX files edit as TS/JS with JSX highlighting absent from run-file (refused) | ◐ editing only | ◐ via node-ts template for React? no framework template | ✅ node | ◐ as Node | ◐ dev servers via npm scripts; `.tsx/.jsx` run-file refused by name | ◐ tests via npm | ✗ no Volar/svelte LS | ◐ ESLint not integrated | ✅ | ◐ |

## Cross-cutting verified facts

- **Real language-server lifecycle (Milestone 23):** `IdeService` launches the resolved
  server through the same npm-`.cmd`→Node-script path as the linter/formatter, completes
  `initialize`/`initialized`, sends `didOpen` with full-sync `didChange` and `didClose`,
  and disposes the process when the workspace changes. Verified against a real
  `typescript-language-server@5.3.0` (service test + Playwright UI journey). Three genuine
  defects were found and fixed by that integration: Windows display paths used `\` (so
  Problems reveals missed the tab), tsserver's `file:///c%3A/...` URI spelling never matched
  the client's `file:///C:/...` (every real diagnostic was dropped), and LSP/DAP launches
  bypassed workspace trust.

- **Content-based detection** covers shebangs, `<?php`, Dockerfile, JSON, XML/HTML and scored
  Python/C/C++/C#/Java/Go/Rust/TS/JS/SQL/YAML patterns with a confidence margin; key material
  is never sniffed (8 unit tests + E2E for an extensionless Python script).
- **Monaco** provides syntax for ~60 language ids. Since Milestone 40, packages can also
  contribute **TextMate grammars** for their own languages: the real `vscode-textmate`
  engine (oniguruma WASM inlined in a lazy chunk) tokenizes them, and an E2E proves a
  contributed keyword/string is painted with the theme colors. Built-in languages keep
  Monaco's own tokenizer.
- **Tier-2 extensions** can add language ids/associations/configs/snippets/themes/grammars
  (E2E-proven). A package that opts in with `sxclaw.tier: 1` may also run code in the
  sandboxed host after the user approves each permission; full language servers are still
  not supported, and the host's API surface is intentionally small.
- **SDK manager**: signed-catalog listing + install + probe verification + cancel/retry; the
  publisher can now pin owner-provided SDK artifacts. No SDK artifacts are bundled/hosted,
  so compiled-language installs are **owner-blocked**, not code-blocked.
- **Packaging**: installer 258 MB (bundled Node 24 payload dominates); optional SDKs remain
  on-demand by design.

## Honest totals (languages, not marketing)

- **Fully working end-to-end on this machine:** JavaScript, TypeScript (editing, run, lint,
  format, **real LSP diagnostics + hover/definition/references/outline**, **real Node
  debugging**), Python (editing, run, pytest tasks, **real debugpy debugging**), C# console
  projects via the Windows framework compiler, static sites (preview), Shell
  (terminal), plus editing/detection for all listed languages.
- **Infrastructure complete, execution blocked by missing local toolchains:** C, C++, C#/.NET,
  Java, Go, Rust, PHP, Ruby, Dart/Flutter, Kotlin/Android.
- **Not implemented regardless of toolchains:** LSP completion/rename/code actions (never
  claimed; the client consumes hover, definition, references and document symbols); Node
  conditional breakpoints, source maps, evaluate; project templates for Android/Flutter;
  format/lint actions; debug adapters beyond Node/Python; Android SDK/device flows; SQL runner.
  (C/C++/Java/Go/Rust/PHP/Ruby templates now EXIST — see the rows above.) LSP adapters for C/C++ (clangd), C# (Roslyn), Java (JDT), Go (gopls),
  Rust (rust-analyzer), Vue/Svelte; formatter/linter actions; debug adapters beyond Node/Python;
  Android SDK/device workflows; a SQL runner.

## Sessions 39–43 additions (2026-10-30)

- **Compiled-task refusals are named.** Before spawning, `CodeTaskService` resolves a bare
  executable against the composed PATH; when it is absent the run fails with
  `missingTool` and the exact sentence `<tool> was not found on PATH.` — no generic
  "process could not start" and no fake pass. Verified for `cargo`, `go`, `mvn`, `cmake`,
  `flutter` and `adb` in `tests/e2e/compiled-refusal.spec.ts` (the test tolerates a machine
  that HAS the tool and then requires a real terminal state).
- **Android/Flutter never claim ready from a JDK alone.** The environment model has no
  Flutter/Dart or Android SDK tool id, so their build/run/test capability stays
  `needs-toolchain` even when `jdk` is healthy (`language-capabilities.test.ts`). The real
  SDKs/adb/emulator remain **BLOCKED** on this machine.
- **C/C++, Java, Rust, Go** keep their detection, project templates, LSP adapter entries and
  generated tasks; execution is still **BLOCKED** because no compiler/JDK/cargo/go exists
  here. The refusal path above is the verified behaviour.
- **TextMate grammars** and the **opt-in Tier 1 host** are described in the rows above.
- **Cloud computers** are a local pairing state machine plus device identity; `connect()`
  refuses with `E-CLOUD-NO-RELAY` because no relay exists. Nothing is presented as a remote
  computer.

## Session 25 addition — contextual Project menu (2026-11-02)

The Code command strip now exposes a compact **Project** menu derived from the real adaptive
workspace profile: Build (real `BuildScheduler` / managed task), Tests (real suite discovery, then
`tests.start` for runnable suites or an explicit refusal), Run and Debug (real Debug panel), Android
(Android/SDK/device panel) and Designer (HTML/CSS designer). A Node project's Build was verified
end-to-end writing the real `dist/marker.txt`; Debug routing was verified.

This is **not** a language-row upgrade: it does not install missing SDKs, add per-language run
configuration editing, or make C/C++/Java/Go/Rust/Android/Flutter execution work on this machine.
Those rows remain blocked exactly as above; the menu only exposes operations the detected project
and installed toolchains can actually perform, and hides or refuses the rest.

## Session M addition — workspace task and Node launch configuration (2026-11-03)

`.vscode/tasks.json` `type: "process"` tasks now execute through the managed task runner with
workspace trust, confined cwd/env and an allowlisted variable subset; shell tasks, dependency graphs
and background readiness are refused and listed as notes. `.vscode/launch.json` maps Node/pwa-node
launch configurations to the real `node-inspector` adapter and runs `preLaunchTask` through the same
runner before launch; a failed task blocks debugging. Python/.NET/C++/Flutter launch mappings,
attach configs and env/runtime options are not implemented. None of this changes the language rows
above: C/C++/Java/Go/Rust/Android/Flutter execution remains toolchain-blocked.

## Session N addition — dependency tasks, Python launch and Node attach (2026-11-03)

`.vscode/tasks.json` now executes process/shell graphs through the managed runner: `dependsOn`
(sequence or parallel), cycle/missing-label refusal, failure/cancellation propagation, background
readiness markers, reviewed shell execution and four built-in problem matchers. `.vscode/launch.json`
now maps Node attach (validated loopback only) and Python/debugpy launch (program/args/cwd/env/
pythonPath/justMyCode/preLaunchTask) to real adapters. Real E2E evidence: task order/readiness/
problems/shell approval, Node attach survival, Python breakpoint + `answer=42`, and grounded AI
activity rows.

Still not mapped: .NET/C++/Flutter launch.json configurations (their dedicated services remain),
Python attach, source maps/runtimeExecutable, compounds. C/C++/Java/Go/Rust/Android/Flutter
execution and debugging remain toolchain-blocked as stated above.

## Session O addition — readiness center, Python attach and task identity (2026-11-03)

The Languages panel now renders a per-language **readiness** card from the real probes already in
the product: environment toolchains, IDE/LSP adapters, `dap.dotnetStatus`, `dap.nativeStatus`,
`android.status` and `flutter.status`. A missing SDK/runtime is named individually; a runtime is
never promoted to an SDK; the card is withheld while the environment probe is still running. The
action opens the existing Environment surface or the official setup page — SXCLAW never installs
without approval.

`.vscode/launch.json` now also supports genuine **Python attach** to an external loopback debugpy
listener (real breakpoint/variable acceptance, safe detach). Task discovery exposes stable
`data-task-id`/`data-source` identity, `task:<id>` cross-source dependencies and ambiguity refusal
for label references. C/C++/Java/Go/Rust/Android/Flutter execution and debugging remain
toolchain-blocked as stated above.
