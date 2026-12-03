# Session T — implementation evidence inventory

Final complete chain passed: **5,561 unit +156 Electron tests passed**, six external-prerequisite skips
in each suite, **23/23 visual**, redaction4/4. Calibration insufficient19/60, not earned. Exact counts,
bytes, failed histories and frozen measurements: `final-gates.json` and `final-verification.log`.
Native debugger and clangd semantic runtime milestones remain blocked.

## Source changes

Native readiness/probe/policy and compilation configuration are small modules within the existing
main-process service boundary. Public contracts are in shared-contracts and preload; no second
installer/debug manager/build runner was introduced.

| Area | Files |
|---|---|
| DAP | `packages/computer-use/src/dap-client.ts`, `apps/desktop/src/main/stdio-dap.ts`, `native-dap-handshake.ts`, native registry/payload/probe and `ide-service.ts` |
| LSP/C++ | `packages/computer-use/src/lsp-client.ts`, `compilation-database.ts`, `cpp-intelligence.ts`, `ide-service.ts`, `CodeEditorHost.tsx` |
| Project UI | `CodeProjectHierarchy.tsx`, `project-tree-state.ts`, `DevelopmentProjectsPanel.tsx`, `CodeDebugPanel.tsx`, `ToolchainSelectionsPanel.tsx`, `toolchain-selections.css` |
| Restore | `code-store.ts`: hydrate all saved file contents without tab activation, immediate active-tab persistence, pagehide flush, workspace-generation checks |
| IPC | `native-readiness.ts` shared contracts, `ide.ts` invalidation event, toolchain role, index exports, main handlers and frozen preload methods |
| Build outcome | Bounded owner-local recent development build metadata in `CodeTaskService`; native preflight checks configuration outcome |

## Test additions and corrections

- `compilation-database.test.ts`: 106 metadata cases, including genuine installed MSVC/Ninja configure.
- `native-adapter-probe.test.ts`: 44 structural/OS/protocol cases; none is real native debugger acceptance.
- `native-capability-level.test.ts`: 9 evidence-policy cases.
- `native-readiness.test.ts`: 6 readiness/refusal/boundary cases.
- `native-dap-handshake.test.ts`: 8 protocol ordering cases with a scripted peer.
- `cpp-intelligence.test.ts`: 6 metadata/config/snapshot cases, no semantic clangd claim.
- `project-tree-state.test.ts`: 5 persistence/filter correctness cases.
- Existing DAP/LSP/stdio tests expanded for byte framing, deadlines, close/cleanup and no-init extension fields.
- Existing IDE lifecycle tests expanded for configuration invalidation, concurrent activation coalescing
  and late configuration rejection after workspace changes.
- Existing real CMake test now checks owner/configuration-scoped build outcomes and prints actual
  Debug/Release/CTest/compiler-failure output for archival.
- Native gated test fixes the invalid expectation that a variable is initialized before its statement
  executes; arguments are checked first, then total after stepping. Gate remains blocked here.
- `session-t-projects.spec.ts`: duplicate project labels, nested collapse, filter/selection/reload,
  active/inactive restored source contents, scroll restore, bounded large metadata, no passive tasks.
- Existing professional projects E2E checks actual DB/PDB status and disabled unavailable Debug.
- Typing tests now wait for their observer while retaining original key timestamp/latency limits.
- AI stream fixture distinguishes the short actual verification request from the unchanged measured
  100-chunk chat; all setup stages retain safe failure metadata.

## Recorded failed attempts

1. Starting Electron: 152/2/6, immediate Monaco observation; complete marker present in failure images.
2. Interim typecheck caught hierarchy optional-property types and test nullable-state annotation.
3. Probe agent's mid-edit typecheck caught renamed `binaryIdentity`; fixed before build.
4. New config tests caught deny-scan false positive on `-config` inside a source path; option-boundary
   matching corrected while retaining all unsafe-flag tests.
5. DAP deadline change exposed debugpy's deferred launch-response ordering; fixed with initialized/
   configuration handshake, actual Node/debugpy 18/18 passed.
6. First full T final attempt: 154/2/6, provider fixture setup plus restored tab missing content.
7. Stronger multi-tab restore check caught debounce losing the last active tab on immediate reload;
   immediate persistence/pagehide flush fixed it. Focused two project tests passed afterward.

8. Full final attempt two stopped before build at five renderer-store import suites: pagehide listener
   assumed a browser `window`. Browser capability guard fixed the source without changing/skipping tests.

Original real selected-toolchain tests were mistakenly made opt-in by a delegate; this was rejected,
restored to the original installed-prerequisite gates, and all five genuine/local tests passed. No
existing test was intentionally left skipped, weakened, deleted or timeout-inflated to make gates green.

Exact final full results and any additional correction are authoritative in `final-gates.json` and
`SESSION_T_FINAL_REPORT.md`; this inventory is not a substitute for complete execution evidence.
