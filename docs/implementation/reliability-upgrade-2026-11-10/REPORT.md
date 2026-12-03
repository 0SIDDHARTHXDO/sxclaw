# SXCLAW reliability upgrade — implementation and acceptance

This report concerns the `reliability-rc22` candidate built from `D:\NEWAP`. It does **not** claim that every feature in the larger product vision is complete. Existing installed SXCLAW and real user projects were not replaced during this pass.

## Candidate

- Installer: `D:\NEWAP\release\reliability-rc22\SXCLAW-0.1.0-rc.reliability.22-x64-unsigned.exe`
- SHA-256: `4c1cfbca62d41ef2b32e835a01dbe494e2081b26d782f0821e3984139ebb8405`
- Size: 210,902,804 bytes (about 201 MiB).
- Direct-run app: `D:\NEWAP\release\reliability-rc22\win-unpacked\SXCLAW.exe`; the whole directory is required.
- Installed copy was **not updated**. Candidate tests used disposable profiles.


## Implemented

### Consistent custom selection UI
- Reused and hardened Select/Menu primitives; `NativeSelect` preserves existing option data and event conversions without rendering native select menus.
- Global AST inventory: zero native `<select>` controls in renderer source.
- Dark popup surfaces, grouped/searchable options, disabled/selected states, keyboard navigation, IME-friendly input, modal-local portals, viewport placement, exit animations and focus restoration.
- Real browser fixtures cover numeric/multiple/form semantics, modal search/Escape/Tab, long-list scroll/reopen and nested menus.

### Chat and IDE
- Ordinary IDE Chat sends directly; optional context review remains available. No implicit active-file/project upload for ordinary conversation.
- Model picker includes configured defaults and cached models by provider/model identity; switching chat model does not rewrite the provider default.
- Explicit Fetch models and manual model entry; no mandatory generation verification.
- Chat/Plan/Code/Debug profiles; profile permission ceilings are separate from action approvals.
- Declared-capability reasoning controls and provider transport mappings. Unknown provider support remains provider-default; no fabricated support from model names.
- Real text/source/Markdown/JSON/CSV attachment contents and immutable selected references reach model context. Supported image bytes require declared vision support. Unsupported binary documents show unavailable-context diagnostics, not guessed contents.
- Hash-checked/session-confined attachment storage, redaction, budgets, bounded recent context and message-specific persisted errors.
- Protocol handling supports legal null fields, JSON completions, final markers and usage tails. Truncated/invalid streams retain partial text and fail honestly. No blanket malformed-event skipping or false completed status.

### Coding and desktop tools
- Coding bridge includes guarded web/documentation search, browser reading, project task discovery, diagnostics/symbol/reference queries and debug status, alongside existing patch review and task execution.
- Exact window/user/workspace rechecks before and after approvals. Coding browser sessions are owner-bound; SDK activity cancels on revocation/sign-out.
- Primary display capture matches display identity and applies DPI/masking correctly. Desktop duration/step budgets are explicit; pause/resume/completion are event-driven.
- Legacy desktop raw code-write/shell paths no longer bypass Code review. Emergency Stop and app/screen consent remain enforced.
- Fixed debugger completion preceding stdout/stderr drain. Terminal shutdown now waits for native exit even after UI sessions are removed.

### Project setup without winget
- Trust, install approval and licence acceptance are distinct. Opening/creating a project no longer automatically queues machine installations.
- Dedicated project-bound review/approve/status/cancel service and permanent Project setup entrypoint.
- Vetted Windows x64 portable packages: Node 24.22.1 (npm checked), Temurin JDK17/21, .NET SDK8.0.427 and CMake4.4.5; existing Gradle8.9 and Android command-line bootstrap.
- Official pinned SHA-256/SHA-512 sources, isolated downloads/extraction/probes, staged replacement, rollback, retained verified archives and same-session healthy reuse.
- Project-only environment composition; no system PATH mutation.
- Android template aligned with a documented AGP/Gradle/JDK/API tuple; reviewed pinned wrapper-properties repair. Device/emulator prerequisites are reported separately.
- Corrected Open VSX Popular search to use `downloadCount`; empty query browsing remains enabled.

