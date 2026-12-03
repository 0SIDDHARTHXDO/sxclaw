# SXCLAW release candidate notes — Session AB

**Local Windows x64 unsigned candidate: 0.1.0-rc.ab.5. Not v1.0 Stable; not a public release.**

Artifacts are local under `release/session-ab-rc5/`. No installer has been executed, signed or
published. The final engineering report and acceptance matrix determine release status; these
notes describe tested scope and remaining requirements, not a blanket certification.

## Included and exercised in the packaged executable

- Real Monaco file open/edit/save, exact disk-byte checks, tab/layout/workspace restoration,
  missing-file recovery and external-change/dirty-buffer safeguards.
- Exact BYOK provider/model routing using controlled local fixtures, streaming, context review,
  inline red/green proposal rendering, per-hunk approval, multi-file decisions and revision refusal.
- Compatible locally built VSIX activation, tree/command/output/prompt/configuration contributions,
  secure webviews/messages, permission enforcement, disable/uninstall and host isolation.
- Independent project windows with scoped tasks, debugger sessions, extension state and AI context.
- Actual Node/Python execution/debugging and installed MSVC/CMake/CTest workflows on this host.
- Truthful missing .NET SDK/native debugger/Android/Flutter tool readiness; no simulated runtime
  acceptance counted as compilation, emulator boot or device debugging.
- Five core automated accessibility journeys and measured editor/streaming/extension workloads.

The final frozen rc5 packaged suite passed **81/81**,0failed/skipped/flaky. Source gates separately
passed5,812unit+6skip and173Electron+9skip;visual23/23,all114bundle hashes match. The100-ID matrix
remains85PASS/8BLOCKED/6NOT TESTED/1N/A; this is a conditional local technical preview, not full
release acceptance. Earlier rc4 results are historical and its cancellation defect is repaired in rc5.

## Packaging changes

- Packaged renderer cannot be redirected by inherited development/test renderer variables.
- Unpacked Windows launch no longer re-registers the installed application's `axiom://` handler.
- Native addon helpers/DLLs are available on the real filesystem; SQLite, ONNX and PTY load tested.
- Source maps, tests/specs and test canaries are excluded from candidate resources.
- Internal-candidate build is explicitly offline-account-capable; no hosted sign-in configuration
  is embedded for this local build. Normal provider BYOK configuration remains separate.
- Managed Windows task cancellation now uses a suspended-assignment Job Object launcher, fixing
  the reproduced taskkill/late-descendant pipe leak. The helper requires the Windows .NET Framework
  runtime already present on the verified host; no runtime is installed automatically.
- Assisted per-user NSIS artifact, no elevation/auto-launch, no signing or update publication.

## Requirements and limitations

- Windows x64 host; verified here on Windows 10 build 19045. No clean Windows VM acceptance exists.
- The **entire `win-unpacked` directory** is required for the portable directory build; copying only
  `SXCLAW.exe` is not a runnable distribution.
- Installer execution requires separately authorized isolated testing. Do not bypass Windows
  security warnings or disable protections for an unsigned artifact.
- Source projects and user configuration are not installer payload. User data must remain outside
  the program directory; profile restart was tested, cross-version upgrade/uninstall was not.
- Real mobile/native-managed debugging requires the appropriate official SDK/device/adapter.
- Arbitrary VS Code APIs and cryptographic publisher verification are not supported claims.
- No live hosted AI credentials were used. Fixture provider results do not certify remote services.
- No signed update channel, code-signing certificate, public hosting or crash-upload service added.
- ONNX license text/current advisory/binary component review remains incomplete. Do not publicly
  redistribute this candidate as legally/security cleared.
- Bounded soak is not multi-hour leak certification; accessibility checks are not WCAG certification.

## Safe recovery

If a workspace moved, use project re-selection; do not delete its history or source. A missing
compiler/provider should show a specific unavailable state, not cause source writes. Review AI
hunks and confirm source revisions before accepting. Never replace `.git`, delete untracked user
files or clear secret storage as a packaging repair. Retain failed-run logs and exact artifact hashes.
