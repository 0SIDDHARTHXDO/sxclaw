# Session AF — final release verdict

**Date: 2026-11-07 · Session AF — Final v1.0 Release Certification**

## Decision

| Scope | Verdict |
|---|---|
| **Core Windows AI-Native IDE — local unsigned technical preview** | **CONDITIONAL GO** |
| **Full multi-language v1.0 stable release (public distribution)** | **NO-GO** |
| **v1.0 "Stable" label** | **NO-GO** |

## Evidence basis (all from `session-af-evidence/final-af/commands.json` — 12/12 exits 0)

| Mandatory requirement (directive §26.A) | State |
|---|---|
| Genuine packaged executable works | **PASS** — 93/93 packaged journeys on the real `SXCLAW.exe`; launch, workbench, no dev dependencies |
| Core source editing/saving works | **PASS** — exact disk bytes, conflicts, restoration, 30 tabs |
| No unresolved P0 data-loss defect | **PASS** — none known; crash/hard-kill recovery proven (saved bytes intact) |
| No unresolved P0 security defect | **PASS** — none known; approval gates, sandbox, redaction, confinement re-verified |
| AI source approval enforced | **PASS** — inline red/green, hunk approval, stale/dirty refusal (packaged) |
| Supported provider routing works | **PASS** — exact endpoint/model, no fallback (packaged, loopback fixtures) |
| Supported VSIX lifecycle operational | **PASS** — install→review→activate→GUI→uninstall cleanup (packaged) |
| Multi-window ownership correct | **PASS** — isolation journeys (packaged) |
| Mandatory regression gates pass | **PASS** — 12/12 exits 0, 0 flaky |
| Artifact integrity recorded | **PASS** — 326 hashes, 114 bundle byte-matches, provenance receipts |
| Actual limitations disclosed | **PASS** — 24 documented items, nothing minimized |

## Why CONDITIONAL GO (not GO)

The verified scope is the **core Windows IDE** running from the local unsigned build. These mandatory
items for a broader/stable release remain open:

1. **Installer execution/upgrade/uninstall** — BLOCKED (needs an authorized disposable Windows
   environment; the artifact exists and is hashed but was never run).
2. **Code signing + update trust** — BLOCKED (no certificate; `NotSigned`; no update channel).
3. **Supply chain** — ONNX license text, full binary/transitive review, current advisory sweep.
4. **Full multi-language runtime acceptance** — C++ native debugging, clangd, .NET SDK build/debug,
   Android build/emulator/deploy, Flutter run/debug/Hot Reload: all BLOCKED on absent external
   toolchains (staged plans ready; nothing installed without authorization).
5. **Clean-machine / cold-boot / long-duration soak** and screen-reader-level accessibility — not
   performed; automated scopes only.

## Why not NO-GO

Every NO-GO trigger in the directive is absent: no known source-corruption risk, no unapproved-write
path, no credential leakage, no IPC/permission-boundary failure, the packaged app launches reliably
(93/93), saving is reliable, the extension sandbox holds, multi-window ownership holds, and the
mandatory evidence exists — with the remaining gaps **explicitly classified** rather than hidden.

## Approved / rejected scope

- **Approved for the declared preview scope:** local use of the unpacked candidate — editing, saving,
  AI-assisted coding with approval gates (loopback fixtures), C++ build/run/CTest (MSVC), Node/Python
  run/debug, extensions lifecycle, multi-project windows, crash recovery.
- **Not approved / unverified:** public or signed distribution, v1.0 Stable label, installed-app
  claims, Android/.NET/native-debugger/Flutter runtime claims, hosted-account sign-in, universal VS
  Code compatibility.

## Required next actions (owner: project user)

1. Authorize install stages (per `SESSION_AC_INSTALLATION_APPROVAL.md`) to unblock the 21 BLOCKED
   runtime rows; after any install, run the exact blocked cases and re-freeze.
2. Authorize a disposable Windows environment for installer/upgrade/uninstall acceptance.
3. Provide signing credentials or decline; decide update-channel trust model.
4. Complete ONNX notice/advisory review (engineering + legal).
