/**
 * Code terminal service (PRDIDE PHASE 5, FR-CODE-033…039).
 *
 * Three rules shape this file, mirroring ide-service.ts:
 *
 *  1. **Processes are owned and reaped.** Every PTY is tracked in the pool
 *     and killed on shutdown; quitting the app cannot orphan a shell holding
 *     ports or handles.
 *
 *  2. **The terminal never inherits secrets.** The spawned environment is
 *     scrubbed of provider/API-key-shaped variables before a child sees it
 *     (FR-CODE-034), so a compromised or curious child process cannot read
 *     the user's BYOK material from `env`.
 *
 *  3. **Agent execution is never silent.** `exec` classifies every command
 *     against the shared risk table; 'caution' and 'danger' verdicts are
 *     refused unless the caller presented user consent. The command the user
 *     saw is the command that ran — verbatim, no rewriting.
 */

import { guestExec } from './remote-runtime'
import { sshIdentityArgs } from './ssh-session-identity'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { delimiter, join } from 'node:path'
import type nodePtyModule from 'node-pty'

// node-pty is CJS with a native binding; createRequire keeps it externalised
// by electron-vite and loadable from ESM main regardless of bundler quirks.
// In a packaged build it is loaded from app.asar.unpacked (electron-builder.yml
// asarUnpack), so its conpty.dll, OpenConsole.exe and conout worker script all
// resolve to real files; the OS cannot load or execute any of them from inside
// app.asar. Outside a package the resolved path has no app.asar segment and
// this is a plain require('node-pty').
const requireFromHere = createRequire(import.meta.url)
const nodePtyEntry = requireFromHere.resolve('node-pty')
const unpackedNodePtyEntry = nodePtyEntry.replace(/\bapp\.asar([\\/])/u, 'app.asar.unpacked$1')
const nodePty = requireFromHere(
  unpackedNodePtyEntry !== nodePtyEntry && existsSync(unpackedNodePtyEntry) ? unpackedNodePtyEntry : 'node-pty'
) as typeof nodePtyModule

import { resolveWorkspacePath, WorkspacePathError } from '@openassist/tools'
import {
  classifyTerminalCommand,
  type CodeTermCreateInput,
  type CodeTermEvent,
  type CodeTermExecInput,
  type CodeTermExecResult,
  type CodeTermResizeInput,
  type CodeTermSession,
  type CodeTermShell,
  type CodeTermShellId,
  type CodeTermState,
  type CodeTermWriteInput
} from '@openassist/shared-contracts'

// node:child_process is used by exec(); node-pty owns the interactive pool.
import { spawn } from 'node:child_process'

export class CodeTerminalError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'CodeTerminalError'
    this.code = code
  }
}

export interface CodeTerminalServiceOptions {
  readonly isTrusted?: () => boolean
  readonly knownHosts?: string
  readonly getWorkspaceRoot: () => string | null
  readonly onEvent: (event: CodeTermEvent) => void
  /** Overridable in tests; defaults to process.env. */
  readonly baseEnv?: NodeJS.ProcessEnv
  /**
   * The composed environment for the current workspace, from the Environment Service
   * (E2's main rule: every process SXCLAW starts goes through the Env Composer).
   *
   * The terminal and the managed runner must see the SAME `node`, so this returns the
   * one shared plan rather than anything the terminal builds itself. When it is not
   * supplied — a unit test, or a build with no Environment Service — the service falls
   * back to sanitising `baseEnv`, which is the behaviour that existed before the
   * composer was wired in.
   */
   readonly getChildEnv?: () => Record<string, string> | undefined
}

import { sanitiseEnv, terminateProcessTree } from './process-utils'
import { windowsTaskJobPath } from './windows-task-job'

const MAX_SESSIONS = 24
const EXEC_STDOUT_CAP = 200_000
const EXEC_STDERR_CAP = 100_000
const DATA_CHUNK_CAP = 64_000

interface SessionInternal {
  readonly root: string
  readonly requiresTrust: boolean
  session: CodeTermSession
  pty: nodePtyModule.IPty
}

const findOnPath = (binaryName: string, env: NodeJS.ProcessEnv): string | null => {
  const pathValue = env.PATH ?? env.Path ?? ''
  for (const directory of pathValue.split(delimiter)) {
    if (directory.length === 0) continue
    const candidate = join(directory, binaryName)
    if (existsSync(candidate)) return candidate
  }
  return null
}

const windowsSystem32 = (name: string): string | null => {
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  const candidate = join(root, 'System32', name)
  return existsSync(candidate) ? candidate : null
}