### Local history and motion
- Indexed cursor pagination for Chat/IDE sessions and messages, stable ordering, lazy older-message loading and windowed history lists.
- Rename/archive/delete actions return real success; failed mutations retain rows. Conversation deletion only removes its unreferenced managed attachment files, never project files.
- Local history remains shared across app accounts within the same Windows profile, with explanatory copy.
- 96 named reusable motion presets and bounded activity accents. This is a catalog, **not 96 separately wired or concurrent animations**. Reduced motion is static; inactive/hidden surfaces pause.

## Verified evidence

All logs are under `docs/implementation/reliability-upgrade-2026-11-10/`.

| Check | Observed result |
|---|---|
| Complete `npm run check` | PASS; typecheck, unit tests, build, redaction and calibration, `ready-check.log` |
| Final full unit suite | 6,196 passed, 18 skipped, 0 failed (hardware/network opt-ins account for skips) |
| Global native-select AST gate | PASS: zero native controls |
| Custom-select GUI | 4/4 PASS, `select-gui-3.log` |
| Model/direct IDE chat GUI | 2/2 PASS, `chat-ide-gui-2.log` |
| Multi-window + setup + model/context GUI | 14/14 PASS, `multiwindow-final.log` |
| Optional context review/model switch GUI | 2/2 PASS, `ai-context-gui.log` |
| Accessibility/scaling/streaming typing GUI | 6/6 PASS, `typing-accessibility.log` |
| Project portable/approval/composer focused tests | 36/36 PASS, `setup-integration.log` |
| Real isolated JDK21 acceptance | PASS: 205,421,281 verified bytes; staged/committed native java+javac; decline no download; no repeat install; owner invalidation; temp cleanup succeeded |
| Exact packaged candidate | PASS: 22 passed, 1 skipped, 0 failed (7.3m); `packaged-console.log` |
| Dark popup visual check | PASS: charcoal RGB(32,35,41) and light text RGB(232,234,237) in both light/dark shells; `select-visual.log` |

Failed attempts were retained, including migration expectation mismatches, legacy E2E setup assumptions, debugger output race and native terminal worker crash. Passing reruns are not presented as proof that all native dependency hazards disappeared.

## Remaining / not claimed

1. **Not universal automatic installation.** Full Python/pip/venv, GCC/MSVC, Rust/Go/PHP/Ruby/Flutter installers are not completed in this pass. Unsupported rows are explicit. CMake is not a compiler; .NET SDK presence is not workload/project-restore readiness.
2. **Android end-to-end is incomplete.** Command-line bootstrap and reviewed SDK package plans exist, but package licence review/acceptance remains separate; no complete in-app automatic licence acceptance workflow. No full Gradle wrapper JAR/scripts generation, complete network-enabled dependency sync or real Android build/emulator acceptance is claimed.
3. **Primary screen only.** Selectable multi-monitor/window scope, continuous system-audio/video understanding and the user's full long-running Chrome/Notepad/Paint examples were not live-tested with a real model. No subscription/account-changing actions were performed.
4. **Native PTY risk remains.** A full-suite worker hit access violation `0xC0000005`; teardown ownership was fixed and later full suite passed. The installed node-pty native source has a suspected lifetime/concurrency defect; exact crash cause is not established by a crash dump. Do not claim it definitively cured.
5. **Reasoning support is declaration-dependent.** Conservative context estimates are not exact provider/multimodal tokenizers. No live private provider keys were exercised.
6. **History UI coverage.** Indexed pagination/actions are implemented; not every legacy history consumer is virtualized. No automatic retention deletion is enabled.
7. **Motion scope.** Only relevant catalog families are connected to current surfaces; the full 96-preset catalog is not 96 independent live interactions.
8. Installer remains unsigned. No automatic update feed, code signing, publication, commit or push was performed.

## Safety and data

- Database migration adds indexes only; existing backup-before-migration mechanism remains active and tested against WAL data.
- Tests use disposable profiles/workspaces. Real JDK acceptance used an isolated temp store; no global PATH/registry/system install or Android licence acceptance.
- App installation/update is a separate explicit step after candidate acceptance. Active work should be saved and the app closed safely, never force-killed merely to install.
