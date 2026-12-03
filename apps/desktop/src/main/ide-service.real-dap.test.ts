/**
 * REAL debugging integration (Milestone 24).
 *
 * Drives the production `IdeService` against a REAL `debugpy` adapter and a real
 * Python runtime: launch handshake over TCP, a breakpoint that is actually
 * verified, execution stopped at the intended source line, the call stack naming
 * that file, the frame's variables holding the computed value, `continue` running
 * to completion, and a clean disconnect.
 *
 * Node's `js-debug` adapter is not published on npm (`@vscode/js-debug` 404s), so
 * it cannot be provisioned reproducibly here; Python is the proven runtime and
 * the Node row in the capability matrix says exactly that.
 *
 * Provisioning (once):  py -m pip install --user debugpy
 * The test SKIPS with that command when the module is missing.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DapSession } from '@openassist/shared-contracts'
import { IdeService } from './ide-service'

const debugpyReady = (): boolean => {
  const probe = spawnSync('python', ['-m', 'debugpy', '--version'], { encoding: 'utf8', timeout: 20_000 })
  return probe.status === 0
}

const ready = debugpyReady()

const roots: string[] = []

const waitFor = async <T>(read: () => T | null, timeoutMs = 30_000, stepMs = 50): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

describe.skipIf(!ready)('IdeService with the real debugpy adapter', () => {
  it('binds a breakpoint, stops there, exposes the frame and variables, continues and disconnects', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-dap-real-'))
    roots.push(workspace)
    // Line 1 def, line 2 assignment, line 3 return — the breakpoint goes on line 3.
    await writeFile(
      join(workspace, 'main.py'),
      'def add(a, b):\n    total = a + b\n    return total\n\nresult = add(2, 40)\nprint(f"result={result}")\n',
      'utf8'
    )

    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined
    })

    try {
      const launched = await service.launchDap({
        adapterId: 'debugpy',
        program: 'main.py',
        args: [],
        stopOnEntry: false,
        breakpoints: [{ path: 'main.py', items: [{ line: 3, condition: null, logMessage: null }] }]
      })

      // The adapter really bound the breakpoint and really stopped on it.
      const stopped = await waitFor(() => {
        const session = service.listDapSessions()[0]
        return session !== undefined && session.state === 'stopped' && session.stackFrames.length > 0
          ? session
          : null
      })
      expect(stopped).not.toBeNull()
      expect(stopped?.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === 3)).toBe(true)
      expect(stopped?.lastStop?.reason).toBe('breakpoint')

      const frame = stopped?.stackFrames[0]
      expect(frame?.sourcePath).toBe('main.py')
      expect(frame?.line).toBe(3)
      expect(frame?.name).toContain('add')

      // Variables of the stopped frame carry the computed value.
      const withVariables = await waitFor(() => {
        const session = service.listDapSessions()[0]
        return session !== undefined && session.variables.some((variable) => variable.name === 'total') ? session : null
      })
      const total = withVariables?.variables.find((variable) => variable.name === 'total')
      expect(total?.value).toContain('42')
      const localA = withVariables?.variables.find((variable) => variable.name === 'a')
      expect(localA?.value).toContain('2')

      // Continue: the program runs to completion and the adapter reports it.
      const sessionId = launched.id
      const session: DapSession | undefined = service.listDapSessions()[0]
      expect(session).toBeDefined()
      await service.controlDap({ sessionId, action: 'continue' })
      const finished = await waitFor(() => {
        const current = service.listDapSessions()[0]
        return current !== undefined && (current.state === 'exited' || current.state === 'disconnected')
          ? current
          : null
      })
      expect(finished?.state).toBe('exited')

      // Disconnect: the session is closed and nothing is left running.
      await service.controlDap({ sessionId, action: 'disconnect' })
      expect(service.listDapSessions()[0]?.state).toBe('disconnected')
      await service.disposeForWorkspaceChange()
      expect(service.listDapSessions()).toHaveLength(0)
    } finally {
      await service.shutdown()
    }
  }, 180_000)

  it('refuses to launch an adapter in an untrusted workspace', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-dap-untrusted-'))
    roots.push(workspace)
    await writeFile(join(workspace, 'main.py'), 'print("never runs")\n', 'utf8')
    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'untrusted',
      onEvent: () => undefined
    })
    await expect(
      service.launchDap({ adapterId: 'debugpy', program: 'main.py', args: [], stopOnEntry: false, breakpoints: [] })
    ).rejects.toMatchObject({ code: 'IDE_WORKSPACE_UNTRUSTED' })
    expect(service.listDapSessions()).toHaveLength(0)
  })
})
