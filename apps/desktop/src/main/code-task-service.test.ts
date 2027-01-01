import { createHash } from 'node:crypto'
import { zipSync } from 'fflate'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CodeTaskEvent, CodeTaskRun, EnvRunConfig, EnvRunConfigDraft } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeTaskError, CodeTaskService, dotnetRuntimeHint, RUN_FILE_INTERPRETERS, type CodeTaskRunConfigStore, type CodeTaskServiceOptions } from './code-task-service'
import * as msbuild from './msbuild-installation'
import { ledgerWorkspaceId } from './run-ledger'
import { projectTemplateFiles } from './code-project-templates'
import { emptyTestRun } from './verification-tasks'

/**
 * Task detection and execution against a REAL temp workspace — detection
 * reads real manifests and execution spawns real processes.
 */

const temporaryDirectories: string[] = []
const liveServices: CodeTaskService[] = []

it('explains a missing target runtime even when an SDK built the project', () => {
  const line = "Framework: 'Microsoft.NETCore.App', version '8.0.0' (x64)"
  for (const code of [0x80008096, 0x80008096 | 0]) {
    expect(dotnetRuntimeHint('dotnet:run', code, line)).toContain('Microsoft.NETCore.App 8.0.0 (x64)')
  }
  expect(dotnetRuntimeHint('dotnet:built:orders', 1, 'You must install or update .NET to run this application.')).toContain('--list-runtimes')
  expect(dotnetRuntimeHint('dotnet:build', 1, 'error CS1002')).toBeUndefined()
  expect(dotnetRuntimeHint('npm:test', 0x80008096, line)).toBeUndefined()
  expect(dotnetRuntimeHint('dotnet:run', 0, line)).toBeUndefined()
})

interface Fixture {
  readonly service: CodeTaskService
  readonly root: string
  readonly events: CodeTaskEvent[]
}

const createFixture = (files: Record<string, string> = {}, options: Partial<CodeTaskServiceOptions> = {}): Fixture => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-task-test-'))
  temporaryDirectories.push(directory)
  const root = join(directory, 'workspace')
  mkdirSync(root, { recursive: true })
  for (const [name, content] of Object.entries(files)) {
    const absolute = join(root, name)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, content)
  }
  const events: CodeTaskEvent[] = []
  const service = new CodeTaskService({
    getWorkspaceRoot: () => root,
    onEvent: (event) => events.push(event),
    runTimeoutMs: 15_000,
    ...options
  })
  liveServices.push(service)
  return { service, root, events }
}

// Killed children release their cwd asynchronously on Windows (taskkill /T /F
// itself runs asynchronously), so removal can hit EPERM/EBUSY for a moment after
// a run reports stopped. rmSync's own maxRetries does not reliably retry that
// EPERM, so retry here with real async waits up to a deadline. A directory still
// locked after the deadline means a child genuinely survived, and that fails.
const removeWhenReleased = async (directory: string): Promise<void> => {
  const deadline = Date.now() + 15_000
  for (;;) {
    try {
      rmSync(directory, { recursive: true, force: true })
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      const transient = code === 'EPERM' || code === 'EBUSY' || code === 'ENOTEMPTY'
      if (!transient || Date.now() > deadline) throw error
      await new Promise((resolve) => setTimeout(resolve, 250))
    }
  }
}

afterEach(async () => {
  while (liveServices.length > 0) await liveServices.pop()?.shutdown()
  vi.restoreAllMocks()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) await removeWhenReleased(directory)
  }
}, 30_000)

const waitForRunState = (
  events: CodeTaskEvent[],
  runId: string,
  state: 'passed' | 'failed' | 'stopped'
): Promise<void> =>
  new Promise((resolve, reject) => {
    const deadline = Date.now() + 20_000
    const poll = (): void => {
      const matched = events.some(
        (event) => event.type === 'run' && event.run.id === runId && event.run.state === state
      )
      if (matched) {
        resolve()
        return
      }
      if (Date.now() > deadline) {
        reject(new Error(`Timed out waiting for run ${runId} to reach ${state}.`))
        return
      }
      setTimeout(poll, 50)
    }
    poll()
  })

const expectTaskError = async (promise: Promise<unknown>, code: string): Promise<void> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(CodeTaskError)
    expect((error as CodeTaskError).code).toBe(code)
    return
  }
  throw new Error(`Expected CodeTaskError ${code}, but the call succeeded.`)
}

describe('CodeTaskService — detection', () => {
  for (const [kind,ids] of [
    ['go-mod',['go:vet','go:test','go:build']],
    ['rust-cargo',['cargo:check','cargo:test','cargo:build']],
    ['flutter-app',['flutter:pub-offline','flutter:analyze','flutter:test']]
  ] as const) {
    it.runIf(process.env.SXCLAW_STARTER_BUILD === '1')('checks fresh starter through the task service · '+kind,async () => {
      const files = projectTemplateFiles(kind,'Orders')
      const {service} = createFixture(Object.fromEntries(files.map(file=>[file.path,file.content])),{runTimeoutMs:120_000})
      const {tasks} = await service.detect()
      for (const id of ids) {
        expect(tasks.some(t => t.id === id),id).toBe(true)
        const {run,output} = await service.runToCompletion(id)
        expect(run.state,id+' '+output.slice(-1500)).toBe('passed')
        if (id.endsWith(':test')) {
          expect(emptyTestRun(id,output),output).toBe(false)
          expect(output).toMatch(/\bok\s+orders|1 passed|All tests passed/i)
        }
      }
    },240_000)
  }
  it('exposes local syntax and compiler checks for detected projects', async () => {
    const cases = [
      [{'Cargo.toml':'[package]\nname="tiny"\nversion="0.1.0"','src/lib.rs':'pub fn go() {}'},'cargo:check',['cargo','check','--offline','--all-targets']],
      [{'composer.json':'{}','index.php':'<?php echo 1;'},'php:syntax:index.php',['php','-n','-l','index.php']],
      [{'Gemfile':'','app.rb':'puts 1'},'ruby:syntax:app.rb',['ruby','--disable-gems','-c','app.rb']]
    ] as const
    for (const [files,id,argv] of cases) {
      const result = await createFixture(files).service.detect()
      expect(result.tasks.find(task => task.id === id)?.argv,id).toEqual(argv)
    }
  })
  it('detects npm scripts from a real package.json', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({
        name: 'fixture',
        scripts: { build: 'tsc', test: 'vitest run', '': 'ignored-empty' }
      })
    })
    const state = await fixture.service.detect()
    const ids = state.tasks.map((task) => task.id)
    expect(ids).toContain('npm:build')
    expect(ids).toContain('npm:test')
    expect(ids).not.toContain('npm:')
    const build = state.tasks.find((task) => task.id === 'npm:build')
    expect(build?.argv).toEqual(['npm', 'run', 'build'])
    expect(build?.commandPreview).toBe('npm run build')
  })

  it('detects make targets and go markers', async () => {
    const fixture = createFixture({
      Makefile: 'build:\n\techo building\n\n.PHONY: build\nclean:\n\techo clean\n',
      'go.mod': 'module fixture\n'
    })
    const state = await fixture.service.detect()
    const ids = state.tasks.map((task) => task.id)
    expect(ids).toContain('make:build')
    expect(ids).toContain('make:clean')
    expect(ids).not.toContain('make:.PHONY')
    expect(ids).toContain('go:build')
    expect(ids).toContain('go:test')
    expect(ids).toContain('go:race')
    expect(ids).toContain('go:vet')
    expect(ids).not.toContain('pytest:test')
  })

  it('offers csc build (and run once built) for plain .cs sources, when the compiler exists', async () => {
    const windir = process.env.WINDIR ?? process.env.SystemRoot
    const frameworkCompiler = windir === undefined
      ? null
      : ['Framework64', 'Framework']
          .map((framework) => join(windir, 'Microsoft.NET', framework, 'v4.0.30319', 'csc.exe'))
          .find((candidate) => existsSync(candidate)) ?? null
    const fixture = createFixture({
      'Program.cs': ['using System;', 'internal static class Program { private static void Main() { Console.WriteLine("ok"); } }', ''].join('\n')
    })
    const state = await fixture.service.detect()
    if (frameworkCompiler === null) {
      // Honest absence: no compiler, no task row.
      expect(state.tasks.filter((task) => task.source === 'csc')).toHaveLength(0)
      return
    }
    const build = state.tasks.find((task) => task.id === 'csc:build')
    expect(build).toBeDefined()
    expect(build?.source).toBe('csc')
    expect(build?.argv[0]).toBe(frameworkCompiler)
    expect(build?.argv).toContain('/nologo')
    expect(build?.argv).toContain('/out:app.exe')
    expect(build?.argv).toContain('Program.cs')
    // The run task only exists once the artifact does; nothing is claimed early.
    expect(state.tasks.some((task) => task.id === 'csc:run')).toBe(false)
  })

  it('offers nothing when no manifests exist', async () => {
    const fixture = createFixture()
    const state = await fixture.service.detect()
    expect(state.tasks).toEqual([])
  })

  // E9.1: the lockfile-respecting dependency install is a DETECTED task, so the user
  // runs it through the same trust + supervision surface as every other task.
  it('detects a deps:install task with the lockfile-respecting command', async () => {
    const npm = createFixture({
      'package.json': JSON.stringify({ name: 'fixture', dependencies: { leftpad: '1.3.0' } }),
      'package-lock.json': '{"lockfileVersion": 3}'
    })
    const npmState = await npm.service.detect()
    const npmInstall = npmState.tasks.find((task) => task.id === 'deps:install')
    expect(npmInstall?.argv).toEqual(['npm', 'ci'])
    expect(npmInstall?.commandPreview).toBe('npm ci')

    const pnpm = createFixture({
      'package.json': JSON.stringify({ name: 'fixture', packageManager: 'pnpm@9.1.0' })
    })
    const pnpmState = await pnpm.service.detect()
    expect(pnpmState.tasks.find((task) => task.id === 'deps:install')?.argv)
      .toEqual(['pnpm', 'install', '--frozen-lockfile'])

    // A manifest with NO lockfile derives a plain install, never a fabricated ci.
    const plain = createFixture({
      'package.json': JSON.stringify({ name: 'fixture' })
    })
    const plainState = await plain.service.detect()
    expect(plainState.tasks.find((task) => task.id === 'deps:install')?.argv)
      .toEqual(['npm', 'install'])
  })

  // E10: the script-skip variant is a real second task with the honest label, and
  // bun (which governs scripts by dependency trust) gets no flag it does not support.
  it('offers a deps:install-safe variant for npm/pnpm/yarn, never for bun', async () => {
    const npm = createFixture({
      'package.json': JSON.stringify({ name: 'fixture' }),
      'package-lock.json': '{}'
    })
    const npmState = await npm.service.detect()
    const safe = npmState.tasks.find((task) => task.id === 'deps:install-safe')
    expect(safe?.argv).toEqual(['npm', 'ci', '--ignore-scripts'])
    expect(safe?.label).toContain('reduces risk, not safe')

    const bun = createFixture({
      'package.json': JSON.stringify({ name: 'fixture', packageManager: 'bun@1.1.0' })
    })
    const bunState = await bun.service.detect()
    expect(bunState.tasks.find((task) => task.id === 'deps:install-safe')).toBeUndefined()
  })

  it('offers no deps:install task without a package.json manifest', async () => {
    const none = createFixture({ 'go.mod': 'module fixture' })
    const noneState = await none.service.detect()
    expect(noneState.tasks.find((task) => task.id === 'deps:install')).toBeUndefined()
  })
})

describe('CodeTaskService — execution', () => {
  it('runs a task and reports the true outcome with streamed output', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { hi: 'echo task-output-hello' } })
    })
    await fixture.service.detect()
    const run = await fixture.service.run('npm:hi')
    expect(run.state).toBe('running')
    expect(run.exitCode).toBeNull()
    await waitForRunState(fixture.events, run.id, 'passed')
    const output = fixture.events
      .filter((event) => event.type === 'output' && event.runId === run.id)
      .map((event) => (event.type === 'output' ? event.chunk : ''))
      .join('')
    expect(output).toContain('task-output-hello')
    const finished = fixture.events.find(
      (event) => event.type === 'run' && event.run.id === run.id && event.run.durationMs !== null
    )
    expect(finished).toBeDefined()
  }, 30_000)

  it('reports a failing script as failed with its real exit code', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { boom: 'node -e "process.exit(3)"' } })
    })
    await fixture.service.detect()
    const run = await fixture.service.run('npm:boom')
    await waitForRunState(fixture.events, run.id, 'failed')
    const final = fixture.events.find(
      (event) => event.type === 'run' && event.run.id === run.id && event.run.state === 'failed'
    )
    expect(final).toBeDefined()
    if (final?.type === 'run') expect(final.run.exitCode).toBe(3)
  }, 30_000)

  it('stop kills the process tree and reports stopped', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { forever: 'node task-forever.js' } }),
      'task-forever.js': 'setInterval(() => {}, 1000)\n'
    })
    await fixture.service.detect()
    const run = await fixture.service.run('npm:forever')
    fixture.service.stop(run.id)
    // A request to taskkill is not evidence of exit. Remain tracked until close.
    expect(fixture.service.getState().runs.find((item) => item.id === run.id)?.state).toBe('running')
    fixture.service.stop(run.id) // repeated requests while stopping are idempotent
    await waitForRunState(fixture.events, run.id, 'stopped')
    // stop() is synchronous — assert the throw with expect, not an async helper.
    expect(() => fixture.service.stop(run.id)).toThrowError(CodeTaskError)
  }, 30_000)

  it('refuses unknown task ids and workspace-less runs', async () => {
    const fixture = createFixture()
    await expectTaskError(fixture.service.run('npm:nothing'), 'E-TASK-UNKNOWN')

    const orphan = new CodeTaskService({
      getWorkspaceRoot: () => null,
      onEvent: () => undefined
    })
    await expectTaskError(orphan.run('npm:anything'), 'E-TASK-NO-WORKSPACE')
  })
})

