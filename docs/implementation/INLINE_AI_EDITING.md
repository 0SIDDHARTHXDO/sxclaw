# Inline AI editing architecture — Session L

## Why

Session K separated *proposal existence* from *review visibility*, but the only review surface was
the full-area Changes overlay. Session L renders the actual proposed edit inside the central Monaco
editor while preserving the original source and every existing approval/security boundary.

## Data flow

```
provider text
  → code-ai-service parses a strict JSON proposal
  → code-patch-service persists Patch ops + baseHashes
  → codepatch.review returns real before/after per file (MAIN, against current disk)
  → patch-store.inlineFiles / inlineIssues
  → inline-diff.computeInlineHunks(before, after)        (presentation only)
  → Monaco red decorations + green read-only view zones
  → user Accept/Reject
  → codepatch.apply / codepatch.rejectFile               (base hash + dirty + confinement)
  → editor buffer reloaded only after a confirmed write
```

The renderer never invents a diff and never writes. `codepatch.review` already recomputes against
current disk, so a stale conflict becomes an issue row rather than a misleading preview. The overlay
still opens only through explicit Review Changes and hides the inline layer while open; closing it
restores the inline preview.

## Modules

| Module | Responsibility |
|---|---|
| `apps/renderer/src/code/inline-diff.ts` | Bounded line map. Common prefix/suffix trim + LCS capped at 4M cells; beyond the cap one honest coarse hunk. Pure and unit-tested. |
| `apps/renderer/src/code/CodeInlineAIPreview.tsx` | Monaco decorations/view zones, hunk navigation, accept/reject, stale detection. |
| `apps/renderer/src/code/patch-store.ts` | `inlinePatchId`, real review files/issues, filtering decided files, preview refresh after a decision. |
| `apps/renderer/src/code/monaco-setup.ts` | Neutral editor themes and semantic syntax hues. |
| `apps/renderer/src/styles/inline-ai.css` | Red/green inline surfaces, AI Chat polish, staged update review, focus/reduced-motion rules. |
| `apps/renderer/src/code/vscode-settings.ts` | JSONC `.vscode/settings.json` reader and supported editor subset. |
| `apps/desktop/src/main/extension-service.ts` | Staged update review, recoverable package copy, rollback. |
| `apps/desktop/src/main/code-chat-service.ts` | One provider/model registry for IDE chat. |

## Visual states

- **Analyzing / preparing:** the normal editor; the compact AI action card shows the real context
  disclosure/progress. No invented edits.
- **Valid proposal:** changed old lines get a subtle red whole-line background and gutter; proposed
  new lines appear in green read-only view zones with exact text and editor line height. Unchanged
  text keeps normal syntax highlighting.
- **Review:** the bottom inline bar names the file, `+/-`, `Change n of m`, and offers previous/next,
  Review changes, Reject file, Accept file and dismiss.
- **Applied/rejected:** the decision path removes that file's preview; a rejected file's bytes are
  untouched. A successful Accept reloads the clean model from disk.
- **Stale:** editing the buffer (or a model/disk mismatch) removes the map and shows a warning with
  Refresh/Review actions. No decoration is left over a different byte range.

## Integrity and safety

- Source model mutation happens only through `codepatch.apply`; inline code has no filesystem/IPC
  write path of its own.
- `baseHashes`, dirty buffers, workspace confinement, symlink refusal, per-op issues and rollback are
  unchanged from the existing patch engine.
- Acceptance is file-level. Hunk-level apply is deliberately not offered because MAIN's apply
  boundary is per-path; the hunk controls only navigate.
- View zones are built with `textContent`, never HTML, so proposed text cannot inject markup.
- Decorations are tracked per model and disposed on tab switch/cleanup. Zones use `heightInPx`
  computed from the editor's real line height to avoid overlapping the next source line.
- `decided` filtering prevents a rejected/applied file from reappearing when `reviewExisting`
  recomputes all ops for conflict visibility.
- Large files: the LCS table is capped; when exceeded the preview is a single coarse hunk, still
  based on the real before/after.

## Test evidence

- `inline-diff.test.ts` — insertion at top, middle insertion, deletion, replacement, multiple hunks,
  repeated lines, exact new-line extraction.
- `ai-coding.spec.ts` — real proposal, no overlay, red/green DOM, unchanged bytes before approval,
  reject preserves bytes, second proposal accepted writes, multi-file Explorer markers and per-file
  preview, restart persistence.
- `vscode-config.spec.ts` — JSONC settings override `.editorconfig` and produce four-space saved
  indentation.
- Screenshots: `.utim_tmp/shots/session-l/01-inline-red-green.png`,
  `02-inline-accepted.png`, `03-shared-model-selector.png`.
