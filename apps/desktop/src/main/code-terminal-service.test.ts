import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type nodePtyModule from 'node-pty'
import type { CodeTermEvent } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeTerminalError, CodeTerminalService } from './code-terminal-service'

/**
 * Existing integration cases drive a REAL PTY (node-pty on ConPTY) in a
 * temporary workspace; the lifecycle case controls exit notification ordering.
 * Terminal behaviour is a security surface — env scrubbing, cwd confinement,
 * risk gating — so integration assertions remain real-process checks.
 * Timeouts stay bounded; a hung PTY fails loudly.
 */

const temporaryDirectories: string[] = []
const liveServices: CodeTerminalService[] = []

interface Fixture {
  readonly service: CodeTerminalService
  readonly root: string
  readonly events: CodeTermEvent[]
}

const createFixture = (withWorkspace = true, baseEnv: NodeJS.ProcessEnv = process.env): Fixture => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-term-test-'))
  temporaryDirectories.push(directory)
  const root = join(directory, 'workspace')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'marker.txt'), 'hello-terminal\n')
  const events: CodeTermEvent[] = []
  const service = new CodeTerminalService({
    baseEnv,
    getWorkspaceRoot: () => (withWorkspace ? root : null),
    onEvent: (event) => events.push(event)
  })
  liveServices.push(service)
  return { service, root, events }
}

afterEach(async () => {
  while (liveServices.length > 0) await liveServices.pop()?.shutdown()
  // Native exit, not a guessed sleep, is the teardown barrier. Windows may
  // still briefly retain filesystem handles after the PTY closes.
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) {
      await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
    }
  }
})

const collectOutput = (events: CodeTermEvent[], sessionId: string, needle: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const deadline = Date.now() + 15_000
    const poll = (): void => {
      const data = events
        .filter((event) => event.type === 'data' && event.sessionId === sessionId)
        .map((event) => (event.type === 'data' ? event.chunk : ''))
        .join('')
      if (data.includes(needle)) {
        resolve()
        return
      }
      if (Date.now() > deadline) {
        reject(new Error(`Timed out waiting for ${JSON.stringify(needle)}. Got: ${JSON.stringify(data.slice(-400))}`))
        return
      }
      setTimeout(poll, 50)
    }
    poll()
  })

const expectTermError = async (fn: () => unknown, code: string): Promise<void> => {
  try {
    await fn()
  } catch (error) {
    expect(error).toBeInstanceOf(CodeTerminalError)
    expect((error as CodeTerminalError).code).toBe(code)
    return
  }
  throw new Error(`Expected CodeTerminalError ${code}, but the call succeeded.`)
}

