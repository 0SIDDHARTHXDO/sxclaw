# SXCLAW — Developer Guide

**Repository:** Electron 44 + React 19 + TypeScript monorepo at the repository root
(`apps/desktop` main process, `apps/renderer` UI, `packages/*` shared services, `services/*`).

## Commands

| Purpose | Command |
|---|---|
| Typecheck (all workspaces) | `npm run typecheck` |
| Unit tests (Vitest) | `npm test` |
| Production build (incl. task-job helper) | `npm run build` |
| Secret scan of shipped bundles | `npm run redaction-gate` |
| Source Electron E2E (Playwright) | `npx playwright test --reporter=line` |
| Visual baseline comparison | `npm run visual:compare` |
| Verifier calibration | `npm run calibration` |
| PRD structure coverage | `npm run prd:coverage` |
| Local Windows candidate build | `node scripts/build-windows-candidate.mjs <evidence-dir>` |
| Packaged-app acceptance suite | `SXCLAW_PACKAGED_EXECUTABLE=<exe> node node_modules/playwright/cli.js test --config playwright.packaged.config.ts` |
| Package ASAR audit | `node scripts/audit-package-contents.mjs <asar> <out.json>` |
| Full candidate audit (SBOM/notices/scan) | `node scripts/audit-windows-candidate.mjs <win-unpacked> <out-dir>` |
| Source freeze manifest | `node scripts/release-source-manifest.mjs <out.json>` / `--verify <manifest>` |
| Final full chain (all gates + packaged) | `node scripts/verify-windows-candidate.mjs <evidence-dir> <win-unpacked>` |

## AH engineering checkpoint

Current evidence and limitations are in SESSION_AH_CONTINUATION.md and SESSION_AH_MASTER_CAPABILITY_MATRIX.json.
Root Vitest now includes `services/**/*.test.ts`. Use unique output directories and preserve every failed attempt.
AH candidate was built with the merged config at `session-ah-titan-evidence/package-01/electron-builder.ah.json`,
not by overwriting rc5. Existing candidate scripts refuse an already-existing output; do not remove it to retry.

## Architecture

- **Main process** (`apps/desktop/src/main/index.ts`): privileged handlers first authenticate the
  live managed main frame at the configured renderer document, then bound payloads and validate
  channel schemas inside sender-derived scope. Native-owner approval responses cannot be supplied
  by another managed window. Managed tasks run through the Windows Job-Object
  launcher (`build/windows/task-job.cs` → `task-job.exe`, ADR-036): created suspended, assigned to a
  kill-on-close job, resumed; Stop = control-pipe EOF → whole job terminated; completion waits for
  real process close.
- **Preload** (`apps/desktop/src/preload/index.ts`): the only bridge; every channel zod-validated.
- **Renderer** (`apps/renderer/src`): zustand stores; AI inline red/green lives in the central
  Monaco host (`code/monaco-setup.ts`, inline preview components). Approval is the only write path
  (patch engine with source-hash/revision guards, atomic writes).
- **Extension host** (`out/main/extension-host.js` via utilityProcess): one utility process per
  extension, max 4 LRU, permission-gated, webviews opaque-origin and package-confined.
- **Gateway**: separate utility process (`SXCLAW Gateway`), health-broadcast, crash-counted.

## Security model

- Renderer is untrusted: allowlisted channels, bounded payloads, workspace confinement, approval
  gates for every write, secrets only in safeStorage-backed store, redaction on every log channel.
- Extensions: review-first install (`E-EXT-REVIEW-REQUIRED` for direct registry installs),
  per-extension permissions, bounded webview messages, no Node integration in webviews.
- Packaged startup ignores dev/test renderer overrides; Windows protocol registration is
  installer-owned (`packaged-startup.ts`).

## Verification layers

1. Unit (Vitest) → 2. Integration (production services + fixtures) → 3. Desktop E2E (source
Electron) → 4. External runtime (real MSVC/CTest/Node/Python) → 5. Packaged application
(`playwright.packaged.config.ts` against the real `SXCLAW.exe`, no dev server, no source-tree app
argument). Never claim a higher layer from a lower one.

## Packaging

`electron-builder.yml` (canonical) extended by `electron-builder.rc.yml` (candidate: unsigned, no
publish, per-user NSIS, version `0.1.0-rc.ab.x`). The task-job helper is compiled from C# by
`scripts/build-windows-task-job.mjs` using the installed .NET Framework compiler and shipped with a
source/compiler/binary hash receipt. ONNX/PTY/ripgrep binaries unpack; maps, tests and non-target
natives are excluded. Details: `WINDOWS_PACKAGING.md`.

## Known compatibility limits

Extension API subset (see `EXTENSION_COMPATIBILITY_MATRIX.md`); no signature-verified publishers;
no auto-update channel; hosted-account sign-in requires build configuration not present in the
unsigned candidate. AI routing is exact-model with no fallback; scheduled legacy model-only rows fail on ambiguity.
Calibration passes its 62 synthetic oracle cases but does not establish production accuracy (precision LB0.879).
Account-data isolation, browser request guards, Windows host scope and full physical voice acceptance remain open.
See AH security report before making feature or privacy claims.