describe.each(['run', 'runToCompletion', 'runUntilReady'] as const)('CodeTaskService — workspace trust through %s', (method) => {
  const launch = (service: CodeTaskService): Promise<unknown> => method === 'runUntilReady'
    ? service.runUntilReady('npm:check', (output) => output.includes('trust-check-output'))
    : service[method]('npm:check')
  const files = { 'package.json': JSON.stringify({ scripts: { check: 'echo trust-check-output' } }) }

  it('rejects an untrusted workspace before detection with no launch effects', async () => {
    const fixture = createFixture(files, { getWorkspaceTrust: () => 'untrusted' })
    await fixture.service.detect() // Cached tasks do not confer permission to execute.
    const detect = vi.spyOn(fixture.service, 'detect')

    await expectTaskError(launch(fixture.service), 'E-TASK-UNTRUSTED-WORKSPACE')

    expect(detect).not.toHaveBeenCalled()
    expect(fixture.service.getState().runs).toEqual([])
    expect(fixture.events).toEqual([])
  })

  it('rechecks trust revoked during asynchronous detection with no launch effects', async () => {
    let trust: 'trusted' | 'untrusted' = 'trusted'
    const fixture = createFixture(files, { getWorkspaceTrust: () => trust })
    const detect = vi.spyOn(fixture.service, 'detect')

    const pending = launch(fixture.service)
    expect(detect).toHaveBeenCalledOnce()
    // detect() is suspended at the real asynchronous package.json read.
    trust = 'untrusted'
    await expectTaskError(pending, 'E-TASK-UNTRUSTED-WORKSPACE')

    expect(fixture.service.getState().tasks.map((task) => task.id)).toContain('npm:check')
    expect(fixture.service.getState().runs).toEqual([])
    expect(fixture.events).toEqual([])
  })

  it.each(['trusted', 'no provider'] as const)('allows execution with %s', async (provider) => {
    const fixture = createFixture(files, provider === 'trusted' ? { getWorkspaceTrust: () => 'trusted' } : {})

    await launch(fixture.service)

    const run = fixture.service.getState().runs[0]
    expect(run).toBeDefined()
    await waitForRunState(fixture.events, run!.id, 'passed')
    expect(fixture.events.some((event) => event.type === 'output' && event.chunk.includes('trust-check-output'))).toBe(true)
  }, 30_000)
})

const terminalEvents = (fixture: Fixture, id: string): CodeTaskEvent[] => fixture.events.filter(
  (event) => event.type === 'run' && event.run.id === id && event.run.state !== 'running'
)
const waitUntil = async (predicate: () => boolean): Promise<void> => {
  const deadline = Date.now() + 15_000
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Real process did not reach the expected condition.')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}
const streamedOutput = (fixture: Fixture): string => fixture.events.map((event) => event.type === 'output' ? event.chunk : '').join('')
const pidsFrom = (output: string): number[] => [...output.matchAll(/owned-pid:(\d+)/g)].map((match) => Number(match[1]))
const assertExited = (pids: number[]): void => {
  expect(pids).toHaveLength(2)
  for (const pid of pids) {
    expect(() => process.kill(pid, 0)).toThrow()
  }
}
// A real parent and grandchild share the runner's process tree and inherited
// pipes. Both announce OS PIDs; tests verify those PIDs cannot be signalled.
const treeFiles = {
  'package.json': JSON.stringify({ scripts: { server: 'node server.cjs' } }),
  'server.cjs': `const { spawn } = require('node:child_process');
console.log('owned-pid:' + process.pid);
spawn(process.execPath, ['-e', "console.log('owned-pid:' + process.pid); setInterval(() => {}, 1000)"], { stdio: 'inherit' });
setInterval(() => {}, 1000);`
}

describe('CodeTaskService — supervised lifetimes (real OS processes)', () => {
  it('returns successful completion and exactly one terminal event', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { ok: 'node ok.cjs' } }),
      'ok.cjs': "process.stdout.write('actual-success');"
    })
    const result = await fixture.service.runToCompletion('npm:ok')
    expect(result.run).toMatchObject({ state: 'passed', exitCode: 0, reason: 'exit' })
    expect(result.output).toContain('actual-success')
    expect(terminalEvents(fixture, result.run.id)).toHaveLength(1)
  })

  it('captures real stderr and exit 3 without turning the run into a generic failure', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { fail: 'node fail.cjs' } }),
      'fail.cjs': "process.stderr.write('actual-stderr'); process.exitCode = 3;"
    })
    const result = await fixture.service.runToCompletion('npm:fail')
    expect(result.run).toMatchObject({ state: 'failed', exitCode: 3, reason: 'exit' })
    expect(result.output).toContain('actual-stderr')
    expect(fixture.events.some((event) => event.type === 'output' && event.stream === 'stderr' && event.chunk.includes('actual-stderr'))).toBe(true)
    expect(terminalEvents(fixture, result.run.id)).toHaveLength(1)
  })

  it.each(['run', 'completion', 'ready'] as const)('handles a genuinely missing executable through %s without an unhandled error', async (mode) => {
    // cargo cannot be resolved from an empty directory, even if installed in
    // the user's normal PATH. Direct runtime launch works identically on Windows.
    const fixture = createFixture({ 'Cargo.toml': '[package]\nname="fixture"\nversion="0.0.0"' }, { baseEnv: { PATH: join(tmpdir(), 'sxclaw-no-runtime-directory') } })
    const id = mode === 'run' ? (await fixture.service.run('cargo:build')).id
      : mode === 'completion' ? (await fixture.service.runToCompletion('cargo:build')).run.id
        : (await fixture.service.runUntilReady('cargo:build', () => false)).runId
    await waitForRunState(fixture.events, id, 'failed')
    // Pre-flight names the missing executable; the run still terminates exactly once.
    expect(fixture.service.getState().runs.find((run) => run.id === id)).toMatchObject({
      state: 'failed',
      reason: 'spawn-error',
      exitCode: null,
      missingTool: 'cargo'
    })
    const finished = await fixture.service.runToCompletion('cargo:build')
    expect(finished.output).toContain('cargo was not found on PATH.')
    expect(terminalEvents(fixture, id)).toHaveLength(1)
  })

  it('appends profile args as separate tokens and merges env for one launch', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ name: 'probe', private: true, scripts: { probe: 'node probe.mjs' } }),
      'probe.mjs': "console.log('PROBE' + JSON.stringify({ args: process.argv.slice(2), marker: process.env.MARKER ?? null, hasPath: typeof process.env.PATH === 'string' }))"
    })
    const result = await fixture.service.runToCompletion('npm:probe', undefined, {
      extraArgs: ['--', '--alpha'],
      env: { MARKER: 'm-1' }
    })
    expect(result.run.state).toBe('passed')
    const match = /PROBE(\{[^\n]+\})/u.exec(result.output)
    expect(match).not.toBeNull()
    expect(JSON.parse(match![1]!)).toEqual({ args: ['--alpha'], marker: 'm-1', hasPath: true })

    // The Windows npm shim routes through cmd.exe, so it refuses tokens it cannot quote
    // safely. That refusal is the security boundary, not a profile bypass.
    const spaced = fixture.service.runToCompletion('npm:probe', undefined, { extraArgs: ['two words'] })
    if (process.platform === 'win32') {
      await expect(spaced).rejects.toMatchObject({ code: 'E-TASK-UNSAFE-ARG' })
    } else {
      // A direct POSIX spawn preserves this as one argv entry.
      const completed = await spaced
      expect(completed.run.state).toBe('passed')
      expect(completed.output).toContain('"args":["two words"]')
    }
  })

  it('times out a live process tree with a distinct reason and no surviving fixture PIDs', async () => {
    const fixture = createFixture(treeFiles, { runTimeoutMs: 5_000 })
    const result = await fixture.service.runToCompletion('npm:server')
    expect(result.run).toMatchObject({ state: 'failed', reason: 'timeout' })
    assertExited(pidsFrom(result.output))
    expect(terminalEvents(fixture, result.run.id)).toHaveLength(1)
  }, 20_000)

  it('keeps AbortSignal cancellation attached AFTER readiness, with one stopped event after OS exit', async () => {
    const controller = new AbortController()
    const fixture = createFixture(treeFiles)
    const result = await fixture.service.runUntilReady('npm:server', (output) => pidsFrom(output).length === 2, { signal: controller.signal })
    expect(result).toMatchObject({ ready: true, state: 'running' })
    const pids = pidsFrom(result.output)
    for (const pid of pids) expect(() => process.kill(pid, 0)).not.toThrow()
    const started = Date.now()
    controller.abort()
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.state).toBe('running')
    await waitForRunState(fixture.events, result.runId, 'stopped')
    assertExited(pids)
    console.info(`CODE task abort-after-ready: ${process.platform}, ${Date.now() - started}ms, two fixture PIDs exited`)
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.reason).toBe('cancelled')
    expect(terminalEvents(fixture, result.runId)).toHaveLength(1)
  }, 20_000)

  it('honours AbortSignal while runToCompletion is pending', async () => {
    const fixture = createFixture(treeFiles)
    const controller = new AbortController()
    const pending = fixture.service.runToCompletion('npm:server', controller.signal)
    await waitUntil(() => pidsFrom(streamedOutput(fixture)).length === 2)
    controller.abort()
    const result = await pending
    expect(result.run).toMatchObject({ state: 'stopped', reason: 'cancelled' })
    assertExited(pidsFrom(result.output))
    expect(terminalEvents(fixture, result.run.id)).toHaveLength(1)
  }, 20_000)

  it('stops a ready tree without reporting stopped before child close or duplicating completion', async () => {
    const fixture = createFixture(treeFiles)
    const result = await fixture.service.runUntilReady('npm:server', (output) => pidsFrom(output).length === 2)
    const started = Date.now()
    fixture.service.stop(result.runId)
    fixture.service.stop(result.runId)
    expect(terminalEvents(fixture, result.runId)).toHaveLength(0)
    await waitForRunState(fixture.events, result.runId, 'stopped')
    assertExited(pidsFrom(result.output))
    console.info(`CODE task Stop: ${process.platform}, ${Date.now() - started}ms, two fixture PIDs exited`)
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.reason).toBe('stopped')
    expect(terminalEvents(fixture, result.runId)).toHaveLength(1)
  }, 20_000)

  it('returns the same stopped run from completion and its sole terminal event', async () => {
    const fixture = createFixture(treeFiles)
    const pending = fixture.service.runToCompletion('npm:server')
    await waitUntil(() => pidsFrom(streamedOutput(fixture)).length === 2)
    const id = fixture.service.getState().runs[0]!.id
    fixture.service.stop(id)
    const result = await pending
    expect(result.run).toMatchObject({ id, state: 'stopped', reason: 'stopped' })
    expect(terminalEvents(fixture, id)).toEqual([{ type: 'run', run: result.run }])
    assertExited(pidsFrom(result.output))
  }, 20_000)

  it('terminates a readiness timeout rather than resolving with a live unwanted process', async () => {
    const fixture = createFixture(treeFiles)
    const result = await fixture.service.runUntilReady('npm:server', () => false, { readyTimeoutMs: 5_000 })
    expect(result).toMatchObject({ ready: false, state: 'failed' })
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.reason).toBe('readiness-timeout')
    assertExited(pidsFrom(result.output))
  }, 20_000)

  it('still enforces the hard timeout after a readiness result', async () => {
    const fixture = createFixture(treeFiles, { runTimeoutMs: 5_000 })
    const result = await fixture.service.runUntilReady('npm:server', (output) => pidsFrom(output).length === 2)
    expect(result.ready).toBe(true)
    await waitForRunState(fixture.events, result.runId, 'failed')
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.reason).toBe('timeout')
    assertExited(pidsFrom(result.output))
  }, 20_000)

  it('cleans up when a readiness matcher throws', async () => {
    const fixture = createFixture(treeFiles)
    const result = await fixture.service.runUntilReady('npm:server', (output) => {
      if (pidsFrom(output).length === 2) throw new Error('bad matcher')
      return false
    })
    expect(result).toMatchObject({ ready: false, state: 'failed' })
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)?.reason).toBe('readiness-error')
    assertExited(pidsFrom(result.output))
  }, 20_000)

  it('awaits shutdown and verifies a ready process tree has exited', async () => {
    const fixture = createFixture(treeFiles)
    const result = await fixture.service.runUntilReady('npm:server', (output) => pidsFrom(output).length === 2)
    await fixture.service.shutdown()
    assertExited(pidsFrom(result.output))
    expect(fixture.service.getState().runs.find((run) => run.id === result.runId)).toMatchObject({ state: 'stopped', reason: 'shutdown' })
    expect(terminalEvents(fixture, result.runId)).toHaveLength(1)
    await expectTaskError(fixture.service.run('npm:server'), 'E-TASK-SHUTDOWN')
  }, 20_000)

  it('does not spawn an already-cancelled request, including cancellation during detection', async () => {
    const fixture = createFixture(treeFiles)
    const controller = new AbortController()
    controller.abort()
    await expectTaskError(fixture.service.runToCompletion('npm:server', controller.signal), 'E-TASK-ABORTED')
    const duringDetection = new AbortController()
    const pending = fixture.service.runToCompletion('npm:server', duringDetection.signal)
    duringDetection.abort()
    await expectTaskError(pending, 'E-TASK-ABORTED')
    expect(fixture.events).toEqual([])
  })

  it('caps capture and event chunks while scrubbing provider environment variables', async () => {
    const fixture = createFixture({
      'package.json': JSON.stringify({ scripts: { output: 'node output.cjs' } }),
      'output.cjs': "process.stdout.write('x'.repeat(350000)); process.stdout.write(process.env.OPENAI_API_KEY ? 'LEAKED' : 'SCRUBBED');"
    }, { baseEnv: { ...process.env, OPENAI_API_KEY: 'test-only-secret-value' } })
    const result = await fixture.service.runToCompletion('npm:output')
    expect(result.run.state).toBe('passed')
    expect(result.output.length).toBeLessThanOrEqual(200_000)
    expect(result.output).toContain('SCRUBBED')
    expect(result.output).not.toContain('LEAKED')
    for (const event of fixture.events) if (event.type === 'output') expect(event.chunk.length).toBeLessThanOrEqual(32_000)
  })
})

