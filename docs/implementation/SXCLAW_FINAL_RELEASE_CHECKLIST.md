# SXCLAW — Final Release Checklist

**Candidate `0.1.0-rc.ab.5` · Session AF certification · 2026-11-07**

Every line carries its state. This checklist is honest: BLOCKED stays BLOCKED.

## Source and build

- [x] Source freeze manifest recorded and verified unchanged through the accepted chain
      (`a841ca24…2cf0ea`, 1,544 inputs — `session-af-evidence/final-af/source-hashes.json`)
- [x] Typecheck exit 0
- [x] Unit **5,812 + 6 environment skips** (460 files + 4)
- [x] Build exit 0 (incl. task-job helper provenance compile)
- [x] Redaction gate exit 0 (108 files, 0 matches)
- [x] Source Electron **176 / 9 environment skips / 0 failed / 0 flaky**
- [x] Visual **23/23**, zero baseline approvals
- [x] Calibration **PASS — gates earned** (62 declared-oracle cases, precision 1.000)
- [x] PRD structure 115/30 (structure only, not acceptance)

## Packaged application

- [x] Real `SXCLAW.exe` generated (SHA-256 recorded; whole `win-unpacked` required)
- [x] Launches without dev server / source tree / dev env vars
- [x] **93 packaged tests passed, 0 failed/skipped/flaky** (editor, AI cycle, extensions, toolchains,
      multi-window, accessibility, crash recovery)
- [x] Monaco workers (5 handshakes), native SQLite/ONNX/PTY loads verified
- [x] Renderer-crash auto-reload + hard-kill relaunch journeys pass (source + packaged)
- [x] 114 ASAR bundles byte-match rebuilt output; 326 artifact hashes; task-job provenance verified
- [x] Package scan: no credential-shaped values, no dev paths, no maps/tests/canaries

## Installer and trust

- [x] NSIS installer artifact generated and hashed (`SXCLAW-0.1.0-rc.ab.5-x64-unsigned.exe`)
- [ ] **Installation / launch / uninstall executed** — BLOCKED (needs an authorized disposable
      Windows environment)
- [ ] Upgrade persistence executed — BLOCKED (same)
- [x] Signing status truthfully reported (**NotSigned** — no certificate exists; nothing invented)
- [x] No auto-update channel, publication or distribution configured

## Supply chain

- [x] Shipped-package inventory + lockfile build inputs + bundled-runtime hash receipts
- [x] CycloneDX SBOM (manifest-derived; scope limits documented)
- [x] License notices collected; **ONNX license text + full binary/transitive review OPEN**
- [x] Static secret scan of the actual package: clean (5 canaries armed)
- [ ] Current vulnerability advisory review — OPEN (no automatic updates performed)

## Runtime acceptance matrix (through the packaged app)

- [x] Core IDE: 10/10 (AE-DESK/PROJ families)
- [x] AI coding: 12/12 incl. approved-edit → real MSVC build → CTest
- [x] Extensions: 11/11
- [x] C++ build/run/CTest: real; Node/Python run/debug: real
- [ ] C++ native debugger / clangd — **BLOCKED** (no adapter; Stage 1 plan)
- [ ] .NET build/tests/managed debugger — **BLOCKED** (no SDK; Stage 2 plan)
- [ ] Android build/emulator/deploy — **BLOCKED** (no JDK/SDK; Stages 3–4 plan)
- [ ] Flutter run/debug/Hot Reload/tests — **BLOCKED** (no SDK; Stage 5 plan)
- [ ] Device/emulator ownership — **NOT TESTED** (no device)

## Documentation

- [x] User guide, developer guide, troubleshooting, backup/recovery
- [x] Release notes, known limitations
- [x] Final report, acceptance map, security sign-off, release verdict
- [x] Attempt history retained (all failed runs + fixes across AA–AE)

## Verdict

**CONDITIONAL GO — local unsigned technical preview** (every automatable gate green; limitations
explicit). **NO-GO for public/Stable v1.0 distribution** until the BLOCKED rows close: authorized
installer/uninstall testing, signing + update trust, notice/advisory completion, and the blocked
runtime acceptances. See `SESSION_AF_RELEASE_VERDICT.md`.