/** Windows-first shell detection; every shell reports its real availability. */
function detectShells(env: NodeJS.ProcessEnv): readonly CodeTermShell[] {
  if (process.platform !== 'win32') {
    const shell = env.SHELL ?? '/bin/bash'
    return [{
      id: 'cmd' as const,
      label: 'System shell',
      executable: shell,
      available: existsSync(shell),
      note: existsSync(shell) ? null : 'No system shell found'
    }]
  }
  const pwsh = findOnPath('pwsh.exe', env)
  const powershell = windowsSystem32('WindowsPowerShell\\v1.0\\powershell.exe') ?? findOnPath('powershell.exe', env)
  const cmd = windowsSystem32('cmd.exe')
  const programFiles = env['ProgramFiles'] ?? 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)'
  const localAppData = env.LOCALAPPDATA ?? ''
  const gitBashCandidates = [
    join(programFiles, 'Git', 'bin', 'bash.exe'),
    join(programFilesX86, 'Git', 'bin', 'bash.exe'),
    join(localAppData, 'Programs', 'Git', 'bin', 'bash.exe')
  ]
  const gitBash = gitBashCandidates.find((candidate) => existsSync(candidate)) ?? null
  const wsl = windowsSystem32('wsl.exe')
  return [
    { id: 'pwsh', label: 'PowerShell 7', executable: pwsh ?? 'pwsh.exe', available: pwsh !== null, note: pwsh === null ? 'Install PowerShell 7 to use this shell' : null },
    { id: 'powershell', label: 'Windows PowerShell', executable: powershell ?? 'powershell.exe', available: powershell !== null, note: null },
    { id: 'cmd', label: 'Command Prompt', executable: cmd ?? 'cmd.exe', available: cmd !== null, note: null },
    { id: 'gitbash', label: 'Git Bash', executable: gitBash ?? 'bash.exe', available: gitBash !== null, note: gitBash === null ? 'Git for Windows was not found in the usual locations' : null },
    { id: 'wsl', label: 'WSL', executable: wsl ?? 'wsl.exe', available: wsl !== null, note: wsl === null ? 'WSL is not installed' : null }
  ]
}

const DEFAULT_SHELL_ARGS: Readonly<Record<CodeTermShellId, readonly string[]>> = {
  pwsh: ['-NoLogo'],
  powershell: ['-NoLogo'],
  cmd: [],
  gitbash: ['--login', '-i'],
  wsl: []
}

export class CodeTerminalService {
  readonly #options: CodeTerminalServiceOptions
  readonly #sessions = new Map<string, SessionInternal>()
  // kill/restart removes the visible row immediately, but ConPTY closes its
  // pipes and native exit callback asynchronously. Keep that ownership separate.
  readonly #ptyExits = new Map<string, Promise<void>>()
  // Headless exec children are separate from PTY sessions, but they still own
  // a workspace handle until their whole process tree has exited. Track them
  // so shutdown and timeout cleanup cannot leave a shell behind on Windows.
  readonly #execExits = new Map<Promise<void>, () => void>()
  #closing = false

  constructor(options: CodeTerminalServiceOptions) {
    this.#options = options
  }

  /**
   * The environment a terminal process runs with.
   *
   * With the Environment Service wired in, this is the ONE composed plan (E2's main
   * rule) — so the terminal and the managed runner cannot end up on different Node
   * versions. Without it, this is `sanitiseEnv(baseEnv)`: the same credential rule,
   * applied to the inherited environment, which is exactly what this service did
   * before the composer existed.
   */
  #childEnv(): Record<string, string> {
    const composed = this.#options.getChildEnv?.()
    if (composed !== undefined) return sanitiseEnv(composed)
    return sanitiseEnv(this.#options.baseEnv ?? process.env)
  }

