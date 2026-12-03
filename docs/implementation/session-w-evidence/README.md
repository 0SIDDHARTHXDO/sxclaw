# Session W evidence

- `dotnet-project-tools.png` — real Project tools surface showing runtime-only .NET state,
  `global.json` request 9.0.100, missing SDK/NetCoreDbg, Build/Restore disabled and Run readiness.
- `dotnet-solution-explorer.png` — real Solution Explorer with test-project marker, declared package
  references (Example.Core/xunit) and workspace files.
- `final-gates.json` — exact final command results and environment blockers.
- `final-verification.log` — curated final gate output.

No .NET compilation, test, restore or debugger session is recorded: the host has runtime 9.0.7 but no
SDK, NetCoreDbg, MSBuild or C# language server. Static metadata and readiness are not runtime acceptance.
No external software was downloaded or installed.
