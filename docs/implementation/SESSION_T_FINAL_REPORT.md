# Session T — final engineering report

**Status: COMPLETE for Session T's independently feasible implementation and verification scope.**
Actual native debugging and clangd semantic acceptance remain separate **ENVIRONMENT-BLOCKED**
milestones, not completed capabilities. Final full source/build/Electron/visual/security gates passed;
calibration still has insufficient evidence, as reported below.

## A. Executive summary

Session T extends the existing IDE rather than introducing parallel build/LSP/debug managers. Native
readiness distinguishes evidence levels, DAP/stdio contracts are corrected, CMake compilation databases
feed safe project-specific clangd configuration, and nested project navigation persists reliably.
Real MSVC/Ninja builds/CTest and Node/debugpy tests are separate from scripted native protocol tests.

## B. Repository audit

Windows10 x64, Electron44/React19/TypeScript7 monorepo. Existing main authority, strict zod IPC, frozen
preload and sender-derived window services retained. DB35 and unborn master/zero tracked files retained.
Starting T typecheck/unit/build passed; starting full Electron 152 passed/2 failed/6 skipped (21.2m).
Detailed dependency and failure analysis: `SESSION_T_AUDIT.md`.

## C. Native debugger readiness

Not installed / detected / configured / statically compatible / runtime verified / unsupported are
explicit. Identity, transport and target/PDB compatibility are separate. Current producer never
promotes runtime evidence. Exact selected binaries cannot silently fall back. Invalid/missing symbols,
wrong architecture, failed/active recent builds and missing adapters disable Debug. Actual LLDB/GDB
remain absent; matching EXE/PDB is identity, not proof of adapter interpretation.

## D. DAP integration

Byte-correct bounded UTF-8 framing and pending-request timers; remembered initialized event;
strict configurationDone errors; bounded disconnect/disposal and owned stdio drain/cleanup.
Native launch dispatches before configuration then requires launch success. Debugpy shares this
required deferred-response handshake. Node launch/attach semantics remain covered by genuine tests.
LLDB uses stdio/no assumed CLI flags and legacy-compatible environment arrays. GDB14+ uses native
Python/DAP with `-nx -nh`, main-stop field and deliberate replacement environment semantics. LLDB18/23
no-init initialize extensions are documented nonstandard contracts, not universal sandbox proof.

## E. C++ intelligence

Bounded passive parsing validates actual selected CMake databases, entries, canonical source paths,
configurations and project ownership. Exact command strings/argv retained; unsafe indirect plugin,
response/config/VFS inputs refuse. Visual Studio generator behavior is not equated to Ninja/Make.
Optional existing clangd executable selection connects to existing IdeService; no fake IntelliSense.
Owned temporary snapshots contain validated entries, preventing a later workspace command mutation
from bypassing the check. Fingerprints/watchers and generation-aware renderer caches invalidate stale
sessions. Native and LSP byte framing handle Unicode. Real semantics remain blocked without clangd.

## F. Project/Solution Explorer

Stable composite IDs retain nested open/closed state, selected node/target, search and scroll. Memoized
search filters discovered metadata, source/header paths deduplicate per project, and rendering caps at
600 files. Actual source open/copy/reveal/active-target actions use existing authority. Duplicate App
labels, reload/filter selection and large metadata fixtures are tested. Literal SLN/SLNX/XML support
is not full evaluated Visual Studio compatibility; browsing never runs scripts or restores packages.

## G. CMake workflow

Installed MSVC19.44.35228/CMake3.31.6/Ninja1.12.1 retained; real Debug/Release targets, stdout, CTest,
compiler errors and saved settings verified. Project tools refresh after managed tasks and show native
and language-server/database readiness independently. Recent owner-local build state prevents a failed
build from launching old output. Build log evidence is archived separately from protocol fixtures.

## H. Installation authorization

No installation authorized or performed. `SESSION_T_INSTALLATION_APPROVAL_PLAN.md` prioritizes the
29,690,805-byte standalone clangd Windows x64 ZIP and source-backed LLDB-DAP archive candidates.
Official versioned build/install scripts support intended debugger inclusion; no actual archive was
downloaded/listed or verified executable run. Digest/installed size/runtime/Windows10 compatibility
remain approval-time checks. API release dates conflict with the supplied session date and must be
revalidated. Existing native build tools do not need reinstalling; mobile/.NET approvals are separate.

## I. Multi-window

Owner-bound environment/configuration/task/DAP services retained. Old LSP/DAP ownership sets detach
before cleanup awaits; late activation/config replies cannot enter a new workspace. Native build A
and live Node debugger B use actual windows in the retained regression. No genuine multi-window
clangd evidence is possible without its external binary.

