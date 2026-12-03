# Session T — targeted audit and dependency map

Date: 2026-11-04. Starting point: Session S source and its existing MSVC/CMake/Ninja environment.
No SDK/compiler/debugger installation, disk-wide scan, system PATH change or Git commit was authorized.

## Starting gates

- Starting typecheck, unit suite and production build completed successfully (original log archived under `session-t-evidence`).
- Starting full Electron run: **152 passed, 2 failed, 6 skipped**, 160 total, 21.2 minutes, exit 1.
- The two failures were `performance-instrumented.spec.ts` (`typing.inserted === false`) and
  `typing-benchmark.spec.ts` (`latency === null`). Trace evaluation began under one millisecond after
  keyboard dispatch completed; failure screenshots contain the complete marker. This supports an
  observation race, not lost input or a proven CPU-contention diagnosis. Bounded post-input waits
  now retain the original key timestamp and existing latency assertions; no baseline/threshold changed.
- Git remains unborn `refs/heads/master`, zero tracked files. The substantially untracked worktree
  belongs to the user. Database schema head remains 35.

## Material findings and implemented boundary decisions

| Existing component | Finding | Session T integration |
|---|---|---|
| `DapClient` and stdio transport | UTF-16/string slicing for byte lengths, missing pending-request deadlines, unbounded disconnect | Byte framing, bounded request and disposal lifetimes, early initialized latch, raw byte pipes |
| `IdeService` native launch | Launch awaited before configuration, ignored configuration failure | Dispatch launch, await initialized, set breakpoints/configure, then await launch; failures dispose owned resources |
| `IdeService` debugpy | Same deferred-response dependency surfaced after timeout fix | Use the configuration handshake; genuine Node/debugpy regression rerun |
| Native registry/profile mapping | LLDB18 unsupported flags and env object; GDB14 ignores stopOnEntry | Stdio LLDB; env string array; GDB native DAP with main-stop field and deliberate environment inheritance |
| Environment selections | clangd role absent; adapter version confused with transport | Optional existing clangd selection; bounded actual initialize-only adapter validation |
| Native PE/PDB validator | Identity evidence sound, but not runtime acceptance | Retained, with explicit six-level policy and no automatic Runtime Verified promotion |
| CMake File API | Database path only | Bounded exact entry/command parser, configuration/project association and safety refusal |
| Existing LSP manager | Session identity omitted compile configuration; renderer failed to retry | Configuration fingerprints, file watchers, owner-generation invalidation and renderer cache refresh |
| Project Explorer | Top-level state only; nested labels and refresh races | Stable nested identities, open/closed nodes, selection/filter/scroll, deduped source/header groups |
| Managed development tasks | Recent failed build not represented in debug preflight | Bounded owner-local build outcome records; failed/in-progress builds cannot debug old output |

## Dependency map

`ToolchainSelections` feeds the existing Environment composer, then owner-scoped child environment.
CMake preferences plus File API select a confined compilation database. Its validated data and exact
clangd executable configure the existing `IdeService`, not a new language-server runner. Session
fingerprints/watchers invalidate only the owning service; old sessions are removed before cleanup awaits.

Native readiness uses the same selected environment, CMake target/artifact, PE/PDB validator and
initialize-only probe. Actual launch remains in `IdeService` with the existing breakpoints/stack/locals/UI.
Build and preLaunchTask continue through `CodeTaskService`. Passive project reads never execute build tools.

## Evidence boundaries

Native DAP framing/ordering tests use scripted protocol peers and prove protocol behavior only.
Compilation-database tests include real MSVC/Ninja generation, but no genuine clangd semantics.
The installed MSVC compiler is not evidence of a native debugger. The previously bounded absence of
LLDB-DAP/GDB/clangd is retained without repeated filesystem searches. Proprietary VS debugger components
remain unused. See `SESSION_T_INSTALLATION_APPROVAL_PLAN.md` for source-level package evidence and unknowns.

The selected clangd database is an owned temporary snapshot of validated entries, not a second read
of mutable command text. Canonical file/directory metadata is serialized while command strings and
argv remain exact. Watchers and cheap identity checks invalidate the owning session, then dispose the
snapshot. This is not containment against a hostile same-user process. The LSP byte parser also gained
Unicode and oversized-header/body regression tests.

## Deliberate limitations

No native attach/remote endpoints, evaluated Visual Studio solution parity, automatic SDK acquisition,
clangd query-driver configuration, semantic certification, or runtime debugger verification is inferred.
CMake database freshness checks cover the manifest/cache/database and selected reply metadata, not a
complete CMake dependency graph. Runtime verification remains a separate milestone after approved tools.
