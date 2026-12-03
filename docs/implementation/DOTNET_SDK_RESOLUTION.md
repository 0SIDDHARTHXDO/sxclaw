# .NET SDK resolution — Session AC update (2026-11-06)

## Session AC — runtime-only host; resolution correctness verified, build BLOCKED

This host has the .NET **runtime 9.0.7 only** (`dotnet --list-sdks` empty; verified). Packaged
W-SDK/PROJ and W-WIN journeys re-passed: runtime-vs-SDK distinction, `global.json` handling, Solution
Explorer metadata, refused build with honest reason, and per-window independence (AC-DOTNET-01/02
PASS). Actual compile/run/test and managed debugging (AC-DOTNET-03..10) stay **BLOCKED** pending
Stage 2 of the installation plan — the product must not (and does not) substitute the runtime for the SDK.

# .NET SDK resolution and project readiness (Session W)

The resolver lives in `apps/desktop/src/main/dotnet-sdk.ts`. It is a read-only selection model,
not an MSBuild or compiler. It reads the selected `dotnet` host's `--list-sdks` output and a
workspace-confined `global.json` chain, then reports build/run readiness.

## Lookup and selection

1. The selected `dotnet` executable comes from the composed Environment (workspace/user toolchain
   selection or PATH). Running `--version`, `--list-sdks` and `--list-runtimes` is a real probe.
2. `global.json` is searched from the project directory upward to the workspace root. The search does
   **not** read above the workspace: that is a deliberate confinement limitation, and is reported as
   such. A project-relative path may not escape the workspace.
3. `sdk.version` must be a numeric SDK version. `sdk.rollForward` defaults to the documented `patch`
   value; `sdk.allowPrerelease` must be a boolean. Unknown/invalid values refuse resolution.
4. Installed SDKs are filtered by prerelease policy. Supported `rollForward` values are:
   `patch`, `feature`, `minor`, `major`, `latestPatch`, `latestFeature`, `latestMinor`, `latestMajor`
   and `disable`.
5. Without `global.json`, the highest installed SDK is selected. A runtime-only installation is
   **never** promoted to SDK-ready.
6. An explicit `global.json` constraint is never overridden. If no compatible SDK is installed, the
   state is `global-json-sdk-missing` and build/test actions are refused with the requested version
   and policy.

### Supported roll-forward meaning in this implementation

The resolver implements the documented bands: patch stays in the requested `major.minor.featureBand`;
feature stays in `major.minor`; minor stays in `major`; major permits a higher major. The `latest*`
forms select the highest eligible installation in the same band. `disable` requires an exact version.
This is a deliberately bounded model: it does not evaluate SDK workload manifests or hostfxr's full
version-resolution algorithm. Unknown values are refused rather than approximated.

## States

| State | Build ready | Meaning |
|---|---|---|
| `launcher-missing` | no | no selected/composed `dotnet` host |
| `runtime-only` | no | host/runtime found; `--list-sdks` returned none |
| `global-json-invalid` | no | malformed/unbounded/invalid `global.json` |
| `sdk-version-invalid` | no | installed list or requested version is unusable |
| `global-json-sdk-missing` | no | constraints do not match any installed SDK |
| `sdk-ready` | yes | a concrete SDK version and path resolved |

`runReady` is true only when at least one .NET runtime was reported. SDK readiness is a separate fact;
a runtime can run a previously built framework-dependent app but cannot compile one.

## Build, run and restore

- Detected `dotnet build`/`test`/`run` tasks use `--no-restore`.
- Build/Test require `obj/project.assets.json`. If absent, they refuse with
  `E-DOTNET-RESTORE-REQUIRED`; they never start an implicit NuGet restore or network access.
- `Restore packages…` is an explicit UI action with a confirmation warning. It invokes
  `dotnet restore <project>`; the user's existing NuGet configuration decides whether network access
  occurs. The app does not add feeds, accept licences or expose credentials.
- `dotnet run` is not used by the project Run action; SXCLAW resolves the declared assembly and refuses
  stale output. A framework-dependent DLL is executed through the selected `dotnet` runtime.
- Multi-target projects can select a target framework; artifact resolution is restricted to that
  framework. Without a selection, two built frameworks remain explicitly ambiguous.

## UI surfaces

Project tools show .NET state, selected/requested SDK, `global.json` path, runtime/adapter readiness,
Build/Run/Test/Clean and an explicit Restore action when assets are missing. The Debug panel's `.NET`
mode shows the selected project's SDK state before enabling Launch. The Solution Explorer shows declared
package/framework references and a test-project marker without resolving them.

## Limits

No SDK, MSBuild, NetCoreDbg or Roslyn/OmniSharp exists on this host. Build/run/test/debug acceptance is
therefore **environment-blocked**; this document describes planning and readiness only. Static project
metadata is not an evaluated MSBuild graph. Conditions, imports, `Directory.Build.props/targets`, custom
targets and property functions are not evaluated. No NuGet feed is contacted during discovery.
