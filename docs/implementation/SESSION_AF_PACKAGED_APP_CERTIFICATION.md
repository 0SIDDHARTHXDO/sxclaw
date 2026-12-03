# Session AF — Packaged application certification

**2026-11-07 · The certified executable: `release/session-ab-rc5/win-unpacked/SXCLAW.exe`
(245,289,984 bytes, SHA-256 `449eac96…4706`, unsigned). The whole `win-unpacked` tree is required.**

## Certification run

`session-af-evidence/final-af/commands.json` → `packaged: 0` — **93 journeys passed, 0 skipped,
0 failed, 0 flaky (21.6 min)** via `playwright.packaged.config.ts`, which:

- launches the **actual executable** with a disposable `--user-data-dir` profile as cwd,
- passes **no source-tree app argument**, no Vite server, and strips dev/test renderer overrides,
- asserts `isPackaged === true`, executable path, ASAR renderer URL, and isolated userData.

## What was verified inside the packaged app

| Area | Evidence |
|---|---|
| Startup | packaged-startup journey: auth gate → offline entry → workbench; no dev env vars |
| Runtime hydration | real bundled-runtime setup job completes; Continue flow exercised |
| Native modules | better-sqlite3, onnxruntime-node, node-pty load and execute in the packaged process |
| Monaco | 5 worker categories (editor/JSON/CSS/HTML/TS) complete real initialization handshakes |
| Files | open/edit/save exact disk bytes; restart restores workspace/tabs; conflicts guarded |
| AI | exact endpoint/model routing to a loopback fixture; streaming; cancellation; inline red/green; hunk approval; multi-file; stale/dirty/traversal refusals; **AI edit → real MSVC rebuild → run 43 → CTest** |
| Extensions | VSIX install → permission review → activation → tree/commands/webview → disable/uninstall cleanup; host crash containment |
| Multi-window | independent projects/toolchains/AI/extension state; closing one preserves the other's debugger |
| Toolchains | MSVC validate/persist; Ninja Debug/Release; CTest; presets; honest refusals for absent SDKs |
| Accessibility | keyboard/focus, contrast, 125–200% scaling, forced colors, semantics |
| Recovery | renderer crash → auto-reload (product-log evidence); hard-kill relaunch restores state |

## Explicitly not part of this certification

- The installer artifact was **never executed** (see `SESSION_AF_INSTALLER_VERIFICATION.md`).
- No live hosted-AI provider, live Open VSX download, or real device was used — controlled fixtures
  only, clearly separated.
- Clean-machine/cold-boot behavior was not tested (no disposable OS environment authorized).

## Runtime identity recorded

`app.getVersion()` = `0.1.0-rc.ab.5`; `app.isPackaged = true`; `app.getAppPath()` inside
`app.asar`; renderer loaded from `file:///…/app.asar/out/renderer/index.html`; cwd = the disposable
profile (not the source tree). Full identity JSON: `session-ae-evidence/final-ae/packaged.json`
(same executable) and the AF chain receipts.