describe('CodeTaskService — manifest and workspace safety', () => {
  it('invalidates tasks on workspace changes and re-reads removed scripts before executing', async () => {
    const first = createFixture({ 'package.json': JSON.stringify({ scripts: { original: 'echo original' } }) })
    const second = createFixture()
    let root = first.root
    const fixture = createFixture({}, { getWorkspaceRoot: () => root })
    expect((await fixture.service.detect()).tasks.map((task) => task.id)).toEqual(['npm:original', 'deps:install', 'deps:install-safe'])
    root = second.root
    expect(fixture.service.getState().tasks).toEqual([])
    await expectTaskError(fixture.service.run('npm:original'), 'E-TASK-UNKNOWN')
    root = first.root
    await fixture.service.detect()
    writeFileSync(join(first.root, 'package.json'), JSON.stringify({ scripts: {} }))
    await expectTaskError(fixture.service.run('npm:original'), 'E-TASK-UNKNOWN')
    expect(fixture.events).toEqual([])
  })

  it('refuses launch when the workspace switches during detection', async () => {
    const first = createFixture({ 'package.json': JSON.stringify({ scripts: { old: 'echo old' } }) })
    const second = createFixture()
    let root = first.root
    const fixture = createFixture({}, { getWorkspaceRoot: () => root })
    const pending = fixture.service.run('npm:old')
    root = second.root
    await expectTaskError(pending, 'E-TASK-WORKSPACE-CHANGED')
    expect(fixture.events).toEqual([])
  })

  it('does not publish a detection result from a workspace that changed while reading', async () => {
    const first = createFixture({ 'package.json': JSON.stringify({ scripts: { old: 'echo old' } }) })
    const second = createFixture({ 'package.json': JSON.stringify({ scripts: { fresh: 'echo fresh' } }) })
    let root = first.root
    const fixture = createFixture({}, { getWorkspaceRoot: () => root })
    const pending = fixture.service.detect()
    root = second.root
    await fixture.service.detect()
    await pending
    expect(fixture.service.getState().tasks.map((task) => task.id)).toEqual(['npm:fresh', 'deps:install', 'deps:install-safe'])
  })

  it.skipIf(process.platform !== 'win32')('rejects shell metacharacters and expansion in manifest script names before spawning cmd', async () => {
    for (const name of ['safe&echo injected', 'safe|echo injected', 'safe%PATH%', 'safe!PATH!', 'safe"quote', 'safe\nline']) {
      const fixture = createFixture({ 'package.json': JSON.stringify({ scripts: { [name]: 'echo should-not-run' } }) })
      await expectTaskError(fixture.service.run(`npm:${name}`), 'E-TASK-UNSAFE-ARG')
      expect(fixture.events).toEqual([])
    }
  })

  it('bounds detection and ignores invalid scripts and option-shaped names', async () => {
    const scripts = Object.fromEntries(Array.from({ length: 540 }, (_, index) => [`task${index}`, 'echo task']))
    const fixture = createFixture({ 'package.json': JSON.stringify({ scripts: { '-danger': 'echo no', nonstring: {}, ...scripts } }) })
    const result = await fixture.service.detect()
    expect(result.tasks).toHaveLength(512)
    expect(result.tasks.some((task) => task.id === 'npm:-danger' || task.id === 'npm:nonstring')).toBe(false)
  })
})

describe('CodeTaskService — saved run configurations (E14.1 / E23)', () => {
  const memoryStore = (): CodeTaskRunConfigStore & { readonly rows: Map<string, EnvRunConfig> } => {
    const rows = new Map<string, EnvRunConfig>()
    return {
      rows,
      list: (workspaceId) => [...rows.values()].filter((row) => row.workspaceId === workspaceId),
      get: (id) => rows.get(id),
      save: (config) => {
        rows.set(config.id, config)
        return config
      },
      delete: (id) => rows.delete(id)
    }
  }

  const draft = (overrides: Partial<EnvRunConfigDraft> = {}): EnvRunConfigDraft => ({
    name: 'Print saved output',
    kind: 'run',
    command: process.execPath,
    args: ['-e', "process.stdout.write('saved-config-output')"],
    cwd: null,
    env: {},
    envFile: null,
    ...overrides
  })

  it('never turns detection into a saved configuration', async () => {
    const store = memoryStore()
    const fixture = createFixture(
      { 'package.json': JSON.stringify({ scripts: { hi: 'echo hi' } }) },
      { runConfigs: store }
    )
    await fixture.service.detect()
    expect(fixture.service.listRunConfigs()).toEqual([])
    expect(store.rows.size).toBe(0)
  })

  it('saves an explicit configuration scoped to the active workspace and runs it', async () => {
    const store = memoryStore()
    const fixture = createFixture({}, { runConfigs: store })
    const saved = fixture.service.saveRunConfig(draft())

    expect(saved.workspaceId).toBe(ledgerWorkspaceId(fixture.root))
    expect(saved.kind).toBe('run')
    expect(saved.args).toHaveLength(2)
    expect(fixture.service.listRunConfigs().map((config) => config.id)).toEqual([saved.id])

    const run = await fixture.service.runRunConfig(saved.id)
    expect(run.taskId).toBe(`runconfig:${saved.id}`)
    await waitForRunState(fixture.events, run.id, 'passed')
    const output = fixture.events
      .filter((event) => event.type === 'output' && event.runId === run.id)
      .map((event) => (event.type === 'output' ? event.chunk : ''))
      .join('')
    expect(output).toContain('saved-config-output')
  }, 30_000)

  it('refuses debug configs, env files, PATH overrides and credential variables at save time', () => {
    const fixture = createFixture({}, { runConfigs: memoryStore() })
    expect(() => fixture.service.saveRunConfig(draft({ kind: 'debug' }))).toThrowError(CodeTaskError)
    expect(() => fixture.service.saveRunConfig(draft({ envFile: '.env' }))).toThrowError(CodeTaskError)
    expect(() => fixture.service.saveRunConfig(draft({ env: { Path: 'C:\\elsewhere' } }))).toThrowError(CodeTaskError)
    expect(() => fixture.service.saveRunConfig(draft({ env: { OPENAI_API_KEY: 'sk-not-real' } }))).toThrowError(CodeTaskError)
    expect(() => fixture.service.saveRunConfig(draft({ env: { 'BAD-NAME': 'x' } }))).toThrowError(CodeTaskError)
  })

  it('confines cwd to the workspace at save and at run', async () => {
    const store = memoryStore()
    const fixture = createFixture({}, { runConfigs: store })
    const sub = join(fixture.root, 'sub')
    mkdirSync(sub)
    const saved = fixture.service.saveRunConfig(draft({ cwd: 'sub' }))
    expect(saved.cwd).toBe('sub')

    const outside = mkdtempSync(join(tmpdir(), 'sxclaw-outside-'))
    temporaryDirectories.push(outside)
    expect(() => fixture.service.saveRunConfig(draft({ cwd: outside }))).toThrowError(CodeTaskError)
    expect(() => fixture.service.saveRunConfig(draft({ cwd: `${fixture.root}\\..\\escape` }))).toThrowError(CodeTaskError)

    // A directory removed after saving is refused at run time rather than spawned in.
    rmSync(sub, { recursive: true, force: true })
    await expectTaskError(fixture.service.runRunConfig(saved.id), 'E-TASK-CONFIG-CWD')
  })

  it('refuses another workspace\'s configuration for run and delete', async () => {
    const store = memoryStore()
    const fixture = createFixture({}, { runConfigs: store })
    const foreign: EnvRunConfig = {
      ...draft(),
      id: 'foreign-config',
      workspaceId: ledgerWorkspaceId('C:\\some-other-workspace'),
      runtime: {},
      preLaunch: null,
      createdAt: Date.now()
    }
    store.save(foreign)

    expect(fixture.service.listRunConfigs()).toEqual([])
    await expectTaskError(fixture.service.runRunConfig(foreign.id), 'E-TASK-CONFIG-WORKSPACE')
    expect(() => fixture.service.deleteRunConfig(foreign.id)).toThrowError(CodeTaskError)
    expect(store.get(foreign.id)).toBeDefined()
  })

  it('deletes only the active workspace\'s configuration and reports unknown ids', () => {
    const store = memoryStore()
    const fixture = createFixture({}, { runConfigs: store })
    const saved = fixture.service.saveRunConfig(draft())
    fixture.service.deleteRunConfig(saved.id)
    expect(store.get(saved.id)).toBeUndefined()
    expect(() => fixture.service.deleteRunConfig(saved.id)).toThrowError(CodeTaskError)
  })

  it('reports saved configurations as unavailable without a store', () => {
    const fixture = createFixture()
    expect(fixture.service.listRunConfigs()).toEqual([])
    expect(() => fixture.service.saveRunConfig(draft())).toThrowError(CodeTaskError)
  })
})