## J. Security

Strict IPC schemas reject renderer-specified executable/window authority. Workspace trust precedes
execution; native discovery in untrusted workspaces is filesystem-only. Selected binaries/targets and
metadata use canonical confinement. DAP/compilation inputs are bounded, sensitive environment values
sanitized, no arbitrary launch commands/remote debugger endpoint added. Redaction gate is separate.
Same-user hostile filesystem races and external tools are not claimed OS-sandboxed. Extension scope
and AI approval/source safety remain in full regression.

## K. UI/UX

Existing graphite workbench preserved. Disabled Debug explains actual blockers; database and clangd
status are separate from compiler/PDB readiness. Compatibility/official docs/approval guidance lives
in the existing Environment panel. Screenshots: `session-t-evidence/project-state.png`,
`cmake-configured.png`, `solution-explorer.png`. Initial screenshot inspection caught capture before
editor render and before readiness scrolled into view. Strengthened capture preconditions exposed an
actual reload defect: saved tab metadata was restored without hydrating file contents. The store now
loads all restored tabs in batches without changing active selection/pins/MRU and rejects late reads
after workspace changes. The test verifies active and inactive restored source content without reopening
the files, plus scroll persistence. That stronger test also caught a pending 200-ms tab-state write
being lost on immediate reload; tab activation/open now persists immediately and pagehide flushes layout.
No baseline approval was rewritten and no screenshots were regenerated to conceal a known regression.
Final source-tree screenshot shows both restored Main.cs tabs and the selected source contents. The
configured-project capture shows selected compiler/configuration and real task history; readiness values
are additionally asserted through the production UI/IPC (the full-window capture may show a scrolled
portion rather than every control simultaneously).

## L. Quality gates

Final complete command chain exited **0**. No application source changed after this run.

| Gate | Final result |
|---|---|
| `npm run typecheck` | Exit 0, all configured workspaces |
| `npm test` | **5,561 passed +6 skipped**; **442 files passed +4 skipped**, 446 total; 149.00s |
| `npm run build` | Exit 0; main **2,600,900 B**, preload **580,787 B**, entry **2,338,823 B**, Code **1,440,245 B**, Monaco **7,666,972 B** |
| Full Playwright | **156 passed, 0 failed, 6 skipped**, 162 total; **17.6m**, no retries |
| Visual comparison | **23/23 passed**, max changed ratio **0.00571** under 0.01; baseline hashes match approved manifest, no approval rewrite |
| Redaction | Exit 0; **108 files /35,964,906 bytes**, **4/4 canaries**, zero credential-shaped matches |
| Calibration | Exit 0 but **INSUFFICIENT-EVIDENCE,19/60**, statistical gates not earned |
| PRD coverage structure | Exit 0; **115 groups/30 backlog**; not feature acceptance |

Unit skips: real Android emulator1, Flutter1, .NET debugger2 and native debugger2. Electron skips:
real .NET/native debugger, Android build/device, virtual Android device, Flutter run and Flutter debug.
They are external prerequisites, not passed functionality. Existing build warnings (mixed static/dynamic
imports, dependency pure annotations, large chunks) remain disclosed and are not build errors.

**Small-sample performance evidence:** warm tab switch10 samples median7.3ms/sample-p95 8.0ms;
cold opens8 samples median31.3ms/sample-p95 165.4ms; per-key typing8 samples median11.4ms/sample-p95
16.2ms; during local AI stream5 samples median15.2ms/sample-p95 20.8ms. Single-file marker56ms.
The 5,000-record local catalog had12 DOM rows, first paint109ms/search189ms/load-more74ms.
100 mixed cycles ended with5 processes,0 running tasks,0 live debug sessions; main RSS
158,318,592→188,256,256 bytes. These are bounded workload observations, not a performance-improvement
or statistically robust population-percentile claim. Exact frozen snapshots are in `session-t-evidence`.

Failed attempts are retained: starting T Electron152/2/6 (21.2m); first final attempt154/2/6 (21.3m)
for AI verification fixture setup and restored editor contents; stronger focused restore4/1 for selected
tab debounce; next full unit attempt failed5 store imports due browser-only pagehide registration.
Source/fixture corrections are explained in `SESSION_T_ACCEPTANCE.md` and the evidence README.
No test was deleted, skipped, retried automatically or threshold-inflated to make the final run green.

Machine-readable final record: `session-t-evidence/final-gates.json`; complete successful command output:
`session-t-evidence/final-verification.log`.

