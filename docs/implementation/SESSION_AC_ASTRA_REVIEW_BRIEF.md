# Session AC — Astra review brief

**2026-11-06 · High-risk items only. Session AC changed no product source; the review surface is the
newly verified toolchain interactions and the carried AB Job-Object change.**

## 1. Windows task-job launcher (carried from AB — now load-bearing for real C++)

`build/windows/task-job.cs` + `apps/desktop/src/main/code-task-service.ts`: suspended
CreateProcess → kill-on-close Job Object assignment → resume; stdin-EOF terminates the job; the
service still waits for real close. This session it carried **real MSVC/Ninja builds and CTest**
(90 packaged tests, 14 toolchain journeys) without a single cancellation failure — including the
timing-sweep runs that previously reproduced the taskkill race.

Review questions: (a) P/Invoke struct layouts/handle lifetime under the analyzer's eye; (b) job
nesting/attempted-child-breakaway policies on future Windows builds; (c) .NET Framework prerequisite
documentation for clean-machine installs; (d) argv quoting for unusual task commands (verbatim mode
tested for spaces/quotes/metacharacters — is any reviewed shell command shape still unhandled?).

## 2. Generator-based C++ configure vs vcvars

Direct acceptance uses `-G "Visual Studio 17 2022"` (no vcvars). The product's own Ninja/preset paths
locate MSVC through its toolchain registry. Question: confirm the product never sources vcvars from a
user-writable location without trust gating, and that compile-database (clangd, Stage 1) will receive
the exact configured kit flags rather than re-derived ones (AC7.3/7.4 concerns).

## 3. Honest-refusal surfaces now cover every absent runtime

dotnet/native/android/flutter refusal journeys all pass. Review: ensure no future "readiness" change
can quietly upgrade an absent tool to "healthy" (§0 probe-only law), and that SDK-manager/gradle
bootstrap can never auto-download (consent gates tested).

## 4. Calibration stays honest

19/60 INSUFFICIENT-EVIDENCE retained; real C++ runs were *not* hand-labelled into the corpus this
session. Review: the labelling workflow for converting real runs into oracle triples without
double-counting (AC directive §23.2).

## 5. Unresolved architecture items (unchanged, still open)

ONNX notice inventory; installer execution acceptance; signing/update trust; device-ownership test
(needs a real device). These carried from AB and remain blockers, not silently closed.

**Evidence:** `session-ac-evidence/final-ac/*`, `cpp-real-acceptance.json`,
`packaged-cpp-toolchains.json`, `windows-job-owner-repair.md` (AB), ADR-035/036.
