# Session AF — Source Integrity certification

**2026-11-07 · Final source freeze and build identity for the certified candidate.**

## Final source freeze

| Field | Value |
|---|---|
| Identity (SHA-256 of sorted manifest) | `a841ca24d1b5d90d4c995cfc62dffb91e5731d3338149ab8f126ada18c2cf0ea` |
| Inputs | **1,544** files: all source/test/script files under apps/packages/services/tests/scripts, root build/package/test configuration, task-job C# source, branding, bundled-runtime inputs |
| Excluded | node_modules, out, dist, .git, test-results, playwright-report, symlinks, generated task-job.exe (hashed separately as an artifact) |
| Pre-chain freeze | exit 0 (session-af-evidence/final-af/commands.json, first receipt) |
| Post-chain verify | exit 0 — **zero changed, zero removed** through the entire accepted 12-gate chain |
| Manifest | `session-af-evidence/final-af/source-hashes.json` |

## Build identity

| Field | Value |
|---|---|
| Product / internal name | SXCLAW / `openassist-desktop` |
| Version | `0.1.0-rc.ab.5` (Windows numeric 0.1.0.0) |
| Channel | unsigned-internal-candidate (local only, no publication) |
| Platform | win32 x64, Windows 10 19045 |
| Node / Electron / builder | 24.20.0 / 44.1.1 / electron-vite 5.0.0 + electron-builder 26.15.3 |
| Toolchain (real C++ runs) | MSVC 14.44.35207 (compiler version 19.44), CMake 3.31.6-msvc6 |
| Git | unborn `master`, 0 tracked files, 32-byte index — **no commit identifier exists; none invented** |

## Integrity verifications performed

1. **Source freeze** — hashes identical before and after the accepted 12-gate chain (including the
   docs written after it: docs/ is outside the manifest scope and was never claimed otherwise).
2. **Packaged-vs-source byte equality** — all 114 JavaScript bundles inside `app.asar` hash-match
   the freshly rebuilt `out/` tree; zero mismatches.
3. **task-job provenance** — the shipped `resources/task-job.exe` matches the SHA-256 of the
   compiled artifact recorded at build time, and its C# source matches the frozen manifest.
4. **ASAR package manifest** — `package.json` inside the archive carries exactly the candidate
   version; no unauthorized fields.
5. **No Git mutation** — unborn HEAD, 0 tracked files, 32-byte index unchanged; all pre-existing
   pack/temp objects preserved.

## What this certification does NOT cover

Byte-for-byte installer reproducibility (NSIS embeds timestamps); the packaged app was verified
functionally, not rebuilt twice for byte comparison; the Git object store's pre-existing temporary
entries remain unrecovered (per the standing protection policy).