// E14.1: a saved configuration can pin the exact probed runtime it runs with. A pin is
// validated against REAL toolchain rows at save time and re-checked at run time; an
// unhonourable pin refuses the run instead of silently using another runtime.
describe('CodeTaskService — runtime-role pinning (E14.1)', () => {
  const memoryConfigStore = () => {
    const rows = new Map<string, import('@openassist/shared-contracts').EnvRunConfig>()
    return {
      list: (workspaceId: string) => [...rows.values()].filter((row) => row.workspaceId === workspaceId),
      get: (id: string) => rows.get(id),
      save: (config: import('@openassist/shared-contracts').EnvRunConfig) => {
        rows.set(config.id, config)
        return config
      },
      delete: (id: string) => rows.delete(id)
    }
  }

  const toolchainStore = (rows: Array<{ id: string; tool: string; path: string; health: string }>) => {
    const byId = new Map(rows.map((row) => [row.id, row]))
    return {
      lookup: (id: string) => byId.get(id),
      setHealth: (id: string, health: string) => {
        const row = byId.get(id)
        if (row !== undefined) byId.set(id, { ...row, health })
      },
      remove: (id: string) => byId.delete(id)
    }
  }

  it('refuses a pin for a missing, mismatched, or unverified toolchain at save time', async () => {
    const fixture = createFixture({ 'package.json': JSON.stringify({ name: 'pinning' }) })
    const healthy = { id: 'tc-node', tool: 'node', path: process.execPath, health: 'healthy' }
    const broken = { id: 'tc-broken', tool: 'node', path: process.execPath, health: 'broken' }
    const store = toolchainStore([healthy, broken])
    const service = new CodeTaskService({
      getWorkspaceRoot: () => fixture.root,
      onEvent: (event) => fixture.events.push(event),
      runTimeoutMs: 15_000,
      runConfigs: memoryConfigStore(),
      toolchainFor: store.lookup
    })
    liveServices.push(service)

    const draft = { name: 'Pinned', kind: 'run' as const, command: 'node', args: ['-v'], cwd: null, env: {}, envFile: null }
    expect(() => service.saveRunConfig({ ...draft, runtimePins: [{ tool: 'node', toolchainId: 'missing' }] }))
      .toThrow(expect.objectContaining({ code: 'E-TASK-CONFIG-PIN-MISSING' }))
    expect(() => service.saveRunConfig({ ...draft, runtimePins: [{ tool: 'python', toolchainId: 'tc-node' }] }))
      .toThrow(expect.objectContaining({ code: 'E-TASK-CONFIG-PIN-WRONG-TOOL' }))
    expect(() => service.saveRunConfig({ ...draft, runtimePins: [{ tool: 'node', toolchainId: 'tc-broken' }] }))
      .toThrow(expect.objectContaining({ code: 'E-TASK-CONFIG-PIN-UNVERIFIED' }))
    expect(() => service.saveRunConfig({
      ...draft,
      runtimePins: [
        { tool: 'node', toolchainId: 'tc-node' },
        { tool: 'node', toolchainId: 'tc-node' }
      ]
    })).toThrow(expect.objectContaining({ code: 'E-TASK-CONFIG-PIN-INVALID' }))

    // A healthy pin is stored and the row keeps the exact toolchain id.
    const saved = service.saveRunConfig({ ...draft, runtimePins: [{ tool: 'node', toolchainId: 'tc-node' }] })
    expect(saved.runtime).toEqual({ pins: [{ tool: 'node', toolchainId: 'tc-node' }] })
    expect(service.listRunConfigs().find((config) => config.id === saved.id)?.runtime)
      .toEqual({ pins: [{ tool: 'node', toolchainId: 'tc-node' }] })
  })

  /** Starts a saved config and waits for its terminal event, returning the captured output. */
  const runAndWait = async (
    service: CodeTaskService,
    events: CodeTaskEvent[],
    id: string
  ): Promise<{ state: string; exitCode: number | null; output: string }> => {
    const run = await service.runRunConfig(id)
    const deadline = Date.now() + 20_000
    for (;;) {
      const state = service.getState().runs.find((candidate) => candidate.id === run.id)?.state
      if (state !== undefined && state !== 'running') {
        const output = events
          .filter((event): event is Extract<CodeTaskEvent, { type: 'output' }> => event.type === 'output' && event.runId === run.id)
          .map((event) => event.chunk)
          .join('')
        return { state, exitCode: service.getState().runs.find((candidate) => candidate.id === run.id)?.exitCode ?? null, output }
      }
      if (Date.now() > deadline) throw new Error('run did not settle')
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
  }

  it('prepends the pinned toolchain directory to the child PATH on a real run', async () => {
    const fixture = createFixture({ 'package.json': JSON.stringify({ name: 'pinning' }) })
    const store = toolchainStore([{ id: 'tc-node', tool: 'node', path: process.execPath, health: 'healthy' }])
    const service = new CodeTaskService({
      getWorkspaceRoot: () => fixture.root,
      onEvent: (event) => fixture.events.push(event),
      runTimeoutMs: 15_000,
      runConfigs: memoryConfigStore(),
      toolchainFor: store.lookup
    })
    liveServices.push(service)

    const saved = service.saveRunConfig({
      name: 'PATH probe',
      kind: 'run',
      command: process.execPath,
      args: ['-e', 'process.stdout.write(process.env.PATH ?? process.env.Path ?? "")'],
      cwd: null,
      env: {},
      envFile: null,
      runtimePins: [{ tool: 'node', toolchainId: 'tc-node' }]
    })
    const completion = await runAndWait(service, fixture.events, saved.id)
    expect(completion.state).toBe('passed')
    // The pinned executable's directory leads the child PATH (per-process only).
    expect(completion.output.trim().split(process.platform === 'win32' ? ';' : ':')[0])
      .toBe(dirname(process.execPath))
  })

  it('refuses a run whose pin vanished or stopped passing its probe', async () => {
    const fixture = createFixture({ 'package.json': JSON.stringify({ name: 'pinning' }) })
    const store = toolchainStore([{ id: 'tc-node', tool: 'node', path: process.execPath, health: 'healthy' }])
    const service = new CodeTaskService({
      getWorkspaceRoot: () => fixture.root,
      onEvent: (event) => fixture.events.push(event),
      runTimeoutMs: 15_000,
      runConfigs: memoryConfigStore(),
      toolchainFor: store.lookup
    })
    liveServices.push(service)

    const saved = service.saveRunConfig({
      name: 'Pinned probe',
      kind: 'run',
      command: process.execPath,
      args: ['-e', 'process.stdout.write("ran")'],
      cwd: null,
      env: {},
      envFile: null,
      runtimePins: [{ tool: 'node', toolchainId: 'tc-node' }]
    })

    store.setHealth('tc-node', 'broken')
    await expect(service.runRunConfig(saved.id)).rejects.toMatchObject({ code: 'E-TASK-CONFIG-PIN-STALE' })
    store.setHealth('tc-node', 'healthy')
    store.remove('tc-node')
    await expect(service.runRunConfig(saved.id)).rejects.toMatchObject({ code: 'E-TASK-CONFIG-PIN-STALE' })
  })
})

// E9.2: the project venv lifecycle as state-driven detected tasks. Only the step that
// is actually missing is offered, and requirements install THROUGH the venv interpreter.
describe('CodeTaskService — Python venv tasks (E9.2)', () => {
  it('offers venv creation for a python project without a venv', async () => {
    const fixture = createFixture({ 'requirements.txt': 'requests==2.32.0\n' })
    const state = await fixture.service.detect()
    const venv = state.tasks.find((task) => task.id === 'deps:venv')
    expect(venv?.argv).toEqual(['python', '-m', 'venv', '.venv'])
    expect(venv?.label).toContain('virtual environment')
    expect(state.tasks.find((task) => task.id === 'deps:install-python')).toBeUndefined()
  })

  it('offers requirements installation THROUGH an existing venv, and not venv creation', async () => {
    const fixture = createFixture({ 'requirements.txt': 'requests==2.32.0\n' })
    const scripts = join(fixture.root, '.venv', 'Scripts')
    mkdirSync(scripts, { recursive: true })
    const venvPython = process.platform === 'win32'
      ? join(scripts, 'python.exe')
      : join(fixture.root, '.venv', 'bin', 'python')
    if (process.platform !== 'win32') mkdirSync(join(fixture.root, '.venv', 'bin'), { recursive: true })
    writeFileSync(venvPython, '')

    const state = await fixture.service.detect()
    const install = state.tasks.find((task) => task.id === 'deps:install-python')
    expect(install?.argv).toEqual([venvPython, '-m', 'pip', 'install', '-r', 'requirements.txt'])
    expect(install?.label).toContain('may build source packages')
    // E10: the wheel-only choice refuses sdists instead of executing their build
    // backends, and is offered next to the plain requirements install.
    const wheels = state.tasks.find((task) => task.id === 'deps:install-python-wheels')
    expect(wheels?.argv).toEqual([venvPython, '-m', 'pip', 'install', '--only-binary=:all:', '-r', 'requirements.txt'])
    expect(wheels?.label).toContain('wheels only')
    expect(state.tasks.find((task) => task.id === 'deps:venv')).toBeUndefined()
  })

  it('offers no python install task when the venv exists but nothing declares requirements', async () => {
    const fixture = createFixture({ 'pyproject.toml': '[project]\nname = "x"\n' })
    mkdirSync(join(fixture.root, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin'), { recursive: true })
    const state = await fixture.service.detect()
    expect(state.tasks.find((task) => task.id === 'deps:install-python')).toBeUndefined()
    expect(state.tasks.find((task) => task.id === 'deps:install-python-wheels')).toBeUndefined()
    expect(state.tasks.find((task) => task.id === 'deps:venv')).toBeUndefined()
  })
})

// E14.1: "Run current file" runs the editor's file through the same managed child
// lifecycle (trust, composed env, bounded output, timeout) as a detected task.
describe('CodeTaskService — run current file (E14.1)', () => {
  const waitForTerminal = async (events: CodeTaskEvent[], taskId: string): Promise<CodeTaskRun> => {
    const deadline = Date.now() + 15_000
    while (Date.now() < deadline) {
      const settled = events.find(
        (event): event is Extract<CodeTaskEvent, { type: 'run' }> =>
          event.type === 'run' && event.run.taskId === taskId && event.run.state !== 'running'
      )
      if (settled !== undefined) return settled.run
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`task ${taskId} did not settle`)
  }

  it.runIf(process.platform==='win32')('skips directories matching an executable earlier on PATH',async()=>{
    const fixture=createFixture({'hello.js':'console.log("tool started")'})
    const tools=join(dirname(fixture.root),'tools')
    for(const folder of ['node','node.exe'])mkdirSync(join(tools,folder),{recursive:true})
    vi.stubEnv('PATH',tools+';'+dirname(process.execPath)+';'+process.env.PATH)
    try{
      const run=await fixture.service.runFile('hello.js')
      expect(await waitForTerminal(fixture.events,run.taskId)).toMatchObject({state:'passed',exitCode:0})
    }finally{vi.unstubAllEnvs()}
  })

  it('runs a workspace JavaScript file and shows its real output', async () => {
    const fixture = createFixture({ 'hello.js': 'process.stdout.write("hello-file")' })
    const run = await fixture.service.runFile('hello.js')
    expect(run).toMatchObject({ taskId: 'file:hello.js', label: 'Run hello.js', state: 'running' })

    const settled = await waitForTerminal(fixture.events, run.taskId)
    expect(settled).toMatchObject({ state: 'passed', exitCode: 0 })
    const output = fixture.events
      .filter((event): event is Extract<CodeTaskEvent, { type: 'output' }> => event.type === 'output' && event.runId === run.id)
      .map((event) => event.chunk)
      .join('')
    expect(output).toContain('hello-file')
  })

  it('refuses a path outside the workspace and an unsupported language by name', async () => {
    const fixture = createFixture({ 'note.txt': 'plain' })
    await expect(fixture.service.runFile('../outside.js')).rejects.toMatchObject({ code: 'E-TASK-FILE-PATH' })
    await expect(fixture.service.runFile('note.txt')).rejects.toMatchObject({ code: 'E-TASK-FILE-UNSUPPORTED' })
    await expect(fixture.service.runFile('missing.js')).rejects.toMatchObject({ code: 'E-TASK-FILE-MISSING' })
  })
  it.runIf(process.env.SXCLAW_TEST_NATIVE === '1' && process.platform === 'win32')('builds a detected C++ file using the installed Windows toolchain', async () => {
    const fixture = createFixture({ 'Order Total.cpp': '#include <iostream>\nint main(){std::cout << 6*7;}' })
    const task=(await fixture.service.detect()).tasks.find(t=>t.id==='compile-file:build')
    expect(task).toBeDefined()
    const result=await fixture.service.runToCompletion(task!.id)
    expect(result.run.state,result.output.slice(-1200)).toBe('passed')
    expect(existsSync(join(fixture.root,'Order Total.cpp.exe'))).toBe(true)
  },90_000)

  it.runIf(process.env.SXCLAW_TEST_NATIVE === '1')('compiles and executes C++ and reports a broken edit without running an old executable', async () => {
    const fixture = createFixture({ 'src folder/main.cpp': '#include <cstdio>\nint main(){std::puts("native-file-ok");}' })
    const path = 'src folder/main.cpp'
    const run = await fixture.service.runFile(path)
    expect(await waitForTerminal(fixture.events, run.taskId)).toMatchObject({ state: 'passed' })
    expect(fixture.events.some(e => e.type === 'output' && e.runId === run.id && e.chunk.includes('native-file-ok'))).toBe(true)
    writeFileSync(join(fixture.root, path), '#include "missing-header.hpp"\n')
    expect(await fixture.service.runFile(path)).toMatchObject({ state: 'failed' })
    expect(fixture.events.some(e => e.type === 'diagnostics' && e.diagnostics.some(d => d.path === path && d.line === 1 && d.severity === 'error'))).toBe(true)
  }, 60_000)
})

describe('CodeTaskService — run-file interpreter map', () => {
  it('offers single-file runners only where they genuinely exist', () => {
    expect(RUN_FILE_INTERPRETERS['.js']).toEqual(['node'])
    expect(RUN_FILE_INTERPRETERS['.ts']).toEqual(['node'])
    expect(RUN_FILE_INTERPRETERS['.py']).toEqual(['python'])
    expect(RUN_FILE_INTERPRETERS['.java']).toEqual(['java'])
    expect(RUN_FILE_INTERPRETERS['.go']).toEqual(['go', 'run'])
    expect(RUN_FILE_INTERPRETERS['.rb']).toEqual(['ruby'])
    expect(RUN_FILE_INTERPRETERS['.php']).toEqual(['php'])
    // No honest single-file runner → no entry, and the refusal says so.
    expect(RUN_FILE_INTERPRETERS['.c']).toBeUndefined()
    expect(RUN_FILE_INTERPRETERS['.cpp']).toBeUndefined()
    expect(RUN_FILE_INTERPRETERS['.cs']).toBeUndefined()
    expect(RUN_FILE_INTERPRETERS['.rs']).toBeUndefined()
    expect(RUN_FILE_INTERPRETERS['.tsx']).toBeUndefined()
    expect(RUN_FILE_INTERPRETERS['.jsx']).toBeUndefined()
  })
})

// Adaptive IDE: project-system tasks generated from real detection. Toolchains are
// NOT assumed — the runner's trust/env gates and the real exit code decide.
describe('CodeTaskService — project-system tasks (adaptive IDE)', () => {
  it('offers CMake configure/build/ctest for a CMake project at the root', async () => {
    const fixture = createFixture({ 'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(demo)' })
    const state = await fixture.service.detect()
    const cmake = state.tasks.filter((task) => task.source === 'cmake' && task.id.startsWith('cmake:'))
    const analysis = state.tasks.filter(task => task.id.startsWith('analysis:'))
    for (const task of analysis) {
      expect(task.source).toBe('cmake')
      expect(task.argv.some(arg => arg.startsWith('build/sxclaw-'))).toBe(true)
      for (const dependency of task.dependsOn ?? []) expect(analysis.some(candidate => candidate.id === dependency)).toBe(true)
    }
    expect(cmake.map((task) => task.argv)).toEqual([
      ['cmake', '-S', '.', '-B', 'build'],
      ['cmake', '--build', 'build'],
      ['cmake', '--build', 'build', '--config', 'Release'],
      ['ctest', '--test-dir', 'build', '--output-on-failure']
    ])
  })

  it('discovers nested startup targets once and keeps static and dynamic libraries build-only', async () => {
    const lookup = vi.spyOn(msbuild, 'findMSBuild').mockResolvedValue('MSBuild.exe')
    try {
      const xml = (type: string) => '<Project><PropertyGroup><ConfigurationType>' + type + '</ConfigurationType></PropertyGroup></Project>'
      const solution = '<Solution><Project Path="src/client/desktop/Main.vcxproj"/><Project Path="lib/Core.vcxproj"/><Project Path="src/plugin/ext/Plugin.vcxproj"/><Project Path="../Outside.vcxproj"/></Solution>'
      const fixture = createFixture({
        'Test.slnx': solution, 'Copy.slnx': solution,
        'lib/Core.vcxproj': xml('StaticLibrary'),
        'src/client/desktop/Main.vcxproj': xml('Application'),
        'src/plugin/ext/Plugin.vcxproj': xml('DynamicLibrary')
      })
      const { tasks } = await fixture.service.detect()
      const run = tasks.filter(t => t.id.startsWith('msbuild:run:'))
      expect(run).toHaveLength(1)
      expect(run[0]?.cwd).toBe('src/client/desktop')
      expect(run[0]?.solutionPaths?.slice().sort()).toEqual(['Copy.slnx', 'Test.slnx'])
      expect(run[0]?.argv[1]).toBe('./Main.vcxproj')
      for (const name of ['Main', 'Core', 'Plugin']) {
        expect(tasks.filter(t => t.argv[1] === './' + name + '.vcxproj' && t.argv.includes('/t:Build'))).toHaveLength(2)
      }
      expect(tasks.some(t => t.label.includes('Outside.vcxproj'))).toBe(false)
    } finally { lookup.mockRestore() }
  })

  it.runIf(process.platform === 'win32')('renders compiled control libraries without offering direct DLL launch or profiling', async () => {
    const { service } = createFixture({
      'Controls.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0-windows</TargetFramework><UseWindowsForms>true</UseWindowsForms><OutputType>Library</OutputType></PropertyGroup></Project>',
      'bin/Debug/net10.0-windows/Controls.runtimeconfig.json': '{"runtimeOptions":{"framework":{"name":"Microsoft.WindowsDesktop.App"}}}',
      'bin/Debug/net10.0-windows/Controls.deps.json': '{}',
      'bin/Debug/net10.0-windows/Controls.dll': 'placeholder'
    })
    const { tasks } = await service.detect()
    expect(tasks.some(t => t.id.startsWith('dotnet:designer:WinForms:'))).toBe(true)
    expect(tasks.some(t => /^dotnet:(?:built|publish|trace|counters):/u.test(t.id))).toBe(false)
  })

  it('looks up profilers once for built executables and refreshes on the next scan', async () => {
    const getChildEnv = vi.fn(() => ({ PATH: '' }))
    const files: Record<string, string> = {}
    for (const name of ['North', 'South', 'West']) {
      files[name + '/App.csproj'] = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup></Project>'
    }
    const { service, root } = createFixture(files, { getChildEnv })
    await service.detect()
    expect(getChildEnv).not.toHaveBeenCalled()
    for (const name of ['North', 'South']) {
      const out = join(root, name, 'bin/Debug/net10.0')
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'App.runtimeconfig.json'), '{}')
      writeFileSync(join(out, 'App.dll'), 'placeholder')
    }
    const { tasks } = await service.detect()
    expect(tasks.filter(t => t.id.startsWith('dotnet:built:'))).toHaveLength(2)
    expect(getChildEnv).toHaveBeenCalledTimes(1)
    await service.detect()
    expect(getChildEnv).toHaveBeenCalledTimes(2)
  })

  it('publishes each SDK executable once per framework, without an implicit restore', async () => {
    const app = '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFrameworks>net8.0;net10.0</TargetFrameworks><OutputType>Exe</OutputType></PropertyGroup></Project>'
    const fixture = createFixture({
      'Store.slnx':'<Solution><Project Path="Sale App/Desk.csproj"/><Project Path="Deep/src/Reports/Reports.csproj"/></Solution>',
      'Sale App/Desk.csproj':app,
      'Deep/src/Reports/Reports.csproj':app.replace('>Exe<','>WinExe<'),
      'Library/Data.csproj':app.replace('>Exe<','>Library<'),
      'Tests/Check.csproj':app.replace('<PropertyGroup>','<PropertyGroup><IsTestProject>true</IsTestProject>')
    })
    const releases = (await fixture.service.detect()).tasks.filter(t => t.id.startsWith('dotnet:publish:'))
    expect(releases).toHaveLength(4)
    expect(new Set(releases.map(t => t.id)).size).toBe(4)
    for (const file of ['Sale App/Desk.csproj', 'Deep/src/Reports/Reports.csproj']) {
      for (const tfm of ['net8.0','net10.0']) {
        expect(releases.some(t => t.argv[2] === './' + file && t.argv.includes(tfm) &&
          t.argv.includes('--no-restore') && t.argv.includes('Release'))).toBe(true)
      }
    }
  })

  it('associates classic C# executables with their own MSBuild solution', async () => {
    const lookup = vi.spyOn(msbuild, 'findMSBuild').mockResolvedValue('MSBuild.exe')
    try {
      const project = (type: string) => '<Project><PropertyGroup><TargetFrameworkVersion>v4.8</TargetFrameworkVersion><OutputType>' + type + '</OutputType></PropertyGroup></Project>'
      const fixture = createFixture({
        'App.slnx': '<Solution><Project Path="Main.csproj"/><Project Path="Data.csproj"/></Solution>',
        'Main.csproj': project('WinExe'), 'Data.csproj': project('Library'),
        'Other.csproj': project('Exe')
      })
      const {tasks} = await fixture.service.detect()
      const runs = tasks.filter(task => task.id.startsWith('msbuild:run:'))
      expect(runs.find(task => task.argv[1] === './Main.csproj')?.solutionPaths).toEqual(['App.slnx'])
      expect(runs.some(task => task.argv[1] === './Data.csproj')).toBe(false)
      expect(runs.find(task => task.argv[1] === './Other.csproj')?.solutionPaths).toBeUndefined()
    } finally { lookup.mockRestore() }
  })

  it('keeps a nested solution test task separate from an unrelated root library', async () => {
    const fixture = createFixture({
      'Library.csproj': '<Project Sdk="Microsoft.NET.Sdk"/>',
      'suite/Tests.slnx': '<Solution><Project Path="src/Tests.csproj"/></Solution>',
      'suite/src/Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><IsTestProject>true</IsTestProject></PropertyGroup></Project>'
    })
    const { tasks } = await fixture.service.detect()
    expect(tasks.some(task => task.id === 'dotnet:test')).toBe(false)
    expect(tasks.some(task => task.cwd === 'suite' && task.argv[1] === 'test')).toBe(true)
  })

  it('offers dotnet build/test/run for a solution and for a csproj', async () => {
    const sln = createFixture({ 'Demo.sln': 'Microsoft Visual Studio Solution File' })
    const fromSln = await sln.service.detect()
    expect(fromSln.tasks.filter((task) => task.source === 'dotnet').map((task) => task.argv)).toEqual([
      ['dotnet', 'restore', './Demo.sln'],
      ['dotnet', 'restore'],
      ['dotnet', 'build', '--no-restore'],
      ['dotnet', 'build', '--configuration', 'Release', '--no-restore']
    ])
    const runnable = createFixture({
      'Shop.slnx':'<Solution><Project Path="Server App/Server.csproj"/><Project Path="Lib/Lib.csproj"/></Solution>',
      'Server App/Server.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><OutputType>Exe</OutputType></PropertyGroup></Project>',
      'Lib/Lib.csproj':'<Project Sdk="Microsoft.NET.Sdk"/>'
    })
    expect((await runnable.service.detect()).tasks.find(task => task.id.startsWith('dotnet:focus:'))?.argv)
      .toEqual(['dotnet','build','./Server App/Server.csproj','--no-restore'])
    expect((await runnable.service.detect()).tasks.find(task => task.id === 'dotnet:run')?.argv)
      .toEqual(['dotnet','run','--no-restore','--project','./Server App/Server.csproj'])
    const csproj = createFixture({ 'App.csproj': '<Project Sdk="Microsoft.NET.Sdk"/>' })
    const appTasks = (await csproj.service.detect()).tasks
    expect(appTasks.some((task) => task.id === 'dotnet:run')).toBe(true)
    expect(appTasks.some((task) => task.id === 'dotnet:test')).toBe(false)
    const testProject = createFixture({ 'Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="xunit" Version="2.9.2"/></ItemGroup></Project>' })
    expect((await testProject.service.detect()).tasks.some((task) => task.id === 'dotnet:test')).toBe(true)
  })

  it.each(['conanfile.txt', 'conanfile.py'])('offers an explicit Conan restore for %s in a CMake project', async manifest => {
    const fixture = createFixture({ 'CMakeLists.txt': 'project(Consumer LANGUAGES CXX)', [manifest]: '' })
    const { tasks } = await fixture.service.detect()
    expect(tasks.find(task => task.id === 'conan:restore')).toMatchObject({
      network: true, argv: ['conan', 'install', '.', '--output-folder=build/conan', '--build=missing']
    })
  })

  it('discovers Android direct-distribution tasks without requiring wrapper scripts', async () => {
    const fixture = createFixture({
      'settings.gradle.kts': 'include(":app")',
      'build.gradle.kts': 'plugins { id("com.android.application") version "8.7.3" apply false }',
      'app/build.gradle.kts': 'plugins { id("com.android.application") }\nandroid { compileSdk = 35 }'
    }, { baseEnv: {}, getWorkspaceTrust: () => 'trusted' })
    const tasks = (await fixture.service.detect()).tasks
    expect(tasks.some(task => task.id === 'gradle:build')).toBe(true)
    expect(tasks.some(task => task.id === 'gradle:install-debug')).toBe(false)
    await expect(fixture.service.run('gradle:build')).rejects.toMatchObject({ code: 'E-ANDROID-GRADLE-WRAPPER' })
  })

  it('offers Gradle tasks only with a real wrapper, and Android device tasks only for Android', async () => {
    const wrapper = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
    const java = createFixture({ 'build.gradle': 'plugins { id "java" }', [wrapper]: '' })
    const javaTasks = (await java.service.detect()).tasks.filter((task) => task.source === 'gradle')
    expect(javaTasks.map((task) => task.argv)).toEqual([[wrapper, 'build'], [wrapper, 'test']])

    const android = createFixture({
      'settings.gradle.kts': 'include(":app")',
      'app/build.gradle.kts': 'plugins { id("com.android.application") version "8.6.1" }',
      [wrapper]: ''
    })
    const androidTasks = (await android.service.detect()).tasks
    expect(androidTasks.some((task) => task.id === 'gradle:install-debug')).toBe(false)
    expect(androidTasks.find((task) => task.id === 'android:devices')?.argv).toEqual(['adb', 'devices', '-l'])

    const noWrapper = createFixture({ 'build.gradle': 'plugins { id "java" }' })
    expect((await noWrapper.service.detect()).tasks.some((task) => task.source === 'gradle')).toBe(false)
  })

  it('does not advertise unevaluated flavor combinations as executable Gradle variants', async () => {
    const wrapper = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
    const fixture = createFixture({
      'settings.gradle.kts': '// com.android.application\ninclude(":app")',
      'app/build.gradle.kts': [
        'plugins {',
        '    id("com.android.application")',
        '    id("org.jetbrains.kotlin.android")',
        '}',
        'android {',
        '    namespace = "com.example.demo"',
        '    flavorDimensions += "tier"',
        '    productFlavors {',
        '        create("free") { }',
        '        create("paid") { }',
        '    }',
        '    buildTypes { getByName("release") { isMinifyEnabled = false } }',
        '}'
      ].join('\n'),
      [wrapper]: ''
    })
    const tasks = (await fixture.service.detect()).tasks
    expect(tasks.filter((task) => task.source === 'gradle')).toEqual([])
    expect(tasks.some((task) => task.argv.some((arg) => /assembleFree|assemblePaid|installDebug/u.test(arg)))).toBe(false)
  })

  it('qualifies Android tasks per module and refuses missing safe distributions before process creation', async () => {
    const wrapper = process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'
    const fixture = createFixture({
      'settings.gradle.kts': 'include(":app", ":lib")',
      'app/build.gradle.kts': 'plugins { id("com.android.application") version "8.6.1" }\nandroid { compileSdk = 35 }',
      'lib/build.gradle.kts': 'plugins { id("com.android.library") version "8.6.1" }\nandroid { compileSdk = 35 }',
      'gradle/wrapper/gradle-wrapper.properties': `distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip\ndistributionSha256Sum=${'ab'.repeat(32)}`,
      [wrapper]: 'must never execute this wrapper'
    }, { getWorkspaceTrust: () => 'trusted', baseEnv: {} })
    const tasks = (await fixture.service.detect()).tasks.filter((task) => task.source === 'gradle')
    expect(tasks.map((task) => task.argv[1])).toEqual(expect.arrayContaining([':app:assembleDebug', ':app:testDebugUnitTest', ':lib:assembleDebug', ':lib:testDebugUnitTest']))
    expect(new Set(tasks.map((task) => task.id)).size).toBe(tasks.length)
    await expect(fixture.service.run('gradle:build#:app')).rejects.toMatchObject({ code: 'E-ANDROID-JDK' })
    await expect(fixture.service.runAndroidToCompletion({ project: '', module: 'app', variant: 'debug', action: 'build' })).rejects.toMatchObject({ code: 'E-ANDROID-JDK' })
    expect(fixture.events.filter((event) => event.type === 'run')).toEqual([])
    await expect(fixture.service.runDevelopmentCommand({ label: 'blocked install', argv: [wrapper, 'installDebug'], cwd: '' })).rejects.toMatchObject({ code: 'E-ANDROID-DEPLOY-GATE' })
    await expect(fixture.service.runDevelopmentCommand({ label: 'blocked nested Gradle', argv: [wrapper, 'assembleDebug'], cwd: 'app' })).rejects.toMatchObject({ code: 'E-ANDROID-TASK' })
    await expect(fixture.service.run('gradle:install-debug')).rejects.toMatchObject({ code: 'E-TASK-UNKNOWN' })
    await expect(fixture.service.runToCompletion('gradle:build#:app', undefined, { extraArgs: ['installDebug'] })).rejects.toMatchObject({ code: 'E-ANDROID-DEPLOY-GATE' })
    expect(fixture.events.filter((event) => event.type === 'run')).toEqual([])
  })

  it('requires explicit trust for typed Android actions even when legacy generic callers omit a trust provider', async () => {
    const fixture = createFixture({ 'build.gradle.kts': 'plugins { id("com.android.application") version "8.6.1" }' }, { baseEnv: {} })
    await expect(fixture.service.runAndroidToCompletion({ project: '', module: '', variant: 'debug', action: 'build' })).rejects.toMatchObject({ code: 'E-ANDROID-TRUST' })
    expect(fixture.events).toEqual([])
  })

  it('offers Maven, Flutter and standalone Dart tasks with bounded per-file tests', async () => {
    const maven = createFixture({ 'pom.xml': '<project/>' })
    expect((await maven.service.detect()).tasks.filter((task) => task.source === 'maven').map((task) => task.argv)).toEqual([
      ['mvn', 'test'],
      ['mvn', 'package']
    ])
    const flutterFiles: Record<string, string> = { 'pubspec.yaml': 'name: app\ndependencies:\n  flutter:\n    sdk: flutter' }
    for (const name of ['widget_test.dart', 'other_test.dart', 'helper.dart']) flutterFiles[`test/${name}`] = 'test metadata'
    const flutter = createFixture(flutterFiles)
    const flutterTasks = (await flutter.service.detect()).tasks.filter((task) => task.source === 'flutter')
    expect(flutterTasks.map((task) => task.argv)).toEqual([
      ['flutter', 'pub', 'get'],
      ['flutter', 'pub', 'get', '--offline'],
      ['flutter', 'analyze', '--no-pub'],
      ['flutter', 'test', '--no-pub'],
      ['flutter', 'build', 'apk', '--debug'],
      ['flutter', 'test', '--no-pub', 'test/other_test.dart'],
      ['flutter', 'test', '--no-pub', 'test/widget_test.dart']
    ])
    // Pub get may contact registries: it is an explicit, consent-gated task.
    await expectTaskError(flutter.service.run('flutter:pub'), 'E-TASK-NETWORK-CONSENT')
    await expectTaskError(flutter.service.run('flutter:build-apk'), 'E-TASK-NETWORK-CONSENT')
    expect(flutter.events.filter((event) => event.type === 'run')).toEqual([])
    const dart = createFixture({
      'pubspec.yaml': 'name: plain\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\nexecutables:\n  cli:',
      'test/plain_test.dart': 'test metadata'
    })
    expect((await dart.service.detect()).tasks.filter((task) => task.source === 'flutter').map((task) => task.argv)).toEqual([
      ['dart', 'pub', 'get'],
      ['dart', 'analyze'],
      ['dart', 'test'],
      ['dart', 'test', 'test/plain_test.dart']
    ])
  })
})

// Queue guard protocol fixtures: native headers/ZIPs are NEVER executed or runtime acceptance.
describe('CodeTaskService — Android queued safety (non-runtime protocol)', () => {
  const planningFixture = () => {
    const environment: Record<string, string> = {}
    const fixture = createFixture({
      'settings.gradle.kts': 'include(":app")',
      'app/build.gradle.kts': 'plugins { id("com.android.application") version "8.6.1" }\nandroid { compileSdk = 35 }'
    }, { getWorkspaceTrust: () => 'trusted', getChildEnv: () => environment, getTaskBudget: () => ({ maxConcurrentTasks: 1, queueLimit: 8 }) })
    const base = dirname(fixture.root)
    const write = (path: string, value: Uint8Array | string): void => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, value) }
    const native = process.platform === 'win32' ? Buffer.from('MZ\0\0') : process.platform === 'darwin' ? Buffer.from([0xcf, 0xfa, 0xed, 0xfe]) : Buffer.from([0x7f, 0x45, 0x4c, 0x46])
    const jdk = join(base, 'jdk'); const gradle = join(base, 'gradle-8.7'); const sdk = join(base, 'sdk')
    for (const name of ['java', 'javac']) write(join(jdk, 'bin', process.platform === 'win32' ? `${name}.exe` : name), native)
    write(join(jdk, 'release'), 'JAVA_VERSION="17.0.12"')
    const files: Record<string, Uint8Array> = {}
    for (const name of ['bin/gradle', 'bin/gradle.bat', 'LICENSE', 'NOTICE', 'lib/gradle-launcher-8.7.jar', 'lib/gradle-core-8.7.jar', 'lib/gradle-core-api-8.7.jar', 'lib/plugins/gradle-test-kit-8.7.jar']) {
      files[`gradle-8.7/${name}`] = Buffer.from('protocol fixture only')
      write(join(gradle, name), files[`gradle-8.7/${name}`]!)
    }
    const zip = zipSync(files)
    write(join(base, 'gradle-8.7-bin.zip'), zip)
    write(join(fixture.root, 'gradle/wrapper/gradle-wrapper.properties'), `distributionUrl=https\\://services.gradle.org/distributions/gradle-8.7-bin.zip\ndistributionSha256Sum=${createHash('sha256').update(zip).digest('hex')}`)
    write(join(sdk, 'platforms/android-35/android.jar'), 'protocol')
    for (const name of ['aapt', 'aapt2', 'zipalign']) write(join(sdk, 'build-tools/34.0.0', process.platform === 'win32' ? `${name}.exe` : name), native)
    write(join(sdk, 'build-tools/34.0.0/lib/d8.jar'), 'protocol')
    Object.assign(environment, { JAVA_HOME: jdk, GRADLE_HOME: gradle, ANDROID_HOME: sdk, GRADLE_USER_HOME: join(base, 'gradle-user-home'), HOME: join(base, 'home'), USERPROFILE: join(base, 'home') })
    return { ...fixture, environment, write }
  }
  it.each(['environment', 'metadata', 'cancel'] as const)('rechecks %s at actual queue promotion without launching the fixture JDK', async (change) => {
    const fixture = planningFixture()
    const blocker = await fixture.service.runDevelopmentCommand({ label: 'hold queue slot', argv: [process.execPath, '-e', 'setInterval(()=>{},1000)'], cwd: '' })
    const controller = new AbortController()
    const pending = fixture.service.runAndroidToCompletion({ project: '', module: 'app', variant: 'debug', action: 'build' }, controller.signal)
    const deadline = Date.now() + 5_000
    while (!fixture.events.some((event) => event.type === 'run' && event.run.taskId.startsWith('android:') && event.run.state === 'queued')) {
      if (Date.now() >= deadline) throw new Error('Android planning fixture did not reach the queue.')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    if (change === 'environment') fixture.environment.JAVA_HOME = join(fixture.root, 'changed-jdk')
    else if (change === 'metadata') fixture.write(join(fixture.root, 'app/build.gradle.kts'), 'plugins { id("com.android.application") version "8.6.1" }\nandroid { compileSdk = 35 }\n// changed after selection')
    else controller.abort()
    fixture.service.stop(blocker.id)
    const completion = await pending
    expect(completion.run.state).toBe(change === 'cancel' ? 'stopped' : 'failed')
    if (change !== 'cancel') expect(completion.output).toContain(change === 'environment' ? 'E-ANDROID-ENV-CHANGED' : 'E-ANDROID-PLAN-CHANGED')
    expect(completion.run.exitCode).toBeNull()
  })
})

