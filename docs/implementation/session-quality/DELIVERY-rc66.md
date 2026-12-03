# Native debugger binding and real tool qualification — rc66

Updated 2026-11-19. Three-phase IDE programme remains in progress.

Real MinGW GDB 18.1 testing exposed a pending-breakpoint bug: DAP responses may omit the line before symbols load. The client now preserves the corresponding requested line; later breakpoint events match adapter breakpoint IDs, including relocated or initially pending breakpoints. Events without IDs retain source/line matching. Verification is never inferred from the fallback line.

Real native tests now respect workspace-relative source paths and explicitly select GDB's Locals scope after stepping (Arguments is a distinct scope). Missing-file refusal accepts the real ENOENT diagnostic. A DAP client regression checks omitted and relocated locations.

Evidence:
- Source debugger regression: 93 passed across five files, including two real compiled C++/GDB sessions and Node debugger regression. `.local/rc66-debug-regression.log/exit`.
- Exact packaged C++ UI journey: 1 passed, 13.5s, `rc66-native-ui-final.json/log/exit`. Compiles a fixture externally using CMake/Ninja, selects the executable in the real app, stops at a breakpoint, switches scopes, steps, checks total=42, continues and disconnects. This does not establish managed project configuration/build UI parity. The earlier failed journey used an external build directory absent from the managed project's CMake File API model; retained in `rc66-native-ui.*`.
- Real Flutter 3.47.9 discovery passed: Windows and Chrome targets detected. `.local/rc66-real-flutter.log/exit`. No Flutter application deployment/hot reload claimed.
- Real Android SXCLAW_Pixel emulator boot, ADB-ready check, PNG screenshot and owned shutdown passed, 93.96s. `.local/rc66-real-emulator.log/exit`. No Android app build/source debugging claimed.
- Full build/typecheck/package passed. Installer 210986564 bytes, SHA256 `CB07BEF2800B2CF1D1265481F642B669926843F4FAE05A7E642409B16CAF1F2C`, `release/manual-engineering-rc66/SXCLAW-0.1.0-rc.manual.66-x64-unsigned.exe`.

The interrupted broader packaged run `rc66-debug-final.*` recorded 10 failures, 1 skipped, 2 passed (page closure, startup/click instability and debugger assertions). Preserve it; it is not a passing release gate. Resumed exact-binary regression is recorded separately as `rc66-debug-resume.*`.

Resumed same-binary debugger/extension regression: **12 passed / 1 skipped / 0 failed**, exit0,4.9m. Skip is the missing-native-tools refusal journey because the real native prerequisites are present. Passing journeys cover Python, Node, conditions/logpoints, attach/restart, extension document/webview/isolation, real C++ UI, failed prebuild refusal and native-window ownership. Earlier interruption failures remain historical evidence, not a claimed root-cause fix.

Universal VSIX/API compatibility, native/.NET designers, managed debugger qualification, Flutter deployment/debug/hot reload, Android build/source debugging, signing and clean-machine qualification remain open.