describe('CodeTerminalService — teardown ownership', () => {
  it('stops an active command on shutdown and releases the workspace without waiting for its timeout', async () => {
    const { service, root } = createFixture()
    const running = service.exec({
      command: process.platform === 'win32'
        ? 'Set-Content -Path ready.txt -Value ready; Start-Sleep -Seconds 60'
        : 'echo ready > ready.txt && sleep 60',
      cwd: '', timeoutMs: 45_000
    })
    await expect.poll(() => existsSync(join(root, 'ready.txt')), { timeout: 8_000 }).toBe(true)
    await Promise.all([service.shutdown(), service.shutdown()])
    const result = await running
    expect(result.timedOut).toBe(false)
    expect(result.exitCode).not.toBe(0)
    await expectTermError(() => service.exec({command: 'echo late', cwd: '', timeoutMs: 5_000}), 'E-TERM-CLOSED')
    await expectTermError(() => service.create({cwd: '', cols: 80, rows: 24}), 'E-TERM-CLOSED')
  }, 15_000)

  it('waits for real PTY exits after kill/restart removes sessions from the visible pool', async () => {
    // Deterministically withhold native exit notifications: an empty UI pool is
    // not proof that ConPTY has released its pipes/native callbacks.
    const ptys: { kill: ReturnType<typeof vi.fn>; exit: () => void }[] = []
    const native = createRequire(import.meta.url)('node-pty') as typeof nodePtyModule
    const spy = vi.spyOn(native, 'spawn').mockImplementation(() => {
      let onExit: ((event: { exitCode: number }) => void) | undefined
      const kill = vi.fn()
      ptys.push({ kill, exit: () => onExit?.({ exitCode: 0 }) })
      return {
        onData: () => ({ dispose: () => undefined }),
        onExit: (handler: typeof onExit) => { onExit = handler; return { dispose: () => undefined } },
        kill
      } as unknown as nodePtyModule.IPty
    })
    let cleanup: Promise<void> | void = undefined
    try {
      const fixture = createFixture()
      const first = fixture.service.create({ shellId: 'cmd', cwd: '', cols: 80, rows: 24 })
      const second = fixture.service.restart(first.id)
      fixture.service.kill(second.id)
      expect(fixture.service.getState().sessions).toEqual([])
      let settled = false
      cleanup = fixture.service.shutdown()
      const done = Promise.resolve(cleanup).then(() => { settled = true })
      // Cross one event-loop turn so all promise continuations have run; there
      // is no elapsed-time guess and no native timing in this regression.
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(settled).toBe(false)
      ptys[0]!.exit()
      await new Promise<void>((resolve) => setImmediate(resolve))
      expect(settled).toBe(false)
      ptys[1]!.exit()
      await done
      expect(settled).toBe(true)
      expect(ptys.map((pty) => pty.kill.mock.calls.length)).toEqual([1, 1])
      // Native exit acknowledgements must not resurrect sessions removed by kill.
      expect(fixture.service.getState().sessions).toEqual([])
    } finally {
      for (const pty of ptys) pty.exit()
      await cleanup
      spy.mockRestore()
    }
  })
})

describe('CodeTerminalService — shells and sessions', () => {
  it('detects real shells honestly (availability, not wishful thinking)', () => {
    const fixture = createFixture()
    const state = fixture.service.getState()
    // On this Windows machine, cmd and powershell must exist; pwsh/gitbash/wsl
    // report their true status with a note when absent.
    const cmd = state.shells.find((shell) => shell.id === 'cmd')
    const powershell = state.shells.find((shell) => shell.id === 'powershell')
    expect(cmd?.available).toBe(true)
    if (process.platform === 'win32') expect(powershell?.available).toBe(true)
    else expect(cmd?.executable).toBe(process.env.SHELL ?? '/bin/bash')
    for (const shell of state.shells) {
      if (!shell.available) expect(shell.note).not.toBeNull()
    }
    expect(state.defaultShellId).not.toBeNull()
    expect(state.mode).toBe('pty')
  })

  it('refuses sessions without a workspace and outside the workspace', async () => {
    const fixture = createFixture(false)
    await expectTermError(() => fixture.service.create({ cwd: '', cols: 80, rows: 24 }), 'E-TERM-NO-WORKSPACE')

    const fixture2 = createFixture()
    await expectTermError(
      () => fixture2.service.create({ cwd: '../../Windows', cols: 80, rows: 24 }),
      'E-TERM-OUTSIDE'
    )
  })

  it('blocks input and restart across a trust or workspace change without blocking stop', () => {
    const { root } = createFixture()
    let active = root
    let trusted = true
    const service = new CodeTerminalService({ getWorkspaceRoot: () => active, isTrusted: () => trusted, onEvent: () => {} })
    liveServices.push(service)
    const config = { cwd: '', cols: 80, rows: 24 }
    const session = service.create(config, 'agent')
    trusted = false
    expect(() => service.create(config, 'agent')).toThrow(/trust/i)
    expect(() => service.write({ sessionId: session.id, data: 'x' })).toThrow(/trust/i)
    expect(() => service.restart(session.id)).toThrow(/trust/i)
    trusted = true
    active = root + '-other'
    expect(() => service.write({ sessionId: session.id, data: 'x' })).toThrow(/workspace/i)
    service.kill(session.id)
  })

  it('runs a real interactive shell: write → output round-trip', async () => {
    const fixture = createFixture()
    const session = fixture.service.create({ shellId: 'cmd', cwd: '', cols: 80, rows: 24 })
    expect(session.state).toBe('running')
    expect(session.exitCode).toBeNull()

    fixture.service.write({ sessionId: session.id, data: 'echo sxclaw-term-works\r' })
    await collectOutput(fixture.events, session.id, 'sxclaw-term-works')

    fixture.service.kill(session.id)
    const state = fixture.service.getState()
    expect(state.sessions.find((entry) => entry.id === session.id)).toBeUndefined()
  }, 20_000)

  it('restart produces a NEW session id, honestly', async () => {
    const fixture = createFixture()
    const session = fixture.service.create({ shellId: 'cmd', cwd: '', cols: 80, rows: 24 })
    const restarted = fixture.service.restart(session.id)
    expect(restarted.id).not.toBe(session.id)
    expect(restarted.shellId).toBe('cmd')
    expect(restarted.state).toBe('running')
  }, 20_000)
})

