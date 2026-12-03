# Session W — optional GPT-6 Astra review brief

**Scope:** high-risk .NET readiness/security decisions only. Runtime .NET acceptance is environment-
blocked (no SDK/NetCoreDbg), so this brief does not repeat the full report.

## High-risk decisions

1. **SDK resolution is a local documented subset, not hostfxr.**
   `apps/desktop/src/main/dotnet-sdk.ts` implements `global.json` version/rollForward/prerelease
   selection over `dotnet --list-sdks`. It uses feature-band matching for `patch`/`latestPatch`, major/
   minor bands for the other values, and highest-eligible selection for `latest*`. Review question: are
   there real .NET resolver cases where this accepts/rejects a different SDK than the host? Unsupported
   values are refused, but the numeric algorithm is not byte-for-byte hostfxr.

2. **`global.json` lookup stops at the workspace root.**
   Real .NET can read above the project/workspace. SXCLAW deliberately confines lookup for security and
   reproducibility; a `global.json` above the open workspace is ignored. Review question: is that
   limitation acceptable and clearly presented, or should an explicit "outside workspace" override be
   offered later?

3. **No implicit restore is a deliberate behavioral break.**
   Detected `dotnet build/test/run` tasks now use `--no-restore`; Project tools display an explicit
   warned Restore action. A user opening a fresh project and pressing Build will get
   `E-DOTNET-RESTORE-REQUIRED` until they choose Restore. Review question: is the warning/UX sufficient,
   and does any other code path spawn `dotnet` without `--no-restore`?

4. **Per-project SDK fields expand the DAP status contract.**
   `dapDotnetStatusSchema`/`dapDotnetProjectSchema` now expose installation paths, requested/selected
   SDK, state/reason and build/run readiness. Main derives them from the sender-window workspace. Review
   question: any information leakage or stale cross-window state in the status path?

5. **Test-project detection is static heuristics.**
   `dotnet-project.ts` treats `IsTestProject=true` or known test packages (xunit/NUnit/MSTest) as a test
   project; `code-task-service.ts` generates `dotnet:test` only for those. A custom runner not matching
   the list is false-negative; a non-test project referencing xunit can be false-positive. Review
   question: should the supported list/notes be made configurable, and is refusing unknown projects
   safer than offering `dotnet test` universally?

6. **Static metadata is not an evaluated MSBuild graph.**
   Conditions, imports, `Choose`, `Directory.Build.*`, property functions, SDK workloads and resolved
   package versions are not evaluated. Package/framework entries are declared only. Review question:
   any place in code/UI that still implies evaluated truth?

7. **Repository recovery risk.**
   Unborn `master`, 0 tracked files, ~12 GB `.git`, **11.03 GiB garbage temp objects** and 179 garbage
   objects reported by `git count-objects`. `.env` and private PEMs are ignored. Review question: the
   recommended backup-first `git gc/prune` sequence must not be run automatically; confirm no code path
   stages or cleans.

## Unresolved / not verified

- Real .NET SDK compile/run/test: **BLOCKED** (runtime 9.0.7 only, no SDK/MSBuild).
- Real NetCoreDbg breakpoint/stack/locals/step: **BLOCKED** (no adapter).
- Real C# LSP completion/definition/diagnostics: **BLOCKED** (no Roslyn/OmniSharp).
- No NuGet restore or feed access was attempted.
- Git baseline/backup/prune was not performed.

## Code locations

- `apps/desktop/src/main/dotnet-sdk.ts` — global lookup, version sorting/roll-forward, restore facts.
- `apps/desktop/src/main/dotnet-project.ts` — static project metadata/test heuristics.
- `apps/desktop/src/main/dotnet-debug.ts` — host probes, artifact resolution (`framework`).
- `apps/desktop/src/main/solution-model.ts` — stable ids, package/framework/test metadata.
- `apps/desktop/src/main/development-workspace.ts` — .NET command/restore/framework planning.
- `apps/desktop/src/main/index.ts` — DAP status per-project resolution, launch preflight, action SDK checks.
- `apps/desktop/src/main/code-task-service.ts` — `--no-restore`, test-project task gating.
- `apps/desktop/src/main/toolchain-selections.ts` — selected dotnet host validation.
- `apps/renderer/src/code/DevelopmentProjectsPanel.tsx`, `CodeDebugPanel.tsx`,
  `CodeProjectHierarchy.tsx` — readiness, actions, tree metadata.
- `packages/shared-contracts/src/ide.ts`, `project-hierarchy.ts`, `development-workspace.ts` — schemas.

## Supporting tests

- `dotnet-sdk.test.ts` (12), `dotnet-project.test.ts` (4), `dotnet-debug.test.ts` (25),
  `development-workspace.test.ts` (4), `solution-model.test.ts` (58),
  `code-task-service.test.ts` (76), `toolchain-readiness.test.ts` (5).
- `tests/e2e/session-w-dotnet.spec.ts` (2): runtime-only/global.json/Solution Explorer/refused build;
  two-window independent SDK requests.
- Existing `dotnet-debug.spec.ts`, `languages.spec.ts`, `dotnet.spec.ts`.
- Full gates recorded in `session-w-evidence/`.

## Reviewer decision requested

Prioritise a concrete counterexample to the SDK resolver/test-project heuristic, any path that can
restore/build implicitly, or any cross-window SDK/status leak. Do not propose installing SDK/debugger/
LSP software without separate explicit user authorization.
