/**
 * Bounded, argv-only process execution for Android tooling.
 *
 * `adb` is a normal .exe, but the SDK's `sdkmanager`/`avdmanager` on Windows are
 * `.bat` wrappers that CreateProcess cannot start directly. This runs those
 * through cmd.exe with a command line built ONLY from strict-validated arguments
 * (no spaces, quotes, redirection or expansion characters), so no user text can
 * become shell syntax. Every run has a timeout, bounded output and a tree kill.
 */

import { spawn, type ChildProcess } from 'node:child_process'
import { isAbsolute, join } from 'node:path'
import { terminateProcessTree } from './process-utils'
import { windowsTaskJobPath } from './windows-task-job'

export interface ToolRunResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
}

export type ToolRunner = (file: string, args: readonly string[], timeoutMs: number) => Promise<ToolRunResult>
/** A runner that also accepts a composed environment for one launch. */
export type EnvToolRunner = (
  file: string,
  args: readonly string[],
  timeoutMs: number,
  environment: NodeJS.ProcessEnv
) => Promise<ToolRunResult>
export const envToolRunner = (getEnv: () => Record<string, string> | undefined): EnvToolRunner =>
  async (file, args, timeoutMs, environment) => await spawnTool(file, args, timeoutMs, environment ?? getEnv() ?? process.env)

export class AndroidToolError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'AndroidToolError'
    this.code = code
  }
}

/** sdkmanager and avdmanager use findstr in their Windows Java version check.
 * Never restore the host or workspace PATH to make those batch files work. */
export function androidCommandLineEnvironment(environment: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  if (process.platform !== 'win32') return environment
  const root = process.env.SystemRoot || 'C:\\Windows'
  const java = environment.JAVA_HOME
  if ([root, java].some(path => path && (!isAbsolute(path) || path.includes(';')))) {
    throw new AndroidToolError('E-ANDROID-ENVIRONMENT', 'The Windows and JDK directories must be absolute, single paths.')
  }
  const system32 = join(root, 'System32')
  const env = { ...environment }
  // Windows treats environment names case-insensitively, including Path/PATH.
  for (const key of Object.keys(env)) {
    if (/^(?:PATH|PATHEXT|SystemRoot|WINDIR|ComSpec|SKIP_JDK_VERSION_CHECK|JAVA_TOOL_OPTIONS|JDK_JAVA_OPTIONS|_JAVA_OPTIONS|CLASSPATH|JAVA_OPTS|SDKMANAGER_OPTS|AVDMANAGER_OPTS)$/iu.test(key)) delete env[key]
  }
  return {
    ...env, SystemRoot: root, WINDIR: root, ComSpec: join(system32, 'cmd.exe'),
    NoDefaultCurrentDirectoryInExePath: '1',
    PATH: java ? [system32, join(java, 'bin')].join(';') : system32
  }
}

const OUTPUT_CAP = 512 * 1024
/** A token that cannot change cmd.exe parsing: no quotes or metacharacters. */
const SAFE_CMD_ARG = /^[\p{L}\p{N} _@+=:,.;/\\-]+$/u
/** Quoted batch tokens may include Unicode/spaces, but not shell expansion. */
const SAFE_CMD_PATH = /^[\p{L}\p{N} _@+=:,./\\()\-]+$/u
const BATCH_EXTENSION = /\.(bat|cmd)$/iu

export const needsCmdShim = (file: string): boolean =>
  process.platform === 'win32' && BATCH_EXTENSION.test(file)

export interface SpawnCommandSpec {
  readonly command: string
  readonly args: readonly string[]
  readonly verbatim: boolean
}

/**
 * The exact OS command for a tool: no shell unless it is a Windows batch
 * wrapper, in which case a strict-validated, quoted command line goes to cmd.exe.
 * Shared by the text runner, the binary screenshot capture and the emulator spawn.
 */
export function commandSpec(file: string, args: readonly string[]): SpawnCommandSpec {
  if (!needsCmdShim(file)) return { command: file, args: [...args], verbatim: false }
  if (!SAFE_CMD_PATH.test(file)) {
    throw new AndroidToolError('E-ANDROID-UNSAFE-ARG', 'The batch tool path contains characters that cannot be passed safely.')
  }
  for (const arg of args) {
    if (!SAFE_CMD_ARG.test(arg)) {
      throw new AndroidToolError('E-ANDROID-UNSAFE-ARG', `"${arg}" cannot be passed safely to a Windows batch tool.`)
    }
  }
  // cmd /s /c requires the whole command wrapped in one extra pair of quotes:
  //   cmd /d /s /c ""C:\path with space\tool.bat" "--install" "platforms;android-35""
  // Package ids contain ';', so each argument is quoted (the documented
  // sdkmanager form); the charset check guarantees no quote/metacharacter can
  // break out of that quoting.
  const quotedArgs = args.map((arg) => ` "${arg}"`).join('')
  return {
    command: process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe',
    args: ['/d', '/s', '/c', `""${file}"${quotedArgs}"`],
    verbatim: true
  }
}

/**
 * Run a tool with NO shell unless it is a Windows batch wrapper, in which case a
 * strict-validated command line is given to cmd.exe.
 */
