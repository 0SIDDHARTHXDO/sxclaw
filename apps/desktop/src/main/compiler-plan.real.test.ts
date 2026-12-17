import { test, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CodeTaskService } from './code-task-service'

test.skipIf(process.platform !== 'win32' || !process.env.SXCLAW_QUOTE_LAB)(
  'Windows orders lab builds native libraries and reloads a live managed method',
  async () => {
    const base = await mkdtemp(join(tmpdir(), 'SXCLAW prices '))
    const root = join(base, 'Lab')
    const started: string[] = []
    const service = new CodeTaskService({
      getWorkspaceRoot: () => root,
      onEvent: (e) => {
        if (e.type === 'run' && e.run.state === 'running') started.push(e.run.taskId)
        if (e.type === 'run') console.log(e.run.taskId, e.run.state, e.run.durationMs)
        if (e.type === 'output') output = (output + e.chunk).slice(-5000)
      }
    })
    let output = ''
    try {
      execFileSync('python', ['examples/phase1/quote_lab.py', root], { windowsHide: true })
      const state = await service.detect()
      const plan = state.tasks.find((t) => t.id.startsWith('compiler:plan:'))
      const watch = state.tasks.find((t) => t.id.startsWith('dotnet:watch:'))
      console.log(
        state.notes,
        state.tasks.map((t) => t.id)
      )
      expect(plan).toBeDefined()
      expect(watch).toBeDefined()
      const run = async (id: string) => {
        output = ''
        const result = await service.runToCompletion(id, undefined, undefined, undefined, { allowNetwork: true })
        expect(result.run.state, result.output.slice(-1200)).toBe('passed')
      }
      await expect(service.runToCompletion(plan!.id)).rejects.toMatchObject({ code: 'E-TASK-NETWORK-CONSENT' })
      expect(started).toEqual([])
      await run(plan!.id)
      const check = () => execFileSync('python', [join(root, 'audit/main.py')], { encoding: 'utf8', windowsHide: true })
      const audit = check()
      console.log(audit)
      expect(audit).toContain('Verified 200 orders')
      const native = join(root, 'discount/target/debug/discount.dll')
      const before = await stat(native)
      await run(plan!.id)
      expect((await stat(native)).mtimeMs).toEqual(before.mtimeMs)
      expect(check()).toEqual(audit)
      const handle = await service.run(watch!.id, { allowNetwork: true })
      const poll = () => readFile(join(root, 'orders/quote.txt'), 'utf8').catch(() => '')
      await expect.poll(poll, { timeout: 90000, interval: 300 }).toMatch(/^\d+ \d+$/u)
      const [pid, sum] = (await poll()).split(' ')
      expect(audit.trim().endsWith(' ' + sum)).toBe(true)
      await writeFile(
        join(root, 'orders/Pricing.cs'),
        'static class Pricing { public static int Adjustment() => 37; }\n'
      )
      await expect.poll(poll, { timeout: 50000, interval: 300 }).toBe(pid + ' ' + (Number(sum) + 37))
      console.log('Same process after edit', pid, sum, await poll())
      service.stop(handle.id)
      await expect
        .poll(() => service.getState().runs.find((r) => r.id === handle.id)?.state, { timeout: 15000 })
        .toBe('stopped')
      await writeFile(join(root, 'discount/src/lib.rs'), 'compile_error!("intentional stop");\n')
      started.length = 0
      await expect(
        service.runToCompletion(plan!.id, undefined, undefined, undefined, { allowNetwork: true })
      ).rejects.toMatchObject({ code: 'E-TASK-DEPENDENCY-FAILED' })
      expect(started).toEqual(['cargo:build@discount'])
    } catch (error) {
      console.error(output.slice(-2200))
      throw error
    } finally {
      await service.shutdown()
      await rm(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 })
    }
  },
  360000
)