// Monorepo cwd: nested projects run from THEIR directory, never the workspace root.
describe('CodeTaskService — per-task cwd (monorepos)', () => {
  it('runs a nested package.json script from its own directory', async () => {
    const fixture = createFixture({
      'sub/package.json': JSON.stringify({
        name: 'sub',
        private: true,
        scripts: { where: 'node -e "console.log(process.cwd())"' }
      })
    })
    const state = await fixture.service.detect()
    const task = state.tasks.find((candidate) => candidate.id === 'npm:where@sub')
    expect(task).toBeDefined()
    expect(task?.cwd).toBe('sub')

    const completion = await fixture.service.runToCompletion('npm:where@sub')
    expect(completion.run.state).toBe('passed')
    expect(completion.output).toContain(join(fixture.root, 'sub'))
  })

  it('gives nested C# and CMake projects their own suffixed tasks and cwd', async () => {
    const fixture = createFixture({
      'server/Api.csproj': '<Project Sdk="Microsoft.NET.Sdk"/>',
      'native/CMakeLists.txt': 'project(native)'
    })
    const state = await fixture.service.detect()
    const dotnetRun = state.tasks.find((candidate) => candidate.id === 'dotnet:run@server')
    expect(dotnetRun?.cwd).toBe('server')
    const cmake = state.tasks.find((candidate) => candidate.id === 'cmake:build@native')
    expect(cmake?.cwd).toBe('native')
    expect(cmake?.argv).toEqual(['cmake', '--build', 'build'])
  })

  it('keeps root task ids stable (no suffix) while nested ones are suffixed', async () => {
    const fixture = createFixture({
      'CMakeLists.txt': 'project(root)',
      'lib/CMakeLists.txt': 'project(lib)'
    })
    const state = await fixture.service.detect()
    expect(state.tasks.some((task) => task.id === 'cmake:build' && task.cwd === undefined)).toBe(true)
    expect(state.tasks.some((task) => task.id === 'cmake:build@lib' && task.cwd === 'lib')).toBe(true)
  })
})

