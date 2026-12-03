# Editor session restoration

Session U hardens the Session T content-hydration fix. State is stored in the existing per-workspace
UI state row (`codefs.setUiState`) and requires no database migration.

## Restored

- Open tabs and their order, pinned tabs, active tab and the MRU seed.
- Bounded batches of four saved files; the active file is read first.
- Source content for every restored tab, without changing the saved selection/pins/MRU.
- Cursor, selection and scroll per tab, restored when the model attaches; a pending Problems/Debug
  reveal wins over the saved position.
- Per-tab read failures: the editor shows the real message plus **Retry file**, not a blank buffer.
- Immediate active-tab/open persistence and a pagehide flush so an immediate reload sees the latest
  selection.

## Ownership and safety

- A workspace generation rejects a file read that resolves after a project switch.
- Reads are tied to the initiating workspace; closing a tab/workspace prunes its cache, error and view
  state.
- Existing external-conflict flow is retained: a save against changed disk content opens the conflict
  dialog, never overwrites silently, and Reload replaces the buffer with disk content.
- Dirty unsaved content is **not** persisted for crash recovery. Window/project close keeps the
  established save/discard decision flow; SXCLAW does not claim recovery of unsaved buffers after a
  process crash.

## Evidence

`tests/e2e/session-u-editor-restore.spec.ts`: 30 tabs, pinned active tab, cursor/selection/scroll,
file edit/save, actionable missing-file Retry across a real app restart with the same profile, and an
external conflict/reload. Controlled-IPC unit tests cover active-first hydration, stale-workspace
cancellation and bounded view-state persistence. See `SESSION_U_ACCEPTANCE.md` and
`docs/perf/session-u-editor-restore.json`.
