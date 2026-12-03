# Session AD — release-blocker ledger and burn-down

**2026-11-06 · One authoritative ledger, built from the AC handoff, actual source and this session's
evidence. Burn-down at the bottom. Environment blockers are not product defects unless the product
mishandles them — every refusal journey for an absent tool passes.**

## P0 — security / data loss

| ID | Feature | Status |
|---|---|---|
| P0-1..n | (none) | **No known P0 open.** AI approval gates, source-revision guards, cross-window refusal, extension sandbox, secret redaction, packaged startup all verified in the final suites. Nothing regressed this session. |

## P1 — critical product workflow

| ID | Feature | Root cause / blocker | State at AD start | State now | Evidence |
|---|---|---|---|---|---|
| P1-1 | AI edit → build → test cycle never proven end-to-end | No journey connected inline approval to a real compiler run | Gap (not a defect) | **CLOSED** — new journey passes in source AND packaged app | `session-ad-evidence/ai-build-source-attempt8.log`, `ai-build-packaged.log` |
| P1-2 | Calibration gates never earned (19/60) | Corpus too small; growing it honestly required hand-labelled declared-oracle cases | INSUFFICIENT-EVIDENCE | **CLOSED** — 62 cases, all gates MET, verdict PASS | `npm run calibration` receipt below |
| P1-3 | C++ native debugging (AC-CPP-06..09) | No lldb-dap/gdb on machine | BLOCKED | BLOCKED (unchanged; Stage 1 plan) | `SESSION_AC_INSTALLATION_APPROVAL.md` |
| P1-4 | clangd C++ intelligence | clangd absent | BLOCKED | BLOCKED (unchanged; Stage 1) | same |
| P1-5 | .NET build/run/test | Runtime 9.0.7 only; no SDK | BLOCKED | BLOCKED (unchanged; Stage 2) | same |
| P1-6 | Managed debugging | No NetCoreDbg/vsdbg | BLOCKED | BLOCKED (unchanged; Stage 2) | same |
| P1-7 | Android build (JDK/SDK/Gradle) | All absent | BLOCKED | BLOCKED (unchanged; Stage 3) | same |
| P1-8 | Android emulator/deploy | No emulator/image/AVD | BLOCKED | BLOCKED (unchanged; Stage 4) | same |
| P1-9 | Flutter run/debug/Hot Reload | No Flutter/Dart SDK | BLOCKED | BLOCKED (unchanged; Stage 5) | same |

## P2 — material gaps carried forward

- ONNX license text + broader binary/transitive notice inventory (AB supply chain).
- Installer execution/upgrade/uninstall acceptance needs an authorized disposable Windows environment.
- Signing/update trust decision.
- Packaged malformed/forged-IPC adversarial matrix depth (source-level coverage exists; deeper packaged matrix listed in `remaining-acceptance.md`).
- Device/emulator ownership test needs a real device (after Stage 4).
- M11 additionally needs debugger POC/implementation; M10/VAVD-M5, Flutter M12 need real runtimes.

## Burn-down summary

| Metric | AD start | AD end |
|---|---|---|
| Known P0 | 0 | 0 |
| P1 product-workflow gaps resolvable without installs | 2 | **0** |
| P1 environment-blocked (need user-authorized installs) | 7 | 7 (plans ready; nothing installed) |
| New regressions introduced this session | — | 0 (full final chain clean) |

Journey-fix history (all retained): `ai-build-source.log` attempt 1 (missing disclosure click),
attempt 2 (CTest selector misaligned), attempt 3 (missing workspace-trust step — real product
refusal in a read-only workspace), attempt 4 (fixture LNK2019 — my test.cpp was wrong, the linker was
right), attempt 5 (duplicate block syntax), attempt 6 (Explorer not reopened), attempt 7 (CTest
"(Not Run)" — add_test referenced a target the target-scoped build never builds). Final: attempts
8 (source) and the packaged run pass. Every failure was diagnosed to root cause; none was retried
blindly, and two of them (trust refusal, linker error) were the product and toolchain being **right**.
