# C# Solution Explorer — supported metadata and actions (Session W)

The existing Explorer is extended; there is no second filesystem browser. Metadata is read passively and
is explicitly **declared**, not evaluated MSBuild.

## Supported metadata

- `.sln` and `.slnx` project membership, solution folders and nested membership (existing bounded reader).
- `.csproj` and `.vcxproj` paths confined to the workspace; missing/unsafe/symlinked paths are refused.
- Target framework(s), including multi-target declarations.
- Output type and assembly name where literally declared.
- Declared `ProjectReference`, `PackageReference` (id and literal version) and `FrameworkReference`.
- Project SDK name and a declared test-project marker (`IsTestProject` or a known test package).
- A stable solution-scoped project id: `<solution path>#<project path>`.
- Declared source files using the existing bounded SDK-style `**/*.cs` approximation; no generated items.
- Per-project notes for conditions, imports, `Choose`, unsupported/nonliteral values and missing files.

## Explorer presentation

- Solution → project → source/project files.
- Project references group.
- Package references group (declared id/version only; no feed query).
- Framework references group.
- Test projects marked `· test`.
- Existing nested expansion, search/filter, stable selection and scroll persistence.
- Open source, copy path and reveal actions; project tools link for Configure/Build/Run/Test/Restore.

## Actions and readiness

Build/Run/Test/Clean/Restore live in the existing Project tools surface (linked from the Explorer). A
project is enabled only when its resolved SDK/`global.json` state says build-ready. Run requires the
runtime and a built artifact; Test requires declared test-project metadata. Restore is explicit,
confirmed and may use configured NuGet sources.

## Limits

Static XML cannot reproduce MSBuild evaluation. Imports, `Directory.Build.props/targets`, conditions,
property functions, custom targets, SDK workloads and resolved package versions are not evaluated. No
build, restore or package query runs while browsing. On this host no .NET SDK/debugger exists, so real
build/run/test/debug actions remain environment-blocked.
