# Real managed debugger integration — rc67

2026-11-19. IDE programme remains in progress.

Provisioned portable qualification tools under `.local/qualification-tools`, without a system install or persistent PATH change: official .NET SDK 10.0.404 Windows x64 ZIP and Samsung NetCoreDbg 3.2.0-1092 Windows x64 ZIP. SDK SHA512 and debugger SHA256 matched publisher metadata before extraction. Source/version/URL/digest receipt: `.local/rc66-dotnet-download-plan.json`. Official sources: https://dotnet.microsoft.com/en-us/download/dotnet/10.0 and https://github.com/Samsung/netcoredbg/releases/tag/3.2.0-1092 . These local test tools are not bundled into the installer or silently installed for users.

Real qualification found the NetCoreDbg Windows TCP transport closed immediately after initialize. Diagnostic DAP engine transcript is `.local/rc66-netcoredbg-engine.log`. The production registry now launches the documented `--interpreter=vscode` stdio transport with owned pipes and uses the initialized/configuration/launch handshake shared by native/debugpy adapters. Temporary diagnostic logging was removed from production source.

The C# fixture checks arguments at the assignment breakpoint, total=42 after stepping, continued exit, independent second session, shutdown and missing-target refusal. Tests use the service's workspace-relative paths. The previously skipped test contained stale absolute-path and pre-assignment value assumptions; those were corrected without removing the execution assertions.

Source evidence: real .NET 2 passed (`.local/rc67-dotnet-stdio.*`), combined debugger/registry/transport regression **140 passed**, 9 files, 10.80s (`.local/rc67-debug-unit.log`). Initial failures remain in `.local/rc66-real-dotnet.*` and `.local/rc66-dotnet-diagnostic.*`.

Full build/typecheck/package passed. Installer `release/manual-engineering-rc67/SXCLAW-0.1.0-rc.manual.67-x64-unsigned.exe`,210986407 bytes,SHA256 `8ECBB9B43D09B16BD3A01E6B73BD039ED9AFF76BACA1CA6776D0ED40EA492030`.

Exact packaged C# UI journey passed1/1,18.6s,exit0 (`rc67-dotnet-ui-consent.*`): explicit Restore packages action, real restore task, Build & Debug, breakpoint, variables, stepping total42, build output, continue and disconnect. Native Restore NuGet confirmation alone is pinned via Electron dialog boundary in the test; browser confirmation is accepted normally. Restore/build/debug execution is not mocked. This does not test manually clicking the native OS dialog.

Initial packaged failures retained: `rc67-dotnet-ui.*` omitted required explicit restore; `rc67-dotnet-ui-restored.*` collapsed an already open project; `rc67-dotnet-ui-final.*` waited on the native confirmation that browser-dialog automation cannot accept. No production consent gates were weakened.

Final exact rc67 cross-language packaged regression: **8 passed / 0 failed / 0 skipped**, exit0,2.0m (`rc67-debug-regression.json/log/exit`). Real Python, Node, C++ and C# journeys, conditional breakpoints/logpoints, attach/detach and restart. C# restore/build/debug journey ran again in this combined batch. No launched verification jobs remain pending.

This does not complete WinForms/WPF designers, every .NET workload, universal VSIX compatibility, Android app source debugging or Flutter deployment/hot reload.
