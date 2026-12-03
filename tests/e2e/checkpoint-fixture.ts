/**
 * Durable, local-only setup for the checkpoint UI journey (arreui §§17,26,35).
 * Runs BEFORE Electron starts: no live SQLite writer is raced, no renderer state
 * is injected, and no provider/model response is fabricated. The production
 * typed repository and CheckpointStore create the same rows/blobs the app reads.
 * This module is test-only and is never imported by the shipped application.
 */
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '../../packages/database/src/database'
import { CheckpointStore } from '../../apps/desktop/src/main/checkpoint-store'
import { ledgerWorkspaceId } from '../../apps/desktop/src/main/run-ledger'

export const CHECKPOINT_TASK_TITLE = 'E2E local checkpoint fixture (no model execution)'
export const CHECKPOINT_RUN_ID = 'e2e-checkpoint-terminal-run'
export const RESTORE_PATH = 'restore.txt'
export const KEEP_PATH = 'keep.txt'
// Include CRLF, Unicode, and a final newline to catch text normalization on restore.
export const ORIGINAL_BYTES = Buffer.from('Original checkpoint bytes\r\nUnicode: café नमस्ते\r\n', 'utf8')
export const CHANGED_BYTES = Buffer.from('Changed after the snapshot\n', 'utf8')
export const EXTERNAL_BYTES = Buffer.from('External user edit AFTER review — must survive conflict\r\n', 'utf8')
export const KEEP_BYTES = Buffer.from('Unselected file must retain these bytes\n', 'utf8')

export interface CheckpointFixture {
  readonly root: string
  readonly profile: string
  readonly workspace: string
  readonly checkpointId: string
}

export async function createCheckpointFixture(): Promise<CheckpointFixture> {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-e2e-checkpoint-'))
  const profile = join(root, 'profile')
  const workspace = join(root, 'workspace')
  try {
    await mkdir(workspace)
    await writeFile(join(workspace, RESTORE_PATH), ORIGINAL_BYTES)
    await writeFile(join(workspace, KEEP_PATH), 'Original unselected file\n', 'utf8')
    const database = openDatabase(join(profile, 'db', 'app.db'))
    try {
      const workspaceId = ledgerWorkspaceId(workspace)
      const task = database.runs.createTask({ workspaceId, title: CHECKPOINT_TASK_TITLE })
      database.runs.createRun({
        id: CHECKPOINT_RUN_ID, taskId: task.id, workspaceId,
        mode: 'act', modelId: 'none-local-fixture', profileId: 'e2e-local-fixture', origin: 'code'
      })
      database.runs.appendEvent({ runId: CHECKPOINT_RUN_ID, type: 'run.started', payload: { fixture: true } })
      const store = new CheckpointStore(database, join(profile, 'blobs', 'checkpoints'))
      const checkpoint = await store.snapshot({
        runId: CHECKPOINT_RUN_ID, workspaceRoot: workspace, paths: [RESTORE_PATH, KEEP_PATH]
      })
      if (checkpoint === null) throw new Error('Checkpoint fixture snapshot was not persisted')
      await writeFile(join(workspace, RESTORE_PATH), CHANGED_BYTES)
      await writeFile(join(workspace, KEEP_PATH), KEEP_BYTES)
      // A terminal fixture record, explicitly not evidence of a model/tool run.
      database.runs.appendEvent({ runId: CHECKPOINT_RUN_ID, type: 'run.stopped', payload: { fixture: true } })
      if (database.runs.getRun(CHECKPOINT_RUN_ID)?.run.status !== 'stopped') {
        throw new Error('Checkpoint fixture must be terminal before Electron starts')
      }
      // Ensure the actual content-addressed blob, not just metadata, exists.
      const blob = checkpoint.files.find((file) => file.path === RESTORE_PATH)!
      if (!(await readFile(join(profile, 'blobs', 'checkpoints', blob.blobHash))).equals(ORIGINAL_BYTES)) {
        throw new Error('Checkpoint fixture blob differs from the original bytes')
      }
      return { root, profile, workspace, checkpointId: checkpoint.id }
    } finally {
      database.close()
    }
  } catch (error) {
    await rm(root, { recursive: true, force: true })
    throw error
  }
}