// P1 — the configurable concurrency budget and FIFO queue. The scheduler must never
// exceed the budget, must not spawn a cancelled waiting task, and must refuse a full
// queue without leaving a phantom run row.
describe('CodeTaskService — concurrency budget and queue', () => {
  const scripts = JSON.stringify({
    name: 'queue-fixture',
    private: true,
    scripts: {
      slow: 'node -e "setTimeout(() => {}, 1200)"',
      fast: 'node -e "console.log(1)"'
    }
  })

  const fixtureWith = (budget: { maxConcurrentTasks: number; queueLimit: number }, files: Record<string, string> = {}) =>
    createFixture({ 'package.json': scripts, ...files }, { getTaskBudget: () => budget })

  const waitForState = async (service: CodeTaskService, runId: string, states: readonly string[], timeoutMs = 20_000): Promise<CodeTaskRun> => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const run = service.getState().runs.find((candidate) => candidate.id === runId)
      if (run !== undefined && states.includes(run.state)) return run
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`run ${runId} never reached ${states.join('/')}`)
  }

  it.skipIf(!process.env.SXCLAW_TEST_DOTNET)('queues competing MSBuild writers across windows and rechecks trust on promotion', async () => {
    const { root, service } = createFixture({
      'Build.proj': '<Project><Target Name="Build"><WriteLinesToFile File="verified.txt" Lines="built" /></Target></Project>'
    })
    let trusted = true
    const second = new CodeTaskService({
      getWorkspaceRoot: () => root, onEvent: () => {},
      getWorkspaceTrust: () => trusted ? 'trusted' : 'untrusted'
    })
    liveServices.push(second)
    const build = { label:'Compile', argv:[process.env.SXCLAW_TEST_DOTNET!, 'msbuild', 'Build.proj', '-nr:false'], cwd:'' }
    const first = await service.runDevelopmentCommand(build)
    const waiting = await second.runDevelopmentCommand(build)
    const cancelled = await second.runDevelopmentCommand(build)
    expect([first.state, waiting.state, cancelled.state]).toEqual(['running','queued','queued'])
    second.stop(cancelled.id)
    await waitForState(service, first.id, ['passed'])
    await waitForState(second, waiting.id, ['passed'])
    const third = await service.runDevelopmentCommand(build)
    const refused = await second.runDevelopmentCommand(build)
    trusted = false
    await waitForState(service, third.id, ['passed'])
    await waitForState(second, refused.id, ['stopped'])
    expect(readFileSync(join(root, 'verified.txt'), 'utf8').trim().split(/\r?\n/)).toEqual(['built','built','built'])
  }, 60000)

  it('runs only up to the budget and cancels a queued run without spawning it', async () => {
    const fixture = fixtureWith({ maxConcurrentTasks: 1, queueLimit: 4 })
    const slow = await fixture.service.run('npm:slow')
    const waiting = await fixture.service.run('npm:fast')
    expect(slow.state).toBe('running')
    expect(waiting.state).toBe('queued')

    // Cancelling a QUEUED run: terminal stopped, no process ever spawned.
    fixture.service.stop(waiting.id)
    const stopped = await waitForState(fixture.service, waiting.id, ['stopped'])
    expect(stopped.reason).toBe('cancelled')
    expect(fixture.events.some((event) => event.type === 'output' && event.runId === waiting.id)).toBe(false)

    // The slot holder still finishes normally; the queue stays empty afterwards.
    expect((await waitForState(fixture.service, slow.id, ['passed'])).state).toBe('passed')
    expect(fixture.service.getState().runs.filter((run) => run.state === 'queued')).toHaveLength(0)
  })

  it('promotes queued runs in FIFO order after a slot frees', async () => {
    const fixture = fixtureWith({ maxConcurrentTasks: 1, queueLimit: 4 })
    const first = await fixture.service.run('npm:slow')
    const second = await fixture.service.run('npm:fast')
    const third = await fixture.service.run('npm:fast')
    expect(second.state).toBe('queued')
    expect(third.state).toBe('queued')

    await waitForState(fixture.service, first.id, ['passed'])
    const secondRunning = await waitForState(fixture.service, second.id, ['running', 'passed'])
    // The second queued run must not start before the first queued one has a slot.
    const thirdNow = fixture.service.getState().runs.find((run) => run.id === third.id)
    expect(['queued', 'running', 'passed']).toContain(thirdNow?.state)
    if (secondRunning.state === 'running') {
      const thirdWhileSecondRuns = fixture.service.getState().runs.find((run) => run.id === third.id)
      expect(thirdWhileSecondRuns?.state).toBe('queued')
    }
    expect((await waitForState(fixture.service, second.id, ['passed'])).state).toBe('passed')
    expect((await waitForState(fixture.service, third.id, ['passed'])).state).toBe('passed')
  })

  it('refuses a start when the queue is full, creating no run row', async () => {
    const fixture = fixtureWith({ maxConcurrentTasks: 1, queueLimit: 0 })
    const slow = await fixture.service.run('npm:slow')
    const before = fixture.service.getState().runs.length
    await expect(fixture.service.run('npm:fast')).rejects.toMatchObject({ code: 'E-TASK-QUEUE-FULL' })
    expect(fixture.service.getState().runs).toHaveLength(before)
    await waitForState(fixture.service, slow.id, ['passed'])
  })
})

