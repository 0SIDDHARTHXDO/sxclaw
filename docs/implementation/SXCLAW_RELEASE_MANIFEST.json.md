# SXCLAW — Release Manifest

**Generated: 2026-11-07 · Session AF final certification · all values from actual receipts**

## Release candidate artifacts

| Artifact | Path | Size (bytes) | SHA-256 | Signed |
|---|---|---|---|---|
| Windows executable | `release/session-ab-rc5/win-unpacked/SXCLAW.exe` | 245,289,984 | `449eac96930f2d6c3e131d762cef74b4ef3446a643ad0b45fa7b954c52ae4706` | **No** |
| NSIS installer (never executed) | `release/session-ab-rc5/SXCLAW-0.1.0-rc.ab.5-x64-unsigned.exe` | 209,881,763 | `10a767dda55a957723d16ae10f77d1db1347d14c9b1fa30d0d02e78938c124f5` | **No** |
| Application archive | `release/session-ab-rc5/win-unpacked/resources/app.asar` | — | see `session-af-evidence/final-af/artifact-manifest.json` (114 bundles byte-verified) | n/a |
| Windows task owner | `…/resources/task-job.exe` | — | `c52f82f5be8f38a5d87f3418c1d38bafd33d7fc2f1ed64cfddb5c0252083f351` (provenance receipt shipped) | No |

**Distribution rules:** whole `win-unpacked` directory required for the portable build. Installer was
generated locally and **never executed**. Both artifacts are unsigned — do not distribute externally
without signing and completing the open supply-chain items (`SXCLAW_KNOWN_LIMITATIONS.md`).

## Build identity

| Field | Value |
|---|---|
| Product / internal name | SXCLAW / `openassist-desktop` |
| Version | `0.1.0-rc.ab.5` (Windows numeric: 0.1.0.0) |
| Channel | unsigned-internal-candidate (local only) |
| Platform / arch | win32 x64 (Windows 10 19045) |
| Source identity | `a841ca24d1b5d90d4c995cfc62dffb91e5731d3338149ab8f126ada18c2cf0ea` (1,544 inputs, frozen + verified) |
| Packaging config hash | recorded in `session-af-evidence/final-af/artifact-manifest.json` |
| Electron / builder | 44.1.1 / electron-vite 5.0.0 / electron-builder 26.15.3 |
| Node / toolchain | Node 24.20.0; MSVC 14.44.35207 (compiler version 19.44) where real builds ran |
| Git | unborn `master` (no commit exists — **no SHA invented**); 0 tracked files; 32-byte index |
| Signing | **NotSigned** (Windows Authenticode receipts; `win.signExecutable: false`) |

## Final certification gates (session-af-evidence/final-af/commands.json — 12/12 exits 0)

| Gate | Result |
|---|---|
| Typecheck / Build / Redaction | exit 0 ×3 |
| Unit | **5,812 passed + 6 skipped** (460 files + 4 skipped; environment-gated real-* tests only) |
| Source Electron | **176 passed / 9 skipped / 0 failed / 0 flaky** (18.5 min) |
| Visual | **23/23**, zero approvals |
| Calibration | **PASS — gates earned** (62 declared-oracle cases, precision 1.000, false-completion 0.00%) |
| PRD | 115 groups / 30 backlog — structure only |
| Packaged executable | **93 passed / 0 skipped / 0 failed / 0 flaky** (21.6 min) |
| Artifact manifest | 326 files hashed; **114 ASAR bundles byte-match** rebuilt output; task-job provenance true/true |
| Freeze verify | exit 0 — source unchanged through the entire accepted chain |

## Verification summary (five layers, no layer-crossing claims)

| Layer | Status |
|---|---|
| Unit | 5,812 passed (0 product failures) |
| Integration | production services + controlled fixtures green |
| Desktop E2E (source Electron) | 176 journeys green |
| External runtime | C++ MSVC/CMake/CTest REAL; Node/Python run+debug REAL; C++ debug/clangd/.NET/Android/Flutter **BLOCKED** (tools absent) |
| Packaged application | 93 journeys green incl. AI→build→CTest, crash recovery, toolchains, multi-window |

## What this manifest does NOT claim

- No signing, publisher identity, SmartScreen reputation or update-channel trust.
- No installer execution, clean-machine, upgrade/uninstall acceptance.
- No live hosted-AI, Android/Flutter/native-debugger runtime acceptance.
- No full binary/transitive SBOM, ONNX license clearance, or current vulnerability sweep.
- Passing tests do not equal security certification or universal VS Code compatibility.