export async function spawnTool(
  file: string,
  args: readonly string[],
  timeoutMs: number,
  environment?: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  cwd?: string,
  /** Optional live-output sink for long installs (sdkmanager streams progress lines). */
  onOutput?: (tail: string) => void,
  ownership?: { windowsJob: boolean }
): Promise<ToolRunResult> {
  if (signal?.aborted === true) return { stdout: '', stderr: '', exitCode: null }
  const spec = commandSpec(file, args)
  const command = spec.command
  const commandArgs = [...spec.args]
  const verbatim = spec.verbatim
  const needsJob = ownership?.windowsJob === true && process.platform === 'win32'
  const job = needsJob ? windowsTaskJobPath() : null
  if (needsJob && job === null) throw new AndroidToolError('E-TOOL-PROCESS-OWNER', 'The Windows process owner is missing. Repair the SXCLAW installation before probing the compiler.')

  return await new Promise<ToolRunResult>((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    // A timeout/abort is NOT a natural exit: the close event that the kill causes
    // must not report a real exit code (that would read as "the tool failed").
    let killed = false
    let child: ChildProcess | null = null
    const onAbort = (): void => {
      killed = true
      if (child?.pid !== undefined) {
        void terminateProcessTree(child.pid).catch(() => undefined).finally(() => finish(null))
      } else {
        finish(null)
      }
    }
    const finish = (exitCode: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve({ stdout: stdout.slice(0, OUTPUT_CAP), stderr: stderr.slice(0, OUTPUT_CAP), exitCode })
    }
    const timer = setTimeout(onAbort, timeoutMs)
    timer.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      child = spawn(job ?? command, job === null ? commandArgs : [verbatim ? '--verbatim' : '--argv', command, ...commandArgs], {
        stdio: [job === null ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: job === null && verbatim,
        ...(environment === undefined ? {} : { env: environment }),
        ...(cwd === undefined ? {} : { cwd })
      })
    } catch (error) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    const push = (part: string): void => {
      if (part.length === 0) return
      if (stdout.length < OUTPUT_CAP) stdout = (stdout + part).slice(0, OUTPUT_CAP)
      if (onOutput !== undefined) onOutput(part)
    }
    child.stdout?.on('data', (chunk: Buffer) => { push(chunk.toString('utf8')) })
    child.stderr?.on('data', (chunk: Buffer) => {
      const part = chunk.toString('utf8')
      if (stderr.length < OUTPUT_CAP) stderr = (stderr + part).slice(0, OUTPUT_CAP)
      if (onOutput !== undefined) onOutput(part)
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.once('close', (code) => finish(killed ? null : code))
  })
}

/** The default runner used by main: the composed child environment when present. */
export const createAndroidToolRunner = (getEnv: () => Record<string, string> | undefined): ToolRunner =>
  async (file, args, timeoutMs) => await spawnTool(file, args, timeoutMs, getEnv() ?? process.env)

/** One-line tail of stdout+stderr for honest error messages. */
export const outputTail = (result: ToolRunResult, max = 1_200): string => {
  const text = [result.stdout.trim(), result.stderr.trim()].filter((part) => part.length > 0).join('\n')
  if (text.length === 0) return ''
  return text.length > max ? `…${text.slice(-max)}` : text
}

export interface BinaryToolResult {
  readonly bytes: Buffer
  readonly stderr: string
  readonly exitCode: number | null
  readonly truncated: boolean
}

/**
 * Binary capture for `adb exec-out screencap -p` (screenshots). Same shell rules
 * and timeout/tree-kill as the text runner; the payload is bounded, and a
 * truncated capture is reported instead of returning a corrupt image as success.
 */
export async function spawnToolBinary(
  file: string,
  args: readonly string[],
  timeoutMs: number,
  maxBytes: number,
  environment?: NodeJS.ProcessEnv,
  signal?: AbortSignal
): Promise<BinaryToolResult> {
  if (signal?.aborted === true) return { bytes: Buffer.alloc(0), stderr: '', exitCode: null, truncated: false }
  const spec = commandSpec(file, args)
  return await new Promise<BinaryToolResult>((resolve, reject) => {
    const chunks: Buffer[] = []
    let bytes = 0
    let stderr = ''
    let truncated = false
    let settled = false
    let killed = false
    let child: ChildProcess | null = null
    const finish = (exitCode: number | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ bytes: Buffer.concat(chunks), stderr: stderr.slice(0, 16_000), exitCode: killed ? null : exitCode, truncated })
    }
    const onAbort = (): void => {
      killed = true
      if (child?.pid !== undefined) void terminateProcessTree(child.pid).catch(() => undefined).finally(() => finish(null))
      else finish(null)
    }
    const timer = setTimeout(onAbort, timeoutMs)
    timer.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
    try {
      child = spawn(spec.command, [...spec.args], {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        windowsVerbatimArguments: spec.verbatim,
        ...(environment === undefined ? {} : { env: environment })
      })
    } catch (error) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(error instanceof Error ? error : new Error(String(error)))
      return
    }
    child.stdout?.on('data', (chunk: Buffer) => {
      if (truncated) return
      const remaining = maxBytes - bytes
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, Math.max(0, remaining)))
        bytes = maxBytes
        truncated = true
        killed = true
        if (child?.pid !== undefined) void terminateProcessTree(child.pid).catch(() => undefined)
        return
      }
      chunks.push(chunk)
      bytes += chunk.length
    })
    child.stderr?.on('data', (chunk: Buffer) => { if (stderr.length < 16_000) stderr += chunk.toString('utf8') })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.once('close', (code) => finish(code))
  })
}
