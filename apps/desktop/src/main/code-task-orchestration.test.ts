/**
 * Session N — real dependency orchestration, readiness, shell approval and
 * problem matchers through the PRODUCTION managed runner.
 *
 * Every assertion is backed by a real Node child process writing real files.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { CodeTaskEvent, CodeTasksState } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CodeTaskError, CodeTaskService } from './code-task-service'
import { parseTaskDiagnostics } from './code-task-problems'

const directories: string[] = []
const services: CodeTaskService[] = []

interface Fixture {
  readonly service: CodeTaskService
  readonly root: string
  readonly events: CodeTaskEvent[]
}

const fixture = (tasks: unknown, files: Record<string, string> = {}): Fixture => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-task-graph-'))
  directories.push(directory)
  const root = join(directory, 'workspace')
  mkdirSync(root, { recursive: true })
  const all: Record<string, string> = { ...files }
  if (tasks !== null) all['.vscode/tasks.json'] = JSON.stringify({ version: '2.0.0', tasks }, null, 2)
  for (const [name, content] of Object.entries(all)) {
    const absolute = join(root, name)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, content, 'utf8')
  }
  const events: CodeTaskEvent[] = []
  const service = new CodeTaskService({
    getWorkspaceRoot: () => root,
    onEvent: (event) => events.push(event),
    runTimeoutMs: 20_000
  })
  services.push(service)
  return { service, root, events }
}

const append = (name: string, value: string): string =>
  `require('node:fs').appendFileSync(${JSON.stringify(name)}, ${JSON.stringify(value)})\n`

const waitFor = async (condition: () => boolean, timeoutMs = 15_000): Promise<void> => {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for a real condition.')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

const read = (root: string, name: string): string => {
  try { return readFileSync(join(root, name), 'utf8') } catch { return '' }
}

const errorCode = async (promise: Promise<unknown>): Promise<string> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(CodeTaskError)
    return (error as CodeTaskError).code
  }
  throw new Error('Expected a CodeTaskError, but the call succeeded.')
}

afterEach(async () => {
  while (services.length > 0) await services.pop()?.shutdown()
  vi.restoreAllMocks()
  for (const directory of directories.splice(0)) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      try { rmSync(directory, { recursive: true, force: true }); break } catch {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
  }
}, 30_000)

describe('CodeTaskService — dependency orchestration', () => {
  it('runs sequential prerequisites in declared order, once each, then the root', async () => {
    const { service, root } = fixture([
      { label: 'first', type: 'process', command: 'node', args: ['first.js'] },
      { label: 'second', type: 'process', command: 'node', args: ['second.js'] },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['first', 'second'], dependsOrder: 'sequence' }
    ], {
      'first.js': append('order.txt', 'first\n'),
      'second.js': append('order.txt', 'second\n'),
      'root.js': append('order.txt', 'root\n')
    })
    const state = await service.detect()
    const rootTask = state.tasks.find((task) => task.id === 'vscode:root')
    expect(rootTask?.dependsOn).toHaveLength(2)
    const completion = await service.runToCompletion('vscode:root')
    expect(completion.run.state).toBe('passed')
    expect(read(root, 'order.txt')).toBe('first\nsecond\nroot\n')
    // The dependency graph launches each id once even though a shared prerequisite
    // could be reached from more than one branch.
    const secondRuns = (await service.detect()).runs.filter((run) => run.taskId === 'vscode:second')
    expect(secondRuns).toHaveLength(1)
  })

  it('runs an unambiguous qualified dependency from another task source', async () => {
    const { service, root } = fixture([
      { label: 'Root after npm', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['task:npm:dep'] }
    ], {
      'package.json': JSON.stringify({ name: 'fixture', scripts: { dep: 'node dep.js' } }),
      'dep.js': append('order.txt', 'npm-dep\n'),
      'root.js': append('order.txt', 'vscode-root\n')
    })
    const completion = await service.runToCompletion('vscode:Root-after-npm')
    expect(completion.run.state).toBe('passed')
    expect(read(root, 'order.txt')).toBe('npm-dep\nvscode-root\n')
  })

  it('refuses an unknown qualified dependency before starting anything', async () => {
    const { service, root } = fixture([
      { label: 'Root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['task:npm:absent'] }
    ], {
      'package.json': JSON.stringify({ name: 'fixture' }),
      'root.js': append('root.txt', 'should-not-run\n')
    })
    expect(await errorCode(service.runToCompletion('vscode:Root'))).toBe('E-TASK-DEPENDENCY-MISSING')
    expect(read(root, 'root.txt')).toBe('')
  })

  it('runs parallel prerequisites and blocks the root when one fails', async () => {
    const { service, root } = fixture([
      { label: 'ok', type: 'process', command: 'node', args: ['ok.js'] },
      { label: 'bad', type: 'process', command: 'node', args: ['bad.js'] },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['ok', 'bad'] }
    ], {
      'ok.js': append('ok.txt', 'ok\n'),
      'bad.js': "process.exit(3)\n",
      'root.js': append('root.txt', 'should-not-run\n')
    })
    const code = await errorCode(service.runToCompletion('vscode:root'))
    expect(code).toBe('E-TASK-DEPENDENCY-FAILED')
    expect(read(root, 'ok.txt')).toBe('ok\n')
    expect(read(root, 'root.txt')).toBe('')
  })

  it('refuses an ambiguous label that matches tasks from different sources', async () => {
    const { service } = fixture([
      { label: 'npm run build', type: 'process', command: 'node', args: ['build.js'] }
    ], {
      'package.json': JSON.stringify({ name: 'fixture', scripts: { build: 'node -e "console.log(1)"' } }),
      'build.js': 'console.log(1)\n'
    })
    await service.detect()
    // `npm run build` is both the npm script label and the .vscode task label.
    expect(() => service.resolveTaskReference('npm run build')).toThrowError(/matches 2 tasks/u)
    expect(service.resolveTaskReference('vscode:npm-run-build')?.id).toBe('vscode:npm-run-build')
    expect(service.resolveTaskReference('npm:build')?.id).toBe('npm:build')
  })

  it('refuses a cycle or a missing dependency before starting anything', async () => {
    const { service, root } = fixture([
      { label: 'a', type: 'process', command: 'node', args: ['a.js'] },
      { label: 'b', type: 'process', command: 'node', args: ['b.js'] }
    ], {
      'a.js': append('a.txt', 'a\n'),
      'b.js': append('b.txt', 'b\n')
    })
    const detected = await service.detect()
    const a = detected.tasks.find((task) => task.id === 'vscode:a')
    const b = detected.tasks.find((task) => task.id === 'vscode:b')
    expect(a).toBeDefined()
    expect(b).toBeDefined()
    vi.spyOn(service, 'detect').mockResolvedValue({
      ...detected,
      tasks: detected.tasks.map((task) =>
        task.id === 'vscode:a'
          ? { ...task, dependsOn: ['vscode:b'] }
          : task.id === 'vscode:b'
            ? { ...task, dependsOn: ['vscode:a'] }
            : task
      )
    } as CodeTasksState)
    expect(await errorCode(service.runToCompletion('vscode:a'))).toBe('E-TASK-CYCLE')
    expect(read(root, 'a.txt')).toBe('')
    expect(read(root, 'b.txt')).toBe('')
  })

  it('waits for a real background readiness marker and stops the watch after the graph', async () => {
    const { service, root, events } = fixture([
      {
        label: 'watch',
        type: 'process',
        command: 'node',
        args: ['watch.js'],
        isBackground: true,
        problemMatcher: { background: { endsPattern: '^READY$' } }
      },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['watch'] }
    ], {
      'watch.js': [
        "console.log('starting')",
        "setTimeout(() => console.log('READY'), 120)",
        'setInterval(() => {}, 1000)',
        ''
      ].join('\n'),
      'root.js': append('root.txt', 'root-ran\n')
    })
    const completion = await service.runToCompletion('vscode:root')
    expect(completion.run.state).toBe('passed')
    expect(read(root, 'root.txt')).toBe('root-ran\n')
    expect(events.some((event) => event.type === 'run' && event.run.taskId === 'vscode:watch' && event.run.state === 'stopped')).toBe(true)
    expect(events.some((event) => event.type === 'run' && event.run.taskId === 'vscode:watch' && event.run.state === 'running')).toBe(true)
  })

  it('keeps a directly requested background task alive until the user stops it', async () => {
    const { service, events } = fixture([
      {
        label: 'watch',
        type: 'process',
        command: 'node',
        args: ['watch.js'],
        isBackground: true,
        problemMatcher: { background: { endsPattern: 'READY' } }
      }
    ], {
      'watch.js': "console.log('READY'); setInterval(() => {}, 1000)\n"
    })
    const run = await service.run('vscode:watch')
    expect(run.state).toBe('running')
    await new Promise((resolve) => setTimeout(resolve, 350))
    const state = await service.detect()
    expect(state.runs.find((entry) => entry.id === run.id)?.state).toBe('running')
    service.stop(run.id)
    await waitFor(() => events.some((event) => event.type === 'run' && event.run.id === run.id && event.run.state === 'stopped'))
    expect(service.effectiveBudget().active).toBe(0)
  })

  it('blocks dependents when a background task dies before readiness', async () => {
    const { service, root } = fixture([
      {
        label: 'watch',
        type: 'process',
        command: 'node',
        args: ['watch.js'],
        isBackground: true,
        problemMatcher: { background: { endsPattern: 'READY' } }
      },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['watch'] }
    ], {
      'watch.js': "console.log('starting'); process.exit(2)\n",
      'root.js': append('root.txt', 'should-not-run\n')
    })
    expect(await errorCode(service.runToCompletion('vscode:root'))).toBe('E-TASK-BACKGROUND-NOT-READY')
    expect(read(root, 'root.txt')).toBe('')
  })

  it('requires explicit approval for a shell task, then executes it through the platform shell', async () => {
    const { service, root, events } = fixture([
      { label: 'shell', type: 'shell', command: 'node shell.js' }
    ], {
      'shell.js': append('shell.txt', 'approved\n')
    })
    expect(await errorCode(service.run('vscode:shell'))).toBe('E-TASK-SHELL-APPROVAL')
    expect(events.filter((event) => event.type === 'run')).toEqual([])
    expect(read(root, 'shell.txt')).toBe('')
    const run = await service.run('vscode:shell', { allowShell: true })
    await waitFor(() => events.some((event) => event.type === 'run' && event.run.id === run.id && event.run.state !== 'running'))
    expect(read(root, 'shell.txt')).toBe('approved\n')
  })

  it('parses a supported problem matcher into real diagnostics and clears them on the next run', async () => {
    const { service, root } = fixture([
      { label: 'typecheck', type: 'process', command: 'node', args: ['check.js'], problemMatcher: '$tsc' }
    ], {
      'src/a.ts': 'const x: number = 1\n',
      'check.js': [
        "console.log('src/a.ts(3,5): error TS2322: Type string is not assignable to type number.')",
        "console.log('src/a.ts(4,2): warning TS9999: a warning')",
        'process.exit(1)',
        ''
      ].join('\n')
    })
    await service.runToCompletion('vscode:typecheck')
    const state = await service.detect()
    expect(state.diagnostics).toEqual([
      { taskId: 'vscode:typecheck', path: 'src/a.ts', line: 3, column: 5, severity: 'error', message: 'Type string is not assignable to type number.' },
      { taskId: 'vscode:typecheck', path: 'src/a.ts', line: 4, column: 2, severity: 'warning', message: 'a warning' }
    ])
    // A second clean run replaces (does not append to) the task's diagnostics.
    writeFileSync(join(root, 'check.js'), "console.log('clean')\n", 'utf8')
    await service.runToCompletion('vscode:typecheck')
    expect((await service.detect()).diagnostics).toEqual([])
  })

  it('repeated graph runs keep the run list bounded and release every child slot', async () => {
    const { service } = fixture([
      { label: 'dep', type: 'process', command: 'node', args: ['dep.js'] },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['dep'] }
    ], {
      'dep.js': append('dep.txt', 'dep\n'),
      'root.js': append('root.txt', 'root\n')
    })
    for (let index = 0; index < 6; index += 1) {
      const completion = await service.runToCompletion('vscode:root')
      expect(completion.run.state).toBe('passed')
    }
    const state = await service.detect()
    expect(state.runs.length).toBeLessThanOrEqual(24)
    expect(service.effectiveBudget().active).toBe(0)
    expect(state.runs.filter((run) => run.state === 'running')).toEqual([])
  })

  it('propagates cancellation and never starts the dependent task', async () => {
    const { service, root } = fixture([
      { label: 'slow', type: 'process', command: 'node', args: ['slow.js'] },
      { label: 'root', type: 'process', command: 'node', args: ['root.js'], dependsOn: ['slow'] }
    ], {
      'slow.js': 'setTimeout(() => {}, 10000)\n',
      'root.js': append('root.txt', 'should-not-run\n')
    })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 150)
    const code = await errorCode(service.runToCompletion('vscode:root', controller.signal))
    expect(code).toBe('E-TASK-ABORTED')
    expect(read(root, 'root.txt')).toBe('')
  })
})

describe('parseTaskDiagnostics', () => {
  it('confines paths and ignores unsupported matcher output', () => {
    expect(parseTaskDiagnostics('C:/elsewhere/a.ts(1,2): error TS1: nope', 'tsc', 'vscode:x', 'C:/work')).toEqual([])
    expect(parseTaskDiagnostics('a.ts:1:2: error: bad\n', 'gcc', 'vscode:x', 'C:/work')).toEqual([
      { taskId: 'vscode:x', path: 'a.ts', line: 1, column: 2, severity: 'error', message: 'bad' }
    ])
    const output = '2>src/main.cpp(8,11): error C2065: missing [C:/work/deep/shop/App.vcxproj]'
    expect(parseTaskDiagnostics(output + '\n' + output, 'gcc', 'msbuild:a:Debug', 'C:/work')).toEqual([
      {taskId:'msbuild:a:Debug',path:'deep/shop/src/main.cpp',severity:'error',line:8,column:11,message:'C2065: missing'}
    ])
    expect(parseTaskDiagnostics('src/a.cs(1): error CS1001: bad [../App.csproj]', 'gcc', 'dotnet:build', 'C:/work')).toEqual([])
    const tempWarning = 'C:/SDK/Cpp.targets(548,5): warning MSB8029: Temporary directory [C:/work/deep/shop/App.vcxproj]'
    expect(parseTaskDiagnostics(tempWarning, 'gcc', 'msbuild:a:Debug', 'C:/work')).toEqual([
      expect.objectContaining({path:'deep/shop/App.vcxproj',severity:'warning',message:expect.stringContaining('clean and rebuild')})
    ])
    expect(parseTaskDiagnostics(tempWarning.replace('C:/work/', 'C:/outside/'), 'gcc', 'msbuild:a:Debug', 'C:/work')).toEqual([])
    const nuget = 'Desk.csproj : error NU1004: package inputs changed'
    expect(parseTaskDiagnostics(nuget, 'gcc', 'nuget:locked:a', 'C:/work', 'C:/work/Orders')).toEqual([
      expect.objectContaining({path:'Orders/Desk.csproj', severity:'error', message:expect.stringMatching(/NU1004: .*packages\.lock\.json/u)})
    ])
    expect(parseTaskDiagnostics('../' + nuget, 'gcc', 'dotnet:restore', 'C:/work')).toEqual([])
    expect(parseTaskDiagnostics('anything', null, 'vscode:x', 'C:/work')).toEqual([])
  })
})
