# Session AA — zero-manual-install toolchains, one model-setup surface, trust on open

Three dead ends were reported from real use. Each is fixed at the cause, not by rewording the error.

## 1. "Running .cpp files has no single-file runner" → the compiler is installed for you

| Layer | Change |
| --- | --- |
| `apps/desktop/src/main/language-toolchains.ts` | `detectWorkspaceToolchains(root)` reads a folder's root manifests and returns the toolchains it needs (`package.json`→node, `pyproject.toml`/`requirements.txt`→python, `*.csproj`/`*.sln`→dotnet, `CMakeLists.txt`→cpp+cmake, bare `*.cpp`→cpp, `Cargo.toml`→rust, `go.mod`→go, `pom.xml`/`build.gradle(.kts)`→java, `pubspec.yaml`→flutter, `composer.json`→php, `Gemfile`→ruby). `ensureForWorkspace(root)` probes each and installs the missing ones, gated by the persisted `languages.autoInstall` setting. |
| `apps/desktop/src/main/index.ts` | Called on every folder open, both paths: the workspace picker and `code.openFolder` (including the folder opened from inside the IDE). Project creation already calls `ensureForTemplate`. |
| `LanguageToolchainService.onChange` | Every lifecycle point (queued, starting, phase change, installer output, success, unverified, failure, cancel, timeout) now emits one coalesced `language:event` (250 ms) carrying the full, schema-validated list. Progress is the installer's own output lines plus the phase — no invented percentages. |
| `apps/renderer/src/components/ToolchainBanner.tsx` | Mounted above every section, so an install started by opening a folder is visible in the Agent section too, with the phase label and a working **View** target. |
| `CodeEditorHost` run-error bar | **Install toolchain** action when the refusal names a missing runner; it clears the error and opens the Languages surface. |

`ready` still requires a real version probe to answer. Everything else stays `missing`, `broken`,
`unverified` or `outdated`.

## 2. "Set up a model" did nothing → one dialog, shared by Agent, IDE and inline AI

Root cause: three separate affordances. The status card switched an invisible/collapsible right-panel
tab, the composer label was a `<span>`, and CODE printed "add a provider in Settings" in a section with
no Settings route.

- `ModelSetupDialog.tsx` is mounted at the app root and raised by `openModelSetup()` on the shell store.
  It hosts the real `ProviderSettings` form, re-reads `providers.list()` while open, and is reachable
  from the composer chip, the home status card, the CODE AI dock, the in-editor agent panel.
- `ProviderSettings` announces `openassist:providers-changed` on create/update/discover/verify/delete;
  the CODE AI store refreshes its model list on that event, and `CodeChatService.listModels` already
  defaults to the verified default of the default provider — so the model configured in the Agent
  section is the model the IDE uses, live, without a restart.

## 3. Opening a folder asks about trust once

`askWorkspaceTrust` shows a native "Trust this folder / Do not trust" question (default and cancel =
do not trust) the first time a folder is opened, persists the answer with a bounded map, and is
skipped under `OPENASSIST_E2E=1`. It runs from both open paths. The run-error bar's **Trust workspace**
action performs the real trust write and the trust bar re-reads it.

## 4. The typecheck wall

`node_modules/@openassist/*` workspace links were missing, which produced 956 phantom `TS2307` errors
across the monorepo. Restoring the links plus adding the missing `env.languageToolchains` bridge
methods to `shared-contracts` brought both configs to **0 errors**.

## Evidence

- `npx tsc -p tsconfig.node.json --noEmit` → 0 errors
- `npx tsc -p apps/renderer/tsconfig.json --noEmit` → 0 errors
- `npm run build` (electron-vite, main + preload + renderer) → built, exit 0
- `vitest run` → 470 files passed, 6 skipped, 0 failed (5,935 tests)
- **Full `playwright test` → 180 passed, 21 skipped, 0 failed, exit 0 (21.5 min)**; the 21 skips
  are the by-design ones (native MSVC installer, CTest cancellation, debugpy absent, packaged-only).
- New unit tests: `apps/desktop/src/main/language-toolchains.test.ts` (16, real manifests on disk,
  plus template→toolchain coverage against the contract enum),
  `apps/renderer/src/store.modelSetup.test.ts` (2)
- New real-app journeys: `tests/e2e/model-setup-and-toolchains.spec.ts` (3 passed) — the composer
  dialog opens the real provider form; Settings › Environment opens on Languages with probe-backed
  rows; a run refusal offers **Trust workspace** then **Install toolchain** and reaches the surface.
- Existing journeys that touch these surfaces all still pass: `run-file`, `environment-install`
  (now names the Runtimes section explicitly, since Environment opens on Languages),
  `languages`, `toolchain-selection`, `agent-response`, `session-w-dotnet`, `lsp`, `lsp-features`,
  `visual-baseline`, `auth-site`, `tests/ui/screens`.

## Packaged build (the real installer)

`npm run package` → `release\SXCLAW Setup 0.1.0.exe` (259 MB, unsigned — supply your own certificate
env vars to sign). Unpacked app: `release\win-unpacked\SXCLAW.exe`.

First packaged attempt against the previous build: **81 passed / 11 skipped / 1 failed**. The failure
was real and mine: `packaged-startup.spec.ts` deliberately launches the exe with every `OPENASSIST_*`
variable stripped, so the new first-open trust question appeared, and because the open handler
**awaited** the native message box the journey hung for its full 180 s timeout and the app was killed
mid-`openFolder`. Fixed at the cause:

- the trust question is now raised **alongside** the open, never in front of it
  (`void askWorkspaceTrust(...)`), with a one-question-at-a-time guard and the answer still persisted;
- `ensureForWorkspace` / `ensureForTemplate` swallow and log their own probe failures, and the call
  sites `.catch()`, so a version probe can never reject into an unhandled rejection.

Rebuilt and re-verified on the new exe: `packaged-startup.spec.ts` + the three new journeys → 4/4 passed
in 1.5 min. Then the **full packaged suite against the shipped executable**:

- **85 passed, 11 skipped, 0 failed, exit 0 (30.2 min)** — 96 journeys (93 + the 3 new ones, now part
  of `playwright.packaged.config.ts`).
- Installer SHA-256: `695d1258d2d0b286de9929972ad8e9e3012983a1a08abe20a10c3604bdf8957c`.

### Environment repairs made to get a clean run (not product changes)

- The Playwright-managed Chromium download cannot be extracted on this machine (a 108 MB zip
  extracts ~2 files and stalls), so 17 browser-based journeys failed with
  "Executable doesn't exist". `playwright.config.ts` now falls back to the installed Chrome when the
  managed binary is absent; CI downloads the browser and keeps the default path.
- The `%TEMP%\sxclaw-lsp-real` TypeScript LSP fixture (documented in the test headers) was absent, so
  the language-server journeys skipped and `visual-baseline.spec.ts:165` failed by design. Restored
  with the documented command: `npm install --prefix %TEMP%/sxclaw-lsp-real
  typescript-language-server@5 typescript@5.9.3 --no-save`.
- `agent-response.spec.ts`'s composer-overlap measurement used a fixed 300 ms settle and read a
  mid-scroll frame under full-suite load (10.3 px, passes standalone). It now polls the same
  condition — the assertion is unchanged, only the wait is honest about async settling.
