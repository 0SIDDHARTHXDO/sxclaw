import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { createDefaultToolRegistry } from '@openassist/tools'
import { afterEach, describe, expect, it } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { CheckpointStore } from './checkpoint-store'
import { ToolRunner } from './tool-runner'
import { ledgerWorkspaceId } from './run-ledger'

const roots: string[] = []
const databases: OpenAssistDatabase[] = []

afterEach(() => {
  while (databases.length > 0) databases.pop()?.close()
  while (roots.length > 0) rmSync(roots.pop()!, { recursive: true, force: true })
})

describe('ToolRunner and CheckpointStore integration', () => {
  it('snapshots a real model file write and restores the original bytes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-tool-checkpoint-'))
    roots.push(root)
    const workspace = join(root, 'workspace')
    mkdirSync(workspace, { recursive: true })
    const blobs = join(root, 'blobs')
    const database = openDatabase(join(root, 'db.sqlite'))
    databases.push(database)
    const task = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Tool checkpoint' })
    const run = database.runs.createRun({
      taskId: task.id,
      workspaceId: task.workspaceId,
      mode: 'act',
      modelId: 'fixture',
      profileId: 'chat',
      origin: 'composer'
    })
    database.runs.appendEvent({ runId: run.id, type: 'run.started' })
    const store = new CheckpointStore(database, blobs)
    let approvals: ApprovalGateway | undefined
    approvals = new ApprovalGateway({
      timeoutMs: 100,
      send: (request) => {
        queueMicrotask(() => approvals?.respond({ requestId: request.id, response: 'approve' }))
        return true
      }
    })
    const runner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      approvals: approvals!,
      getWorkspace: () => ({ path: workspace, name: 'workspace' }),
      getWorkspaceTrust: () => 'trusted',
      checkpointBeforeWrite: async (input) => {
        const checkpoint = await store.snapshot(input)
        if (checkpoint === null) throw new Error('checkpoint was not created')
      }
    })

    writeFileSync(join(workspace, 'answer.txt'), 'before\n')
    const outcome = await runner.execute(
      { id: 'call-write', name: 'write_file', arguments: JSON.stringify({ path: 'answer.txt', content: 'after\n' }) },
      { runId: run.id, signal: new AbortController().signal, emit: () => undefined }
    )
    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace, 'answer.txt'), 'utf8')).toBe('after\n')

    const detail = database.runs.getRun(run.id)
    const checkpointId = detail?.checkpoints[0]?.id
    expect(checkpointId).toBeDefined()
    database.runs.appendEvent({ runId: run.id, type: 'run.completed' })
    const review = await store.review({ runId: run.id, checkpointId: checkpointId!, workspaceRoot: workspace })
    await store.revert({
      runId: run.id,
      checkpointId: checkpointId!,
      workspaceRoot: workspace,
      reviewToken: review.reviewToken,
      paths: ['answer.txt']
    })
    expect(readFileSync(join(workspace, 'answer.txt'), 'utf8')).toBe('before\n')
  })
})