describe('CodeTerminalService — agent exec gating', () => {
  it('runs safe commands and captures structured output', async () => {
    const fixture = createFixture()
    const result = await fixture.service.exec({
      command: 'echo exec-round-trip',
      cwd: '',
      timeoutMs: 30_000
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('exec-round-trip')
    expect(result.timedOut).toBe(false)
  }, 30_000)

  it('refuses danger and caution commands without consent', async () => {
    const fixture = createFixture()
    await expectTermError(
      () => fixture.service.exec({ command: 'rm -rf build', cwd: '', timeoutMs: 5_000 }),
      'E-TERM-DANGER-CONFIRM'
    )
    await expectTermError(
      () => fixture.service.exec({ command: 'npm install lodash', cwd: '', timeoutMs: 5_000 }),
      'E-TERM-CAUTION-CONFIRM'
    )
  }, 30_000)

  it('honors recorded consent for gated commands', async () => {
    const fixture = createFixture()
    // Exercise the same caution classification without installing anything.
    const command = 'echo "npm install consent-granted"'
    await expectTermError(() => fixture.service.exec({command, cwd: '', timeoutMs: 5_000}), 'E-TERM-CAUTION-CONFIRM')
    const consented = await fixture.service.exec({
      command,
      cwd: '',
      timeoutMs: 15_000,
      confirmRisk: true
    })
    expect(consented.exitCode).toBe(0)
    expect(consented.stdout).toContain('consent-granted')
  }, 30_000)

  it('times out honestly and reports it', async () => {
    const fixture = createFixture()
    const result = await fixture.service.exec({
      command: process.platform === 'win32' ? 'powershell -NoProfile -Command "Start-Sleep -Seconds 30"' : 'sleep 30',
      cwd: '',
      timeoutMs: 1_500
    })
    expect(result.timedOut).toBe(true)
  }, 30_000)

  it('never leaks provider-shaped env into spawned shells', async () => {
    const fixture = createFixture(true, { ...process.env, OPENAI_API_KEY: 'fake-openai',
      ANTHROPIC_API_KEY: 'fake-anthropic', SXCLAW_TEST_MARKER: 'visible' })
    const result = await fixture.service.exec({
      command: process.platform === 'win32'
        ? 'Write-Output ("marker=" + $env:SXCLAW_TEST_MARKER + "," + $env:OPENAI_API_KEY + "," + $env:ANTHROPIC_API_KEY)'
        : 'echo "marker=$SXCLAW_TEST_MARKER,$OPENAI_API_KEY,$ANTHROPIC_API_KEY"',
      cwd: '',
      timeoutMs: 15_000
    })
    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim()).toBe('marker=visible,,')
  }, 30_000)
})

