# SXCLAW v1 release readiness — Session AB

**Current decision: CONDITIONAL GO for a local, unsigned limited technical preview;
NO-GO for public distribution or v1.0 Stable. Session AB requirement completion is partial.**

Final rc5 frozen acceptance passed: **5,812 unit +6 skips;173 source Electron +9 skips;81/81 actual
packaged tests;visual23/23;all command exits0**,114 bundle matches,326 artifact hashes and1542-input
freeze unchanged. The100-ID matrix is **85PASS/8BLOCKED/6NOT TESTED/1N/A**. Earlier failed attempts
are retained. In particular, rc4's reproduced taskkill/late-descendant pipe race required a production
Job Object launcher;83 unit regressions,10×100-cycle stress and the full rc5 suite then passed.
These results support scoped local evaluation, not full directive or public-release completion.

## What supports limited local evaluation

- Actual Windows x64 executable with packaged ASAR/main/preload/renderer, native SQLite/ONNX/PTY
  module loads and five Monaco worker handshake checks.
- Real source file editing/saving/restoration and guarded inline AI approvals through the same
  production services as the source application.
- Real compatible extension-host, tree/command/webview/permission/lifecycle behavior.
- Independent windows, scoped tasks/debuggers and available Node/Python/MSVC/CMake/CTest flows.
- Explicitly unsigned local artifact, package secret scan, source/input and artifact SHA-256s.
- No baseline reapproval, blanket retries, threshold changes, signing, publication or installer
  execution used to manufacture acceptance.

## Why this is not an unrestricted internal RC or stable release

The 100-ID matrix retains explicit NOT TESTED/BLOCKED scopes. In particular:

| Area | Status / remaining work |
|---|---|
| Installer artifact | Generated and hashed; **not executed** |
| Installed app / upgrade / uninstall / clean machine | **BLOCKED** pending authorized isolated Windows environment |
| Product taskbar/shortcut/icon identity | File metadata verified; end-to-end installed identity **NOT TESTED** |
| Public supply chain | ONNX license texts, broader binary/transitive notice inventory and current vulnerability review incomplete |
| Code signing / updates | **NotSigned**, no verified signed update feed |
| Packaged adversarial IPC matrix | Some source schema/ownership tests do not substitute for explicit packaged malformed/forged-sender cases |
| Long-horizon reliability | Bounded soak measured; multi-hour/cold-OS certification not performed |
| Accessibility | Core automated checks only; no screen-reader end-to-end/WCAG certification |
| Hosted AI / account auth | Controlled loopback provider tests; hosted acceptance not performed; local candidate account sign-in intentionally unconfigured |
| Full multi-language runtime | Real mobile/.NET/native debugger acceptance remains environment-dependent/incomplete |
| Extension publisher verification | Cryptographic trust chain unimplemented; checksum/review is not publisher identity |
| Calibration | INSUFFICIENT-EVIDENCE 19/60; gates not earned |

## Decision boundaries

The limited-preview decision is restricted to this local candidate and its explicitly documented
scenarios. It does not authorize installation, public redistribution, software updates, SDK installs,
license acceptance, OS changes or publication. A missing mandatory security/source-integrity result
must never be replaced with an aggregate test count. If final runtime or byte-integrity checks fail,
that failure overrides the limited-preview decision and the report must state NO-GO.

## Next work and authorization

1. Complete independently testable packaged adversarial/recovery/identity and extended-duration
   acceptance; keep exact scenario evidence rather than broad green labels.
2. Resolve ONNX and bundled binary notices; perform approved advisory review without automatic
   dependency updates. This is engineering/legal review, not just a credential switch.
3. Obtain a separately authorized disposable Windows environment for install/upgrade/uninstall.
4. Use legitimate secure signing credentials and an approved integrity-protected update design only
   when the owner authorizes that work. Do not paste secrets into chat.
5. Provision only explicitly approved SDK/device/adapter combinations and complete their genuine
   acceptance. M11 requires implementation/POC work; installing an SDK alone cannot finish it.

No general “remaining work is only user decisions” claim is made. Both engineering evidence gaps
and external authorization blockers remain.