// PHASE 1/2 — the per-run budget. A test run takes a scoped lease so its selected
// concurrency (1..4) is GENUINE managed-process concurrency even though the saved task
// budget is 2. Real `node` processes write their own start/end marks; overlap is
// computed from those timestamps, never from scheduler bookkeeping.
describe('CodeTaskService — per-run concurrency lease', () => {
  const HOLD_MS = 1_200
  const holdScript = [
    "const fs = require('node:fs')",
    'const marks = process.argv[2]',
    "fs.appendFileSync(marks, 'start ' + Date.now() + '\\n')",
    `setTimeout(() => { fs.appendFileSync(marks, 'end ' + Date.now() + '\\n'); process.exit(0) }, ${HOLD_MS})`,
    ''
  ].join('\n')
  const failScript = [
    "const fs = require('node:fs')",
    "fs.appendFileSync(process.argv[2], 'start ' + Date.now() + '\\n')",
    'process.exitCode = 7',
    ''
  ].join('\n')
  const scripts = JSON.stringify({
    name: 'lease-fixture',
    private: true,
    scripts: {
      hold0: 'node hold.js marks-0.txt',
      hold1: 'node hold.js marks-1.txt',
      hold2: 'node hold.js marks-2.txt',
      hold3: 'node hold.js marks-3.txt',
      hold4: 'node hold.js marks-4.txt',
      fail: 'node fail.js marks-fail.txt'
    }
  })

  interface Interval { readonly start: number; readonly end: number }

  const readIntervals = (root: string, names: readonly string[]): Interval[] => {
    const intervals: Interval[] = []
    for (const name of names) {
      let text = ''
      try {
        text = readFileSync(join(root, name), 'utf8')
      } catch {
        continue
      }
      const start = /start (\d+)/u.exec(text)
      const end = /end (\d+)/u.exec(text)
      if (start !== null && end !== null) intervals.push({ start: Number(start[1]), end: Number(end[1]) })
    }
    return intervals
  }

  const maxConcurrent = (intervals: readonly Interval[]): number => {
    const events = intervals.flatMap((interval) => [{ at: interval.start, delta: 1 }, { at: interval.end, delta: -1 }])
    events.sort((left, right) => left.at - right.at || left.delta - right.delta)
    let active = 0
    let max = 0
    for (const event of events) { active += event.delta; max = Math.max(max, active) }
    return max
  }

  const leaseFixture = () => createFixture({
    'package.json': scripts,
    'hold.js': holdScript,
    'fail.js': failScript
  })

  const waitForRun = async (service: CodeTaskService, runId: string, states: readonly string[], timeoutMs = 20_000): Promise<CodeTaskRun> => {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const run = service.getState().runs.find((candidate) => candidate.id === runId)
      if (run !== undefined && states.includes(run.state)) return run
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    throw new Error(`run ${runId} never reached ${states.join('/')}`)
  }

  it('runs exactly the leased number of suites at once for limits 1..4, then restores the budget', async () => {
    const fixture = leaseFixture()
    const marks = ['marks-0.txt', 'marks-1.txt', 'marks-2.txt', 'marks-3.txt']
    const baseline = fixture.service.effectiveBudget()
    expect(baseline).toMatchObject({ configured: 2, total: 2, leases: 0, active: 0 })
    for (const limit of [1, 2, 3, 4]) {
      const lease = fixture.service.createConcurrencyLease(limit)
      expect(lease.maxConcurrentTasks).toBe(limit)
      expect(fixture.service.effectiveBudget()).toMatchObject({ configured: 2, total: Math.max(2, limit), leases: 1 })
      const results = await Promise.all(
        marks.map((_mark, index) => lease.runToCompletion(`npm:hold${index}`))
      )
      expect(results.map(({ run }) => run.state)).toEqual(['passed', 'passed', 'passed', 'passed'])
      const intervals = readIntervals(fixture.root, marks)
      expect(intervals).toHaveLength(4)
      expect(maxConcurrent(intervals)).toBe(limit)
      lease.release()
      // The saved budget was never touched: the effective budget is exactly the baseline.
      expect(fixture.service.effectiveBudget()).toEqual({ ...baseline, leases: 0, active: 0 })
      for (const mark of marks) rmSync(join(fixture.root, mark), { force: true })
    }
    // The absolute safety ceiling survives an absurd request; a non-number falls back.
    const huge = fixture.service.createConcurrencyLease(99)
    expect(huge.maxConcurrentTasks).toBe(16)
    const invalid = fixture.service.createConcurrencyLease(Number.NaN)
    expect(invalid.maxConcurrentTasks).toBe(2)
    huge.release()
    invalid.release()
    expect(fixture.service.effectiveBudget()).toMatchObject({ configured: 2, total: 2, leases: 0 })
  }, 240_000)

  it('queues a fifth suite until one of four leased processes ends', async () => {
    // A slow process start must not consume another worker's entire test window.
    // Keep the first four alive until every worker has recorded a real start.
    const fixture = createFixture({
      'package.json': scripts,
      'hold.js': [
        "const fs = require('node:fs')",
        'const marks = process.argv[2]',
        "fs.appendFileSync(marks, 'start ' + Date.now() + '\\n')",
        'const deadline = Date.now() + 30000',
        'const poll = setInterval(() => {',
        "  if (fs.existsSync('release-workers')) {",
        '    clearInterval(poll)',
        "    fs.appendFileSync(marks, 'end ' + Date.now() + '\\n')",
        '  } else if (Date.now() > deadline) process.exit(1)',
        '}, 50)'
      ].join('\n')
    })
    const marks = ['marks-0.txt', 'marks-1.txt', 'marks-2.txt', 'marks-3.txt', 'marks-4.txt']
    const lease = fixture.service.createConcurrencyLease(4)
    const firstFour = [0, 1, 2, 3].map((index) => lease.runToCompletion(`npm:hold${index}`))
    void Promise.allSettled(firstFour)
    await vi.waitFor(() => { expect(lease.activeCount).toBe(4) }, { timeout: 15_000 })
    const fifth = lease.runToCompletion('npm:hold4')
    void Promise.allSettled([...firstFour, fifth])
    await vi.waitFor(() => {
      const runs = fixture.service.getState().runs
      expect(runs).toHaveLength(5)
      expect(runs.filter((run) => run.state === 'running')).toHaveLength(4)
      expect(runs.filter((run) => run.state === 'queued')).toHaveLength(1)
    }, { timeout: 15_000 })
    await vi.waitFor(() => {
      for (const mark of marks.slice(0, 4)) expect(readFileSync(join(fixture.root, mark), 'utf8')).toMatch(/^start /u)
      expect(existsSync(join(fixture.root, marks[4]!))).toBe(false)
    }, { timeout: 20_000 })
    writeFileSync(join(fixture.root, 'release-workers'), 'go')
    await Promise.all([...firstFour, fifth])
    const intervals = readIntervals(fixture.root, marks)
    expect(intervals).toHaveLength(5)
    expect(maxConcurrent(intervals)).toBe(4)
    // The fifth genuinely waited for a slot: it started after the earliest of the
    // first four processes ended.
    const fifthInterval = readIntervals(fixture.root, ['marks-4.txt'])[0]
    const firstFourInterval = readIntervals(fixture.root, marks.slice(0, 4))
    expect(firstFourInterval).toHaveLength(4)
    expect(fifthInterval?.start).toBeGreaterThanOrEqual(Math.min(...firstFourInterval.map((interval) => interval.end)))
    lease.release()
    expect(fixture.service.effectiveBudget()).toMatchObject({ total: 2, leases: 0 })
  }, 120_000)

  it('restores the budget after failure and after cancellation, and refuses work on a released lease', async () => {
    const fixture = leaseFixture()
    const baseline = fixture.service.effectiveBudget()

    const failing = fixture.service.createConcurrencyLease(3)
    expect(fixture.service.effectiveBudget().total).toBe(3)
    const failed = await failing.runToCompletion('npm:fail')
    expect(failed.run.state).toBe('failed')
    expect(failed.run.exitCode).toBe(7)
    failing.release()
    expect(fixture.service.effectiveBudget()).toEqual({ ...baseline, leases: 0, active: 0 })
    failing.release() // idempotent
    expect(fixture.service.effectiveBudget().total).toBe(2)

    const cancelling = fixture.service.createConcurrencyLease(4)
    const controller = new AbortController()
    const pending = cancelling.runToCompletion('npm:hold0', controller.signal)
    await vi.waitFor(() => { expect(cancelling.activeCount).toBe(1) }, { timeout: 15_000 })
    controller.abort()
    const cancelled = await pending
    expect(cancelled.run.state).toBe('stopped')
    expect(cancelled.run.reason).toBe('cancelled')
    cancelling.release()
    expect(fixture.service.effectiveBudget()).toEqual({ ...baseline, leases: 0, active: 0 })

    // A released lease never silently falls back to the saved budget.
    await expect(cancelling.runToCompletion('npm:hold1')).rejects.toMatchObject({ code: 'E-TASK-LEASE-RELEASED' })
  }, 120_000)

  it('keeps ordinary (build) launches at the saved budget while a lease is active', async () => {
    const fixture = leaseFixture()
    const lease = fixture.service.createConcurrencyLease(4)
    const leased = [0, 1, 2, 3].map((index) => lease.runToCompletion(`npm:hold${index}`))
    void Promise.allSettled(leased)
    await vi.waitFor(() => { expect(lease.activeCount).toBe(4) }, { timeout: 15_000 })

    // The lease owns the total cap: an ordinary launch queues and its process never starts.
    const blocked = await fixture.service.run('npm:hold4')
    expect(blocked.state).toBe('queued')
    fixture.service.stop(blocked.id)
    await waitForRun(fixture.service, blocked.id, ['stopped'])
    expect(readIntervals(fixture.root, ['marks-4.txt'])).toHaveLength(0)
    await Promise.all(leased)

    // Lease idle but still active: total cap is 4, yet ordinary work may only use the
    // SAVED 2 — the lease headroom is not available to builds.
    const ordinary = ['marks-0.txt', 'marks-1.txt', 'marks-2.txt']
    for (const mark of ordinary) rmSync(join(fixture.root, mark), { force: true })
    const first = await fixture.service.run('npm:hold0')
    const second = await fixture.service.run('npm:hold1')
    const third = await fixture.service.run('npm:hold2')
    expect([first.state, second.state, third.state]).toEqual(['running', 'running', 'queued'])
    await waitForRun(fixture.service, first.id, ['passed'])
    await waitForRun(fixture.service, second.id, ['passed'])
    await waitForRun(fixture.service, third.id, ['passed'])
    expect(maxConcurrent(readIntervals(fixture.root, ordinary))).toBe(2)

    lease.release()
    expect(fixture.service.effectiveBudget()).toMatchObject({ configured: 2, total: 2, leases: 0 })
  }, 180_000)
})

