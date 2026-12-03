# Session AC — release blockers

**2026-11-06 · Evidence-based. A tool being absent is an environment blocker, not a product defect,
unless the product mishandles its absence (all such refusal journeys currently pass).**

## P0 — release-blocking defects

**None known.** No source-corruption, unauthorized-write, credential-exposure, sandbox-escape,
launch-failure, or cross-window-boundary defect is known at this freeze. The 90-test packaged suite
and 182-test source suite are clean, and no open P0 was carried in from Session AB.

## P1 — major capability blockers (external toolchains; product code honest)

| # | Blocker | Unlocks | Plan |
|---|---|---|---|
| 1 | No LLDB-DAP/GDB adapter → C++ native debugging (AC-CPP-06..09) | Native breakpoint/stack/variables/step | Stage 1 (LLVM). Note: Windows LLDB-DAP + MSVC PDB support is partial — acceptance may still fail; record, don't promise |
| 2 | No clangd → C++ language intelligence (AC-CPP-10) | hover/definition/references/diagnostics | Stage 1 |
| 3 | No .NET SDK → C# build/run/test (AC-DOTNET-03..06) | genuine managed compile/run/test | Stage 2 (match fixture `global.json`) |
| 4 | No NetCoreDbg/vsdbg → managed debugging (AC-DOTNET-07..10) | managed breakpoint/inspect/step | Stage 2 |
| 5 | No JDK/Android SDK/Gradle → Android build (AC-ANDROID-01..05) | genuine APK build | Stage 3 |
| 6 | No Android Emulator/image/AVD → boot/install/launch (AC-ANDROID-06..10) | full device acceptance; M10/VAVD-M5 | Stage 4 (consent-gated AVD flow already in product) |
| 7 | No Flutter/Dart SDK → Flutter run/debug/Hot Reload/tests (AC-FLUTTER-01..10) | Flutter M12 | Stage 5 |

All are user-authorization gates (downloads, licenses, disk, PATH/registration side effects);
Session AC installed nothing. Details: `SESSION_AC_INSTALLATION_APPROVAL.md`.

## P2 — product completion gaps (engineering work, not installs)

| # | Gap | Where |
|---|---|---|
| 1 | Calibration corpus 19/60 — gates not earned. Real C++ runs are eligible corpus triples but were not hand-labelled into the declared-fixture corpus this session | `scripts/run-calibration.mjs`, `packages/computer-use/src/calibration-corpus.ts` |
| 2 | AC-WIN-05 device/emulator ownership untested (needs a real device session after Stage 4) | VAVD journeys |
| 3 | M10/VAVD-M5/M11/Flutter M12 remain incomplete even after installs: M11 needs debugger POC/implementation, not just an SDK | implementation roadmap |
| 4 | ONNX license text + broader binary/transitive notice inventory (carried from AB) | supply-chain report |
| 5 | Installer execution/upgrade/uninstall acceptance still requires an authorized disposable Windows environment (carried from AB) | `WINDOWS_INSTALLER_ACCEPTANCE.md` |
| 6 | Code signing / update trust (carried from AB; unchanged) | AB release readiness |
| 7 | Extended adversarial packaged IPC/forged-sender matrix (carried from AB; partially covered by source-level tests) | AB remaining-acceptance |

## Release scope verdict (per directive §24.2)

- **Core Windows IDE Release Candidate:** **CONDITIONAL GO** — real editor, tasks, AI approval, extensions,
  security, and the genuinely available runtimes (MSVC C++ build/test, Node, Python) verified, including
  through the packaged executable. Unsigned, local only; installer acceptance and notices remain open.
- **Full Multi-Language v1.0:** **NO-GO** — C++ debugging, .NET build/debug, Android, and Flutter runtime
  acceptance are all BLOCKED on missing external toolchains (P1 items 1–7). They must not be relabelled.

The AB rc5 candidate (`0.1.0-rc.ab.5`) remains the current verified packaged artifact; no product source
changed in Session AC, so no rebuild was required.
