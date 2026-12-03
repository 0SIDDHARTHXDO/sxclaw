import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase } from '@openassist/database'
import { describe, expect, it } from 'vitest'
import { CodeTaskService } from './code-task-service'
import { TaskRunLedger } from './task-run-ledger'
import { ledgerWorkspaceId } from './run-ledger'

describe('CODE task durable ledger projection', () => {
  it('records actual stderr/exit 3 and persists only safe outcome metadata', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-run-ledger-task-'))
    const database = openDatabase(join(root, 'app.sqlite'))
    const ledger = new TaskRunLedger(database, () => root)
    const service = new CodeTaskService({ getWorkspaceRoot: () => root, onEvent: (event) => ledger.observe(event), runTimeoutMs: 15000 })
    try {
      await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { verify: 'node verify.cjs' } }))
      await writeFile(join(root, 'verify.cjs'), "process.stderr.write('private-runner-output'); process.exitCode = 3")
      const result = await service.runToCompletion('npm:verify')
      expect(result.run.exitCode).toBe(3)
      expect(result.output).toContain('private-runner-output')
      const detail = database.runs.getRun(result.run.id)!
      expect(detail.run).toMatchObject({ profileId: 'code-task', origin: 'code', status: 'failed', workspaceId: ledgerWorkspaceId(root) })
      expect(detail.events.map((event) => event.type)).toEqual(['run.started', 'action.started', 'command.completed', 'run.failed'])
      expect(detail.events[2]?.payload).toMatchObject({ exitCode: 3, stderrBytes: expect.any(Number), durationMs: expect.any(Number) })
      expect(JSON.stringify(detail)).not.toContain('private-runner-output')
      expect(JSON.stringify(detail)).not.toContain('npm:verify')
      expect(JSON.stringify(detail)).not.toContain(root)
    } finally {
      await service.shutdown()
      database.close()
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
  }, 25000)

  it.each(['spawn-error', 'timeout'] as const)('projects real %s outcomes without raw errors or output', async (reason) => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-task-outcome-ledger-'))
    const database = openDatabase(join(root, 'app.sqlite'))
    const ledger = new TaskRunLedger(database, () => root)
    const service = new CodeTaskService({
      getWorkspaceRoot: () => root, onEvent: (event) => ledger.observe(event), runTimeoutMs: 1_000,
      ...(reason === 'spawn-error' ? { baseEnv: { PATH: join(root, 'no-runtime') } } : {})
    })
    try {
      await writeFile(join(root, 'Cargo.toml'), '[package]\nname="fixture"\nversion="0.0.0"')
      await writeFile(join(root, 'package.json'), JSON.stringify({ scripts: { forever: 'node forever.cjs' } }))
      await writeFile(join(root, 'forever.cjs'), 'setInterval(() => {}, 1000)')
      const result = await service.runToCompletion(reason === 'spawn-error' ? 'cargo:build' : 'npm:forever')
      expect(result.run).toMatchObject({ state: 'failed', reason })
      const detail = database.runs.getRun(result.run.id)!
      expect(detail.run.status).toBe('failed')
      expect(detail.events.map((event) => event.type)).toEqual(['run.started', 'action.started', 'command.completed', 'run.failed'])
      expect(detail.events[2]?.payload).toMatchObject({ outcome: 'failed', reason })
      expect(JSON.stringify(detail)).not.toContain(root)
      expect(JSON.stringify(detail)).not.toContain('forever')
    } finally {
      await service.shutdown()
      database.close()
      await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
  }, 20_000)

  it('deduplicates lifecycle events and retains the original workspace identity', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-task-ledger-'))
    const database = openDatabase(join(root, 'app.sqlite'))
    let workspace = 'original-workspace'
    const ledger = new TaskRunLedger(database, () => workspace)
    const run = { id: randomUUID(), taskId: 'private-task', label: 'private label', state: 'running' as const, exitCode: null, startedAt: 1, durationMs: null }
    try {
      ledger.observe({ type: 'run', run })
      ledger.observe({ type: 'run', run })
      workspace = 'new-workspace'
      ledger.observe({ type: 'output', runId: run.id, stream: 'stdout', chunk: 'sensitive' })
      const finished = { ...run, state: 'stopped' as const, durationMs: 10 }
      ledger.observe({ type: 'run', run: finished })
      ledger.observe({ type: 'run', run: finished })
      const detail = database.runs.getRun(run.id)!
      expect(detail.run.workspaceId).toBe(ledgerWorkspaceId('original-workspace'))
      expect(detail.events.filter((event) => event.type === 'run.stopped')).toHaveLength(1)
      expect(detail.events[2]?.payload.stdoutBytes).toBe(9)
      expect(JSON.stringify(detail)).not.toMatch(/sensitive|private-task|private label/)
    } finally { database.close(); await rm(root, { recursive: true, force: true }) }
  })
})
