import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { DapClient } from '@openassist/computer-use'
import { spawnTool } from './android-process'
import { startJvmDebugAdapter } from './jvm-debug-adapter'
import { stdioDapTransport } from './stdio-dap'

const home = process.env.SXCLAW_JVM_FIXTURE_JDK
const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })

it.skipIf(!home)('real Java debug session through IdeService without launch.json', async () => {
  const { IdeService } = await import('./ide-service')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-jdi-ide-')); roots.push(root)
  await writeFile(join(root, 'Main.java'), ['public class Main {', '  public static void main(String[] args) {', '    int answer = 42;', '    System.out.println(answer);', '  }', '}', ''].join('\n'))
  const env = { JAVA_HOME: home!, PATH: join(home!, 'bin'), SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
  const service = new IdeService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted', getChildEnv: () => env, onEvent: () => {} })
  try {
    const session = await service.launchDap({ adapterId: 'jvm-jdi', program: 'Main.java', args: [], stopOnEntry: false, breakpoints: [{ path: 'Main.java', items: [{ line: 4, condition: null, logMessage: null }] }] }, { languageId: 'java', strictAdapterId: true })
    expect(session.state).toBe('stopped')
    expect(session.stackFrames[0]).toMatchObject({ line: 4, name: 'Main.main' })
    expect(session.variables).toContainEqual(expect.objectContaining({ name: 'answer', value: '42' }))
    expect(session.capabilities.evaluate).toBe(false)
  } finally { await service.shutdown() }
}, 60_000)

it.skipIf(!home)('real JDI: Java breakpoint, stack, locals, stepping and completion using an explicitly selected JDK', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-jdi-real-')); roots.push(root)
  const source = join(root, 'Main.java')
  await writeFile(source, ['public class Main {', '  public static void main(String[] args) {', '    int answer = 42; int[] prices = new int[50001]; prices[50000] = answer;', '    System.out.println(answer);', '    answer++;', '    System.out.println(answer);', '  }', '}', ''].join('\n'))
  const classes = join(root, 'classes'); await mkdir(classes)
  const env = { JAVA_HOME: home!, PATH: join(home!, 'bin'), SystemRoot: process.env.SystemRoot ?? 'C:\\Windows' }
  const compiled = await spawnTool(join(home!, 'bin', process.platform === 'win32' ? 'javac.exe' : 'javac'), ['-g', '-proc:none', '-d', classes, source], 30_000, env, undefined, root)
  expect(compiled.exitCode).toBe(0)
  const adapter = await startJvmDebugAdapter(env, root)
  const stderr: string[] = []
  adapter.child.stderr?.on('data', chunk => stderr.push(String(chunk)))
  const client = new DapClient(stdioDapTransport(adapter.child))
  const output: string[] = []
  client.onEvent((event, body) => { if (event === 'output') output.push(String((body as { output?: string }).output ?? '')) })
  try {
    const caps = await client.initialize('jvm-jdi')
    expect(caps.supportsConfigurationDoneRequest).toBe(true)
    await client.launch({ mainClass: 'Main', classPaths: [classes], sourcePaths: [root] })
    await client.waitForInitialized(20_000)
    const breakpoints = await client.setBreakpoints(source, [{ line: 4 }])
    expect(breakpoints).toHaveLength(1)
    const stopped = client.waitForStop()
    await client.configurationDoneOrThrow()
    const stop = await stopped
    expect(stop.reason).toBe('breakpoint')
    expect(stop.threadId).not.toBeNull()
    const frames = await client.stackTrace(stop.threadId!)
    expect(frames[0]).toMatchObject({ line: 4, name: 'Main.main' })
    const scopes = await client.scopes(frames[0]!.id)
    const variables = await client.variables(scopes[0]!.variablesReference)
    expect(variables).toContainEqual(expect.objectContaining({ name: 'answer', value: '42' }))
    await client.stackTrace(stop.threadId!)
    const array = variables.find(v => v.name === 'prices')!
    const groups = await client.variables(array.variablesReference)
    expect(groups.length).toBeLessThanOrEqual(100)
    const subgroups = await client.variables(groups.at(-1)!.variablesReference)
    const tail = await client.variables(subgroups.at(-1)!.variablesReference)
    expect(tail).toContainEqual(expect.objectContaining({ name:'[50000]',value:'42' }))
    expect(await client.variables(scopes[0]!.variablesReference)).toContainEqual(expect.objectContaining({name:'answer',value:'42'}))
    const next = client.waitForStop()
    await client.stepOver(stop.threadId!)
    expect((await next).reason).toBe('step')
    await client.continue_(stop.threadId!)
    await new Promise(resolve => setTimeout(resolve, 300))
    expect(output.join('')).toContain('42')
    expect(stderr.join('')).toBe('')
  } finally { await client.disconnect({ terminateDebuggee: true }); await adapter.cleanup() }
}, 60_000)
