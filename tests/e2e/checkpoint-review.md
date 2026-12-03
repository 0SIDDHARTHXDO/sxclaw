# Checkpoint review/revert E2E evidence

PRD: `arreui.txt` §§17.3–17.4, 26, 32–35; workflow §4.

## Run

```sh
npm run build
npx tsc --noEmit -p tests/e2e/tsconfig.json
npx playwright test tests/e2e/checkpoint-review.spec.ts
```

Rebuild first. The fixture imports current production source, while Electron loads
`out/`; stale built migrations can reject the freshly seeded database. This was
observed during development (source schema v20 versus older built schema).

## Setup boundary

`checkpoint-fixture.ts` creates an isolated temporary workspace/profile before
Electron starts. It calls the existing typed `openDatabase`, Run Ledger repository,
`ledgerWorkspaceId`, and `CheckpointStore.snapshot` APIs. SQLite is closed before
launch. There is no raw SQL seeding, production fixture endpoint, renderer store
injection, IPC mock, provider response, generated model output, or successful agent
execution claim. The run is explicitly labelled as an E2E local fixture and ends
in `stopped`, not a claimed successful provider run. Only local task/run/event rows,
checkpoint blobs, and fixture workspace files are prepared.

The harness launches the real built Electron application with `OPENASSIST_E2E=1`
and its normal offline entry control. The existing typed `codefs.openFolder` IPC
opens the fixture workspace without a native dialog. Review, selection changes,
and revert then run exclusively through the mounted Runs UI and production
preload/main handlers. Typed `runs.get` only reads back evidence.

## Asserted

- Home → Runs tab activation/focus by arrow key, and terminal run selection by Enter.
- Persisted checkpoint ID/event and file checkboxes in the real mounted panel.
- Changed/current/restore metadata and the non-reversible external-side-effect warning.
- Original/current file contents are absent from the metadata-only review dialog.
- Escape closes the dialog and restores focus to its opener, including after conflict.
- External write after review causes the visible “file changed after review” error;
  both workspace files stay byte-identical to their pre-attempt content and no
  `checkpoint.reverted` event is written.
- Deselect/reselect keeps every file visible; deselect-all disables review/restore. Explicit Review selected files invokes the production IPC with the exact selection.
- Tab/Shift+Tab wrap within the same dialog after asynchronous loading; Escape and successful restore return focus to the opener.
- Successful selected-file restore preserves exact UTF-8/Unicode/CRLF bytes; the
  unselected file remains unchanged.
- UI success and ledger event agree with one persisted `checkpoint.reverted`
  event containing the checkpoint ID and `fileCount: 1`.

## Regression history and limits

The first functional fixture exposed two real renderer defects: a detached loading
dialog broke Tab wrapping, and detail reload remounted the opener after success.
Both are now fixed: `CheckpointReviewDialog.tsx` keeps one portal node and the
ledger cache retains detail for same-run refreshes. The test now asserts both
Tab directions and post-success focus restoration; it passed against the rebuilt
app (`outputs/meridian/run-actions-checkpoint-e2e.log`). Historical failing logs
remain `checkpoint-review-e2e-built.log` and `checkpoint-review-e2e-functional-2.log`.
This focused keyboard evidence is not a full accessibility/screen-reader audit.

The UI displays derived file metadata, not raw SHA hashes. This test is not a
provider/agent generation test, patch-producer integration test, live cloud test,
command-side-effect rollback test, performance measurement, screen-reader test,
clean-VM test, or cross-platform claim. The observed environment was Windows x64.

## Recorded results

- `npm run build`: exit 0, includes production typecheck;
  `outputs/meridian/checkpoint-review-build.log`.
- `npx tsc --noEmit -p tests/e2e/tsconfig.json`: exit 0;
  `outputs/meridian/checkpoint-review-e2e-typecheck.log`.
- Targeted functional checkpoint test, `--repeat-each=3`: **3 passed (13.6s)**;
  `outputs/meridian/checkpoint-review-e2e-final.log`.
- After harness environment typing correction: checkpoint test plus existing secure
  renderer smoke: **2 passed (8.8s)**;
  `outputs/meridian/checkpoint-review-e2e-final-with-smoke.log`.
