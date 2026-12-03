# Language workflow hardening — rc48

This candidate extends the existing desktop IDE. It is not a claim of feature parity with VS Code, Visual Studio or Android Studio.

## Changes

- HTML/CSS servers are registered and HTML, CSS, SCSS, Less, Go, Rust, Vue and Svelte source files route to their language servers.
- The LSP handshake advertises the editor's existing snippet support. HTML/CSS servers otherwise omit completion support. See the [upstream server package](https://github.com/hrsh7th/vscode-langservers-extracted).
- LSP disposal waits for the owned process to close, with bounded graceful shutdown and termination, before releasing the workspace.
- Python readiness accepts Pyright or pylsp; it no longer requires both or looks up a nonexistent server ID.
- Server executable discovery is partial readiness, never proof of a successful handshake. Java, Go, Rust, C/C++ and C# readiness includes the relevant semantic server.
- Build/debug capability badges use feature-specific status, including the selected .NET SDK's build readiness. Native/JVM/mobile debug integrations are no longer labeled categorically unsupported. Prettier/Black integrations are shown as requiring their toolchain rather than unsupported.
- Languages panel ignores stale workspace detection results, clears obsolete readiness and handles rejected status requests.
- Mixed mobile/web repositories retain both the mobile tools and extension surface.

## Validation

Real isolated fixtures exercise production IdeService: TypeScript diagnostics/hover/navigation, HTML/CSS completion, Java breakpoint/variables/stepping. Fixture dependencies live under `.local/language-acceptance`; they are not bundled or installed globally. JDK tests use the existing Microsoft JDK 17 installation.

Initial HTML/CSS tests exposed two failures: disposal returned before Windows released the workspace, and the missing snippet capability prevented completion negotiation. Both were fixed, followed by a passing 48-test focused run (`language-real-final.log`). Full gate: **6,321 passed / 7 skipped**, all typechecks, production build, redaction and calibration passed; exit 0 (`language-full-gate.log`). The seven skips are environment-gated native debugger (2), .NET debugger (2), emulator (1), Flutter (1), and network JDK installation acceptance (1). They are not evidence of successful end-to-end execution.

## Boundaries

Language servers, SDKs and external debuggers still need installation/selection. C# requires an actual .NET SDK and NetCoreDbg; C/C++ debugging requires LLDB-DAP or supported GDB. A compiler alone is not debugger evidence. Android SDK package licences and emulator/device setup remain explicit. Go/Rust/PHP/Ruby do not gain a debugger from these changes. This candidate does not merge the separate AI engine histories or add every VS Code extension API.

Unsigned local Windows release candidate; no public publication or installed-app replacement.

## Packaged acceptance follow-up

The first rc48 foreground run stopped without a report at journey 10; it is incomplete. A separate background run now records `rc48-acceptance.log/json/exit`.

Two failures found during that run are being addressed: the C++ AI-build test used a 10-second task-row wait despite a 120-second native-operation budget; its row wait now uses the same bounded budget. Hard-kill/relaunch exposed runtime onboarding and project consent overlapping. The latter is a product fix: FirstRunSetup reports visibility to the shell; the project consent portal and focus trap suspend until onboarding closes, preserving the pending review. This changes the packaged candidate to rc49.

Browser regression for suspension passed; English multi-size review passed. Hindi multi-size review timed out at the total test budget while full acceptance and packaging were also active; a quiet rerun is pending. No failed/incomplete test is counted as a pass.

Final rc49 results and remaining qualification are recorded in DELIVERY-rc49.md. All three final setup browser checks passed; Android isolated rerun passed all three journeys.
