/**
 * REAL Node.js debugging (Milestone 28).
 *
 * Drives the production `IdeService` + its built-in CDP→DAP adapter against a real
 * Node process: the debuggee is spawned with `--inspect-brk` on loopback, the
 * adapter speaks the inspector protocol over WebSocket, and every fact asserted
 * here (verified breakpoint, paused location, frame, variable values, exit) comes
 * from a `Debugger.paused` / `Runtime.getProperties` response.
 *
 * This is not a mocked adapter: the only first-party part is the protocol bridge.
 * See `node-inspector-adapter.ts` for why the maintained js-debug adapter cannot
 * be provisioned standalone.
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { IdeService } from './ide-service'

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

describe('IdeService — real Node.js debug session', () => {
  it('binds a breakpoint, stops there, exposes frames and variables, continues and exits', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-debug-'))
    roots.push(workspace)
    // Line 3 (1-based) is the breakpoint target: `  return total`.
    await writeFile(
      join(workspace, 'main.js'),
      [
        'function add(a, b) {',
        '  const total = a + b',
        '  return total',
        '}',
        'const result = add(2, 40)',
        'console.log(`result=${result}`)',
        ''
      ].join('\n'),
      'utf8'
    )

    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined
    })

    try {
      const launched = await service.launchDap({
        adapterId: 'node-inspector',
        program: 'main.js',
        args: [],
        stopOnEntry: false,
        breakpoints: [{ path: 'main.js', items: [{ line: 3, condition: null, logMessage: null }] }]
      })
      expect(launched.adapterId).toBe('node-inspector')

      const stopped = await waitFor(() => {
        const session = service.listDapSessions()[0]
        return session !== undefined && session.state === 'stopped' && session.stackFrames.length > 0 ? session : null
      })
      expect(stopped).not.toBeNull()
      // A breakpoint the DEBUGGER accepted, not one we merely asked for.
      expect(stopped?.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === 3)).toBe(true)
      expect(stopped?.lastStop?.reason).toBe('breakpoint')

      const frame = stopped?.stackFrames[0]
      expect(frame?.sourcePath).toBe('main.js')
      expect(frame?.line).toBe(3)
      expect(frame?.name).toContain('add')

      const withVariables = await waitFor(() => {
        const session = service.listDapSessions()[0]
        return session !== undefined && session.variables.some((variable) => variable.name === 'total') ? session : null
      })
      const variables = withVariables?.variables ?? []
      expect(variables.find((variable) => variable.name === 'total')?.value).toBe('42')
      expect(variables.find((variable) => variable.name === 'a')?.value).toBe('2')

      const sessionId = launched.id
      await service.controlDap({ sessionId, action: 'continue' })
      const finished = await waitFor(() => {
        const current = service.listDapSessions()[0]
        if (current === undefined) return null
        return current.state === 'exited' || current.state === 'disconnected' ? current : null
      })
      expect(finished?.state).toBe('exited')

      await service.controlDap({ sessionId, action: 'disconnect' })
      expect(service.listDapSessions()[0]?.state).toBe('disconnected')
      await service.disposeForWorkspaceChange()
      expect(service.listDapSessions()).toHaveLength(0)
    } finally {
      await service.shutdown()
    }
  }, 120_000)

  it('reports a missing program honestly instead of a phantom session', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-node-debug-bad-'))
    roots.push(workspace)
    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined
    })
    try {
      // The service reports a FAILED session (the UI has a surface for it) rather
      // than inventing a live one. The reason must name the real cause.
      const session = await service.launchDap({
        adapterId: 'node-inspector',
        program: 'missing.js',
        args: [],
        stopOnEntry: false,
        breakpoints: []
      })
      expect(session.state).toBe('failed')
      expect(session.error ?? '').toMatch(/does not exist|Cannot find module/u)
    } finally {
      await service.shutdown()
    }
  }, 60_000)
})