  getState(): CodeTermState {
    const sessions = [...this.#sessions.values()].map((entry) => entry.session)
    // Detected against the SAME environment the terminal will spawn with, so the UI
    // cannot offer a shell that is only present on a PATH the terminal will not get.
    const shells = detectShells(this.#childEnv())
    const defaultShellId = shells.find((shell) => shell.id === 'pwsh' && shell.available)?.id
      ?? shells.find((shell) => shell.id === 'powershell' && shell.available)?.id
      ?? shells.find((shell) => shell.available)?.id
      ?? null
    return { mode: 'pty', defaultShellId, shells: [...shells], sessions }
  }

  #confineCwd(cwd: string): string {
    const root = this.#options.getWorkspaceRoot()
    if (root === null) {
      throw new CodeTerminalError('E-TERM-NO-WORKSPACE', 'Open a workspace folder before starting a terminal.')
    }
    try {
      return resolveWorkspacePath(root, cwd)
    } catch (error) {
      if (error instanceof WorkspacePathError) {
        throw new CodeTerminalError(
          error.code === 'OUTSIDE_WORKSPACE' ? 'E-TERM-OUTSIDE' : 'E-TERM-INVALID-CWD',
          error.message
        )
      }
      throw error
    }
  }

  create(input: CodeTermCreateInput, createdBy: 'user' | 'agent' = 'user'): CodeTermSession {
    if (this.#closing) throw new CodeTerminalError('E-TERM-CLOSED', 'The terminal service is shutting down.')
    if (this.#sessions.size >= MAX_SESSIONS) {
      throw new CodeTerminalError('E-TERM-POOL-FULL', `The terminal pool is full (${MAX_SESSIONS} sessions). Kill one first.`)
    }
    const state = this.getState()
    const shell = state.shells.find((candidate) => candidate.id === (input.shellId ?? state.defaultShellId))
    if (shell === undefined) {
      throw new CodeTerminalError('E-TERM-NO-SHELL', 'No usable shell was found on this machine.')
    }
    if (!shell.available) {
      throw new CodeTerminalError('E-TERM-SHELL-MISSING', `${shell.label} is not available: ${shell.note ?? 'not installed'}.`)
    }
    const remote = input.remote
    const trusted = this.#options.isTrusted?.() === true
    if (createdBy === 'agent' && !trusted) {
      throw new CodeTerminalError('E-TERM-TRUST', 'Trust this project before starting an agent terminal.')
    }
    if (remote && (createdBy !== 'user' || !this.#options.isTrusted?.())) {
      throw new CodeTerminalError('E-TERM-TRUST', 'Open and trust the project before connecting to a remote terminal.')
    }
    const cwd = this.#confineCwd(input.cwd)
    const root = this.#options.getWorkspaceRoot()
    if (root === null) throw new CodeTerminalError('E-TERM-NO-WORKSPACE', 'Open a workspace first.')
    let executable = shell.executable
    let args = [...(DEFAULT_SHELL_ARGS[shell.id] ?? [])]
    if (remote?.kind==='docker' || remote?.kind==='podman') {
      const spec=guestExec(remote,['/bin/sh'],true)
      executable=spec.client
      args=spec.args
    } else if (remote) {
      const name = remote.kind + (process.platform === 'win32' ? '.exe' : '')
      const ssh = remote.kind === 'ssh' || remote.kind === 'sftp'
      const client = remote.kind === 'wsl'
        ? (process.platform === 'win32' ? windowsSystem32('wsl.exe') : null)
        : (ssh && process.platform === 'win32' ? windowsSystem32('OpenSSH/' + name) : null)
          ?? findOnPath(name, process.env)
      if (!client) throw new CodeTerminalError('E-TERM-SHELL-MISSING', 'Install ' + (ssh ? 'OpenSSH Client' : remote.kind) + ' on this PC and reopen SXCLAW.')
      executable = client
      const forward = remote.kind === 'ssh' ? remote.forward : undefined
      args = remote.kind === 'wsl' ? ['--distribution',remote.target,'--cd','~']
        : [...sshIdentityArgs(remote), '-o', 'ForwardAgent=no', ...(forward
            ? ['-F', 'none', '-o', 'ExitOnForwardFailure=yes', '-L', '127.0.0.1:' + forward.local + ':127.0.0.1:' + forward.remote]
            : [...('chooseKey' in remote && remote.chooseKey ? ['-F','none'] : []), '-o', 'ClearAllForwardings=yes']), '-o', 'StrictHostKeyChecking=ask',
            ...(this.#options.knownHosts ? ['-o', 'UserKnownHostsFile="' + this.#options.knownHosts.replace(/\\/gu, '/') + '"'] : []),
            ...('port' in remote && remote.port ? [remote.kind === 'sftp' ? '-P' : '-p', String(remote.port)] : []), remote.target]
    }
    const id = randomUUID()
    let ptyProcess: nodePtyModule.IPty
    try {
      ptyProcess = nodePty.spawn(executable, args, {
        name: 'xterm-256color',
        cwd,
        env: this.#childEnv(),
        cols: input.cols,
        rows: input.rows,
        // DLL-based ConPTY: kills go through conpty.dll/OpenConsole.exe
        // instead of the fork-based console-list agent, which crashes in
        // console-less hosts (vitest workers, some GUI contexts). This is the
        // same mechanism VS Code uses.
        useConptyDll: true
      })
    } catch (error) {
      throw new CodeTerminalError(
        'E-TERM-SPAWN',
        `The shell could not be started: ${error instanceof Error ? error.message : String(error)}`
      )
    }
    ptyProcess.onData((chunk) => {
      // Chunks are pushed, never polled; oversized bursts split to the
      // contract cap so one flood cannot stall the IPC channel.
      for (let offset = 0; offset < chunk.length; offset += DATA_CHUNK_CAP) {
        this.#options.onEvent({ type: 'data', sessionId: id, chunk: chunk.slice(offset, offset + DATA_CHUNK_CAP) })
      }
    })
    let resolveExit!: () => void
    const exited = new Promise<void>((resolve) => { resolveExit = resolve })
    this.#ptyExits.set(id, exited)
    ptyProcess.onExit(({ exitCode }) => {
      this.#ptyExits.delete(id)
      resolveExit()
      const entry = this.#sessions.get(id)
      if (entry !== undefined) {
        entry.session = { ...entry.session, state: 'exited', exitCode }
        this.#options.onEvent({ type: 'exit', sessionId: id, exitCode })
        this.#options.onEvent({ type: 'session', session: entry.session })
      }
    })
    const started: CodeTermSession = {
      id,
      shellId: shell.id,
      ...(remote ? {remote} : {}),
      title: remote ? (remote.kind.toUpperCase() + ' · ' + remote.target + ('port' in remote && remote.port ? ':' + remote.port : '') +
        (remote.kind === 'ssh' && remote.forward ? ' → localhost:' + remote.forward.local : '')).slice(0,120) : input.title ?? shell.label,
      cwd: input.cwd,
      state: 'running',
      exitCode: null,
      createdBy,
      createdAt: Date.now()
    }
    this.#sessions.set(id, { session: started, pty: ptyProcess, root, requiresTrust: trusted || !!remote })
    this.#options.onEvent({ type: 'session', session: started })
    return started
  }

  #requireSession(sessionId: string): SessionInternal {
    const entry = this.#sessions.get(sessionId)
    if (entry === undefined) {
      throw new CodeTerminalError('E-TERM-NOT-FOUND', 'No terminal session with that id exists.')
    }
    return entry
  }

  #checkSessionAccess(entry: SessionInternal): void {
    if (this.#options.getWorkspaceRoot() !== entry.root || (entry.requiresTrust && !this.#options.isTrusted?.())) {
      throw new CodeTerminalError('E-TERM-TRUST', 'The workspace or trust has changed. Open a new terminal in the current project.')
    }
  }

  write(input: CodeTermWriteInput): void {
    const entry = this.#requireSession(input.sessionId)
    if (entry.session.state === 'exited') {
      throw new CodeTerminalError('E-TERM-EXITED', 'The session has exited; restart it instead.')
    }
    this.#checkSessionAccess(entry)
    entry.pty.write(input.data)
  }

  resize(input: CodeTermResizeInput): void {
    const entry = this.#requireSession(input.sessionId)
    if (entry.session.state === 'exited') return
    entry.pty.resize(input.cols, input.rows)
  }

  kill(sessionId: string): void {
    const entry = this.#sessions.get(sessionId)
    if (entry === undefined) return
    try {
      entry.pty.kill()
    } catch {
      // Already dead — the exit bookkeeping below is idempotent.
    }
    if (entry.session.state !== 'exited') {
      entry.session = { ...entry.session, state: 'exited', exitCode: entry.session.exitCode ?? -1 }
      this.#options.onEvent({ type: 'exit', sessionId, exitCode: entry.session.exitCode })
      this.#options.onEvent({ type: 'session', session: entry.session })
    }
    this.#sessions.delete(sessionId)
  }

  /** A restart is a NEW session (new id) replacing the old one, honestly. */
  restart(sessionId: string): CodeTermSession {
    const old = this.#sessions.get(sessionId)
    if (old === undefined) {
      throw new CodeTerminalError('E-TERM-NOT-FOUND', 'No terminal session with that id exists.')
    }
    this.#checkSessionAccess(old)
    const { shellId, cwd, title, createdBy, remote } = old.session
    this.kill(sessionId)
    return this.create({ shellId, cwd, title, ...(remote ? {remote} : {}), cols: 100, rows: 28 }, createdBy)
  }


  /**
   * Agent-facing headless execution (FR-CODE-037/038). Runs the command via
   * the default shell as ONE argv payload (never concatenated by us),
   * captures bounded stdout/stderr, and reports timeout truthfully.
   *
   * Risk gating: 'caution' and 'danger' classifications are refused unless
   * `confirmRisk` is true — a flag only the renderer sets after showing the
   * user the exact command (same trust shape as the approval gateway).
   */
  async exec(input: CodeTermExecInput & { confirmRisk?: boolean | undefined }): Promise<CodeTermExecResult> {
    if (this.#closing) throw new CodeTerminalError('E-TERM-CLOSED', 'The terminal service is shutting down.')
    const risk = classifyTerminalCommand(input.command)
    if ((risk.level === 'danger' || risk.level === 'caution') && input.confirmRisk !== true) {
      throw new CodeTerminalError(
        risk.level === 'danger' ? 'E-TERM-DANGER-CONFIRM' : 'E-TERM-CAUTION-CONFIRM',
        `This command was classified as ${risk.level} (${risk.matchedReason ?? 'no pattern matched'}) and needs explicit user consent.`
      )
    }
    const cwd = this.#confineCwd(input.cwd)
    const state = this.getState()
    const shell = state.shells.find((candidate) => candidate.id === state.defaultShellId)
    if (shell === undefined || !shell.available) {
      throw new CodeTerminalError('E-TERM-NO-SHELL', 'No usable shell was found on this machine.')
    }
    const owner = windowsTaskJobPath()
    if (process.platform === 'win32' && !owner) {
      throw new CodeTerminalError('E-TERM-SPAWN', 'The Windows task helper is missing. Repair the SXCLAW installation and retry.')
    }
    const args = process.platform !== 'win32' ? ['-c', input.command] : shell.id === 'cmd'
      ? ['/d', '/s', '/c', input.command]
      : ['-NoProfile', '-NonInteractive', '-Command', input.command]
    const startedAt = Date.now()
    return await new Promise<CodeTermExecResult>((resolve, reject) => {
      let child
      try {
        child = spawn(owner ?? shell.executable, owner ? ['--argv', shell.executable, ...args] : args, {
          cwd,
          env: this.#childEnv(),
          detached: !owner,
          stdio: [owner ? 'pipe' : 'ignore', 'pipe', 'pipe'],
          windowsHide: true
        })
      } catch (error) {
        reject(new CodeTerminalError('E-TERM-SPAWN', error instanceof Error ? error.message : String(error)))
        return
      }
      let resolveExit!: () => void
      const exited = new Promise<void>((done) => { resolveExit = done })
      let stdout = ''
      let stderr = ''
      let truncated = false
      let timedOut = false
      let settled = false
      let stopping = false
      const stop = (): void => {
        if (settled || stopping) return
        stopping = true
        clearTimeout(timer)
        // EOF cancels only the job we own. A PID can be reused after exit.
        if (owner) child.stdin?.end()
        else if (child.pid !== undefined) void terminateProcessTree(child.pid).catch(() => {
          if (!settled) child.kill()
        })
      }
      const timer = setTimeout(() => { timedOut = true; stop() }, input.timeoutMs)
      timer.unref?.()
      this.#execExits.set(exited, stop)
      child.stdin?.on('error', () => {
        if (stopping && !settled) child.kill()
      })
      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < EXEC_STDOUT_CAP) stdout += chunk.toString('utf8')
        else truncated = true
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < EXEC_STDERR_CAP) stderr += chunk.toString('utf8')
        else truncated = true
      })
      child.on('error', (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        reject(new CodeTerminalError('E-TERM-SPAWN', error.message))
      })
      child.on('close', (code) => {
        this.#execExits.delete(exited)
        resolveExit()
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve({
          exitCode: code,
          stdout: stdout.slice(0, EXEC_STDOUT_CAP),
          stderr: stderr.slice(0, EXEC_STDERR_CAP),
          durationMs: Date.now() - startedAt,
          timedOut,
          truncated
        })
      })
    })
  }

  /** Wait for native exits, including PTYs already removed by kill/restart. */
  async shutdown(): Promise<void> {
    this.#closing = true
    for (const stop of this.#execExits.values()) stop()
    for (const sessionId of [...this.#sessions.keys()]) {
      this.kill(sessionId)
    }
    await Promise.all([...this.#ptyExits.values(), ...this.#execExits.keys()])
  }
}