describe('CodeTaskService — transient linker-lock retry (AH)', () => {
  const childEnv = (failUntil: string): Record<string, string> => ({ ...(process.env as Record<string, string>), FAIL_UNTIL: failUntil })
  const counterScript = [
    'const fs = require("fs")',
    'const marker = process.argv[1] + ".runs"',
    'const runs = (parseInt(fs.existsSync(marker) ? fs.readFileSync(marker, "utf8") : "0", 10) || 0) + 1',
    'fs.writeFileSync(marker, String(runs))',
    'if (process.env.FAIL_UNTIL !== undefined && runs <= parseInt(process.env.FAIL_UNTIL, 10)) {',
    '  process.stderr.write("LNK1168: cannot open answer.exe for writing\\n")',
    '  process.exit(1)',
    '}',
    'process.stdout.write("linked ok\\n")'
  ].join('\n')

  it('retries a build once on LNK1168 and passes on the same run row', async () => {
    const fixture = createFixture({ 'linker-fixture.cjs': counterScript }, { getWorkspaceTrust: () => 'trusted' })
    const completion = await fixture.service.runDevelopmentToCompletion({
      label: 'build RetryFixture',
      argv: [process.execPath, join(fixture.root, 'linker-fixture.cjs'), join(fixture.root, 'linker-fixture.cjs')],
      cwd: '.',
      env: childEnv('1')
    })
    expect(completion.run.state).toBe('passed')
    expect(completion.output).toContain('LNK1168')
    expect(completion.output).toContain('Retrying the same build once')
    expect(completion.output).toContain('linked ok')
    expect(readFileSync(join(fixture.root, 'linker-fixture.cjs.runs'), 'utf8')).toBe('2')
  }, 30_000)

  it('never retries twice when the lock persists', async () => {
    const fixture = createFixture({ 'linker-fixture.cjs': counterScript }, { getWorkspaceTrust: () => 'trusted' })
    const stuck = await fixture.service.runDevelopmentToCompletion({
      label: 'build StuckFixture',
      argv: [process.execPath, join(fixture.root, 'linker-fixture.cjs'), join(fixture.root, 'linker-fixture.cjs')],
      cwd: '.',
      env: childEnv('99')
    })
    expect(stuck.run.state).toBe('failed')
    expect(stuck.output).toContain('Retrying the same build once')
    expect(readFileSync(join(fixture.root, 'linker-fixture.cjs.runs'), 'utf8')).toBe('2')
  }, 30_000)

  it('does not retry Run tasks even when their output matches the lock text', async () => {
    const fixture = createFixture({ 'linker-fixture.cjs': counterScript }, { getWorkspaceTrust: () => 'trusted' })
    const run = await fixture.service.runDevelopmentToCompletion({
      label: 'run LockedThing',
      argv: [process.execPath, join(fixture.root, 'linker-fixture.cjs'), join(fixture.root, 'linker-fixture.cjs')],
      cwd: '.',
      env: childEnv('99')
    })
    expect(run.run.state).toBe('failed')
    expect(readFileSync(join(fixture.root, 'linker-fixture.cjs.runs'), 'utf8')).toBe('1')
  }, 30_000)

  it('does not retry real build failures that are not lock errors', async () => {
    const fixture = createFixture({
      'linker-fixture.cjs': 'process.stderr.write("fatal error C1083: cannot open include file\\n"); process.exit(1)'
    }, { getWorkspaceTrust: () => 'trusted' })
    const run = await fixture.service.runDevelopmentToCompletion({
      label: 'build RealFailure',
      argv: [process.execPath, join(fixture.root, 'linker-fixture.cjs')],
      cwd: '.'
    })
    expect(run.run.state).toBe('failed')
    expect(run.output).not.toContain('Retrying the same build once')
  }, 30_000)
})

it.runIf(process.env.SXCLAW_TEST_ANALYSIS === '1')('finds a real C++ memory error and validates a repaired build with MSVC', async () => {
  const fixture = createFixture({
    'CMakeLists.txt': 'cmake_minimum_required(VERSION 3.20)\nproject(checked LANGUAGES CXX)\nadd_executable(checked main.cpp)\nenable_testing()\nadd_test(NAME bounds COMMAND checked)\n',
    'main.cpp': 'int main(int argc, char**){ volatile int* items=new int[1]; items[argc]=7; delete[] items; return 0; }'
  }, {runTimeoutMs: 120_000})
  const broken = await fixture.service.runToCompletion('analysis:asan:test')
  expect(broken.output, JSON.stringify(broken).slice(-2000)).toContain('heap-buffer-overflow')
  expect(broken.run.state).toBe('failed')
  writeFileSync(join(fixture.root,'main.cpp'),'int main(){ int* items=new int[1]; items[0]=7; delete[] items; return 0; }')
  const repaired = await fixture.service.runToCompletion('analysis:asan:test')
  expect(repaired.run.state, repaired.output).toBe('passed')
  writeFileSync(join(fixture.root,'.clang-tidy'),"Checks: '-*,modernize-use-nullptr'\n")
  writeFileSync(join(fixture.root,'main.cpp'),'int main(){ int* p = 0; return p != nullptr; }')
  const tidy = await fixture.service.runToCompletion('analysis:tidy:build')
  expect(tidy.output, JSON.stringify(tidy).slice(-2000)).toContain('modernize-use-nullptr')
}, 300_000)

it.runIf(process.env.SXCLAW_TEST_EVALUATION === '1')('evaluates real conditional SDK imports without running a build target',async()=>{
  const fixture=createFixture({
    'App.csproj':'<Project Sdk="Microsoft.NET.Sdk"><Import Project="local.props"/><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup><Target Name="Build"><Error Text="must not build"/></Target></Project>',
    'local.props':"<Project><PropertyGroup><OutputType>Library</OutputType><OutputType Condition=\"'$(Configuration)'=='Release'\">Exe</OutputType></PropertyGroup><ItemGroup><PackageReference Include=\"Test.Library\" Version=\"1.2.3\"/></ItemGroup></Project>"
  },{runTimeoutMs:90_000})
  const tasks=(await fixture.service.detect()).tasks.filter(task=>task.id.startsWith('evaluate:'))
  expect(tasks).toHaveLength(2)
  for(const task of tasks) {
    const result=await fixture.service.runToCompletion(task.id)
    expect(result.run.state,result.output.slice(-800)).toBe('passed')
    const data=JSON.parse(result.output.slice(result.output.indexOf('{')))
    expect(data.Properties.OutputType).toBe(task.id.endsWith('Release')?'Exe':'Library')
    expect(data.Items.PackageReference[0].Identity).toBe('Test.Library')
  }
},180_000)

describe('Desktop designer and NativeAOT task boundaries',()=>{
  it('requires trust before starting a preview and rejects invalid sessions and commands',async()=>{
    let trusted=false
    const {service}=createFixture({},{getWorkspaceTrust:()=>trusted?'trusted':'untrusted'})
    const id='dotnet:designer:WinForms:0011223344556677'
    await expect(service.controlPreview(['start',id,'Preview'])).rejects.toMatchObject({code:'E-TASK-UNTRUSTED-WORKSPACE'})
    trusted=true
    await expect(service.controlPreview(['start',id,'Preview'])).rejects.toThrow(/Build Debug/u)
    await expect(service.controlPreview(['set','expired','Width','700'])).rejects.toThrow(/Start the preview/u)
    for(const command of [[1],['set','id','Width','1','extra'],['set','id','X','a'.repeat(1025)],['start',id,'Type\0Name']]){
      await expect(service.controlPreview(command)).rejects.toThrow(/Invalid control input/u)
    }
  })
  it.runIf(process.platform==='win32'&&process.arch==='x64')('offers explicit network-reviewed publishing for console executables',async()=>{
    const {service}=createFixture({'My Ledger.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net10.0</TargetFramework><OutputType>Exe</OutputType></PropertyGroup></Project>'})
    const publish=(await service.detect()).tasks.find(t=>t.id.startsWith('dotnet:aot:'))
    expect(publish?.network).toBe(true)
    expect(publish?.argv).toEqual(['dotnet','publish','./My Ledger.csproj','-c','Debug','-r','win-x64','-p:PublishAot=true','-p:DebugSymbols=true','-o','./bin/SXCLAW-AOT/My Ledger'])
  })
  it.each(['<OutputType>Library</OutputType>','<UseWPF>true</UseWPF><OutputType>Exe</OutputType>','<UseWindowsForms>true</UseWindowsForms><OutputType>Exe</OutputType>'])('does not offer console publishing for %s',async body=>{
    const {service}=createFixture({'App.csproj':'<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>'+body+'</PropertyGroup></Project>'})
    expect((await service.detect()).tasks.some(t=>t.id.startsWith('dotnet:aot:'))).toBe(false)
  })
})

it('does not return the pre-build catalog when concurrent refreshes race',async()=>{
  const {service,root}=createFixture({'package.json':JSON.stringify({scripts:{old:'node old.js'}})})
  expect((await service.detect()).tasks.some(t=>t.id==='npm:old')).toBe(true)
  writeFileSync(join(root,'package.json'),JSON.stringify({scripts:{preview:'node preview.js'}}))
  const states=await Promise.all([service.detect(),service.detect(),service.detect()])
  for(const state of states){
    expect(state.tasks.some(t=>t.id==='npm:preview')).toBe(true)
    expect(state.tasks.some(t=>t.id==='npm:old')).toBe(false)
  }
})
