# IDE completion programme

User scope (2026-11-15): three sequential phases, real sample projects and option-level verification, professional consistent UI, manual coding and AI coding. This is the requested scope, not a declaration that parity is complete.

## Phase 1 — general coding workspace (ACTIVE)

Languages: Java, Python, JavaScript/TypeScript, HTML/CSS and other existing general templates. Existing native implementations include editor, filesystem, Git, terminal, tasks, LSP, DAP, previews, AI patch review and an extension subset.

Acceptance workstreams:
1. Editor/document integration: positions/ranges/selections/text edits, live documents, unsaved buffers, versioned edits, undo, save, conflict handling, multi-file edits.
2. Extensions: real VSIX lifecycle and dependency/API matrix, standard runtime interoperability, commands/views/settings/keybindings, editor/language/debug/task APIs. Do not mark installed as universally working.
3. Languages: actual Java/Python/web/TS samples with completion, diagnostics, navigation, format, run, debug, test and error recovery. Additional templates require their own receipt.
4. Preview: static web and framework/server preview lifecycle, refresh, failures, navigation and isolation. Native programs are run/debugged rather than falsely presented as web previews.
5. AI: context, streaming, proposed edits, diff review, apply/reject, unsaved conflicts, build/test feedback and cancellation.
6. UX: coherent layouts, keyboard/focus, resizing, discoverability, loading/empty/error states. Screenshots of actual workflows, not standalone mockups only.

Gate: feature inventory tied to executable checks; unsupported/missing entries remain open. Full VS Code A-to-Z compatibility is a large remaining architecture programme, not satisfied by current subset tests.

## Phase 2 — native and .NET application development (QUEUED)

C/C++ and C# are also usable in general editors; this phase adds workload-oriented experiences. Verify compiler/SDK discovery, selected installation, CMake/MSBuild/solutions, configuration/targets, build/run/debug/test, packaging, GUI workloads and designers. Toolchain size is workload-dependent. Preserve explicit SDK licence review. Use actual C++ and modern .NET sample applications and qualified debugger adapters.

Gate: installed workload paths tested end to end; project creation alone does not prove compilation or GUI development.

## Phase 3 — Android and Flutter development (QUEUED)

Verify Kotlin/Java and Dart language tools, Gradle/Pub, SDK management, modules/variants, devices/emulators, deployment, debugging, logs, hot reload, UI preview/designer support, release artifacts and failures. Test real sample applications on a qualified device/emulator.

Gate: actual build/deploy/debug receipts, not only scaffold/device-list UI tests.

## Baseline

rc54: desktop workspace placement, mobile Extensions access, declarative compatibility status and Kotlin-script mapping fixes. See session-quality/DELIVERY-rc54.md and IDE-COMPATIBILITY.md. Signing and clean-machine release qualification are separate final release gates.

## Current increment

rc70 removes the single-file restriction for opted-in runtime extensions: relative CommonJS/JSON,
directory main/index, singleton caches, circular imports and module-local paths now execute inside
the same permission-controlled host. The real developer-tools VSIX is split into package files so
its existing UI acceptance depends on the new loader. See session-quality/DELIVERY-rc70.md for
exact-candidate verification. Broader Node/npm/VS Code API compatibility remains open.

rc59–65 add unsaved document reads, permission-controlled edits/save, bounded multi-document edits with rollback, observed document lifecycle and stable read-only primary-editor selections. rc65 full repository regression: 6376 passed, 13 environment-gated skips. rc66 enables previously skipped real MinGW/GDB qualification, fixes pending breakpoint locations/updates, and verifies compiled-executable debugging in the packaged UI. Real Flutter discovery and Android emulator boot/screenshot/shutdown also pass. Exact evidence and limitations are in session-quality/DELIVERY-rc66.md. These are bounded implementations and qualification results, not general VS Code compatibility or complete native/mobile workloads. Phase 1 remains ACTIVE; phases 2 and 3 have preliminary evidence but their full acceptance gates remain open.