## M. Changed files

### Protocol, native and language services

- `packages/computer-use/src/dap-client.ts` and `.test.ts`
- `packages/computer-use/src/lsp-client.ts` and `.test.ts`
- `packages/computer-use/src/server-registry.ts` and `.test.ts`
- `apps/desktop/src/main/stdio-dap.ts` and `.test.ts`
- `apps/desktop/src/main/native-debug.ts` and `.test.ts`
- `apps/desktop/src/main/native-adapter-probe.ts` and `.test.ts` (new)
- `apps/desktop/src/main/native-capability-level.ts` and `.test.ts` (new)
- `apps/desktop/src/main/native-readiness.ts` and `.test.ts` (new)
- `apps/desktop/src/main/native-dap-handshake.ts` and `.test.ts` (new)
- `apps/desktop/src/main/compilation-database.ts` and `.test.ts` (new)
- `apps/desktop/src/main/cpp-intelligence.ts` and `.test.ts` (new)
- `apps/desktop/src/main/toolchain-selections.ts` (tests restored to original prerequisite gates)
- `apps/desktop/src/main/ide-service.ts`, `ide-service-lifecycle.test.ts`, `ide-service.real-native.test.ts`
- `apps/desktop/src/main/code-task-service.ts`, `cmake-file-api.test.ts`, `index.ts`

### IPC and renderer

- `packages/shared-contracts/src/native-readiness.ts` (new), `index.ts`, `ide.ts`, `toolchain-selection.ts`
- `apps/desktop/src/preload/index.ts`
- `apps/renderer/src/code/CodeEditorHost.tsx`, `CodeDebugPanel.tsx`, `DevelopmentProjectsPanel.tsx`, `code-store.ts`
- `apps/renderer/src/code/CodeProjectHierarchy.tsx`, `project-tree-state.ts` and `.test.ts` (new helpers)
- `apps/renderer/src/environment/ToolchainSelectionsPanel.tsx`
- `apps/renderer/src/components/CodePanel.tsx`, `apps/renderer/src/styles/toolchain-selections.css`

### Electron and documentation

- `tests/e2e/session-t-projects.spec.ts` (new), `professional-projects.spec.ts`
- `tests/e2e/typing-benchmark.spec.ts`, `performance-instrumented.spec.ts`, `ai-typing-stream.spec.ts`
- New `SESSION_T_DIRECTIVE/AUDIT/ACCEPTANCE/INSTALLATION_APPROVAL_PLAN/FINAL_REPORT.md` and `session-t-evidence/`
- Existing `ADR_INDEX`, `PRD_TRACEABILITY`, `IMPLEMENTATION_ROADMAP`, `TECHNICAL_RISK_REGISTER`,
  `DEBUGGER_COMPATIBILITY_MATRIX`, `EXTENSION_COMPATIBILITY_MATRIX`, `TOOLCHAIN_SELECTION`,
  `VSCODE_WORKSPACE_CONFIG`, `SESSION_HANDOFF`, `TEST_EVIDENCE`, language capability matrix
- Root `memory.txt`, `RESUME_HERE.md`, `NEXT_SESSION_PROMPT.md`, `GPT6_ASTRA_PROMPT.md`; persistent pointers
- Existing generated `docs/perf` and visual current/diff evidence refreshed by tests; approved baseline unchanged

## N. Remaining blockers and limitations

Actual native debugging/clangd semantics; .NET SDK/NetCoreDbg; Android SDK/emulator/image/AVD; Flutter.
M10/VAVD-M5/Flutter M12 remain incomplete. Full evaluated solutions/build graphs, native attach/source
maps/logpoints, arbitrary compiler query-driver config, header inference and cross-platform acceptance
are not claimed. Build history is bounded/non-durable; stat identity is not publisher authenticity.
No full WCAG/screen-reader certification or universal performance guarantee.

## O. Next milestone

The smallest useful external step is explicit approval/selection of the documented compatible
clangd and/or LLDB-DAP package, then genuine multi-file semantics and MSVC breakpoint/stack/locals/step
acceptance. Do not repeat broad absent-tool discovery or install full mobile SDKs for this native task.

## P. Repository integrity

No installations, downloads of tool binaries, licenses, global PATH/virtualization changes, proprietary
debugger extraction, staging, commits, pushes, signing, releases or deployment. Existing dependencies
and local deterministic test fixtures only. All user/untracked work preserved. Git remains unborn
master with zero tracked files; database head35. The requested primary-model name did not change the
host/session model; no model switch is claimed.
