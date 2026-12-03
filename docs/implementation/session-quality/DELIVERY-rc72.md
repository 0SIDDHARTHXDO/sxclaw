# rc72 — live coding state and data-loss prevention

Status: the fixes below are implemented, packaged and verified. All runs for this increment have finished. This is not a declaration of full IDE parity or an error-free product.

## Changes

- Conflict Overwrite uses the normal guarded save lifecycle, preserving edits typed during the write and rejecting stale workspace responses. Conflict Reload holds the same per-file lock, preserves edits made during its read, rejects old workspace/cache responses and handles transport failures without losing dirty state.
- AI `@file` attachments read the live Monaco model, including unsaved text. A missing dirty model is reported instead of silently attaching its older saved copy; guarded sensitive files are refused. Reattaching the same context item replaces its previous snapshot and invalidates an older context review.
- Formatting captures a model revision and workspace identity before invoking the formatter. New typing, undo/redo, file changes or workspace switches prevent an old result from overwriting current code. Current successful formatting remains a single undoable edit.
- Windows npm formatter shims receive the required Electron-as-Node flag alongside the composed tool environment. The missing flag could launch a script in the wrong runtime mode in a packaged app.
- Language-server document synchronization follows shared models instead of only the primary editor. Separate per-file debounces cover split/background edits and cannot redirect pending changes to another active tab. Closed/replaced models and changed sessions discard pending updates.

## Evidence

- Initial regression: 24/24 pass. Expanded regression: 50/50 pass across eight files in 11.15s (`.local/rc72-regression.log`).
- The added actual-process formatter environment test reached its expected result but initially failed temporary-folder cleanup with EBUSY. Its disposable tool fixture now uses the stable repository process working directory; corrected formatter suite: 7/7 pass in 17.92s (`.local/rc72-format-unit-final.log`). The failed log is retained as `.local/rc72-format-unit.log`. A subsequent full typecheck caught optional process-environment values in that test fixture; its environment now filters undefined entries. These runs overlap and must not be summed as distinct tests.
- Final full build, workspace typechecks, verified Electron packaging and runtime smoke: exit 0 (`.local/rc72-final-package-retry.log`). Earlier package attempts are superseded.
- Packaged core acceptance: **9/9 pass, zero skips, zero retries, 317.08s** ([JSON results](rc72-acceptance.json), [launch receipts](rc72-acceptance-launches.jsonl)). This includes exact AI context review, unsaved file attachment/reattachment, both auto-save modes, focused-split Run, delayed-format cancellation and undo, real TypeScript diagnostics updated from the secondary split, fresh sessions after workspace switching, and external disk conflict recovery.
- The local AI provider records the actual request; the external formatter process deliberately waits while typing continues. These are controlled fixtures, not claims of external provider quality or Prettier rule coverage. TypeScript diagnostics use the real provisioned language server. AI context and split auto-save screenshots were visually inspected.
- Packaged extension regression: **1/1 pass, zero skips, zero retries, 45.12s** ([JSON results](rc72-extension-context.json), [launch receipt](rc72-extension-context-launches.jsonl)). The installed fixture VSIX exercises live unsaved document reads, selection, undoable extension edits, user and extension saves, document events, batch edits, and refusal to overwrite a conflicting disk change, alongside its tree/output/input controls. This qualifies the supported fixture APIs, not arbitrary marketplace extensions.
- Post-test artifact verification passed with the same installer hash. No SXCLAW, Windows task-job owner or esbuild processes remained in the final process check.

## Artifact

- Windows x64 unsigned installer: `release/manual-engineering-rc72-final/SXCLAW-0.1.0-rc.manual.72-x64-unsigned.exe`.
- Size: 211,201,121 bytes. SHA-256: `306EA1D460B7FB8E3F3B613FA512AC2D26F24D99E9232FB4B00B08D6AE2550A9`.
- The packaged main process, extension host and 108 renderer files match the compiled output. Source and archive hashes are recorded in [artifact evidence](rc72-artifact.json).

## Remaining product scope

Universal VSIX/Node/VS Code APIs, every Visual Studio and Android Studio workload/designer, all devices/platforms and signed clean-machine qualification remain outside the implemented subset. The rc70 Android guest ANR issue is unresolved; this increment does not modify that runtime. Formatting in this increment still targets the primary editor; secondary-editor formatting is not qualified. Large-project performance has not been newly qualified by these targeted regressions. See [compatibility inventory](IDE-COMPATIBILITY.md) and [programme](../IDE-THREE-PHASES.md). No credentials or external AI requests are needed for the controlled acceptance fixtures.
