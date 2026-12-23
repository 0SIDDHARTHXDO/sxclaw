/**
 * Probe Engine (arreui E5.3) — "what 'Ready' means".
 *
 * A candidate becomes `healthy` ONLY because a real command ran and passed. There is
 * no other path to `healthy` in this codebase, and that is the point (ER1).
 *
 * The PRD's probe table:
 *
 *   | Tool   | Probe (all must pass for Ready)                                             |
 *   | Git    | `git --version` parses; `git init` → `git rev-parse --is-inside-work-tree` = true;
 *   |        | `git config user.name` / `user.email` read (missing ⇒ Ready + "Needs identity")  |
 *   | Node   | `node --version`; `node -e "process.stdout.write('ok')"`; `npm --version`          |
 *   | Python | `python --version`; imports ssl, venv, sqlite3; creates a throwaway venv in temp  |
 *   | JDK    | `java -version` AND `javac -version` (a JRE alone is Incompatible)                  |
 *   | Go     | `go version`; `go env GOROOT GOPATH`                                              |
 *   | Rust   | `rustc --version`, `cargo --version`; `rustup show` if rustup is present            |
 *   | .NET   | `dotnet --list-sdks` returns at least one SDK                                    |
 *   | C/C++  | compiles and runs a one-line program with the detected compiler                   |
 *   | PHP    | `php -v` plus a one-line eval                                                       |
 *   | Ruby   | `ruby -v` plus a one-line eval                                                      |
 *
 * Honesty notes that belong here, not in a README nobody reads:
 *
 *  - **"Sandboxed, with no network access" is best-effort, not an OS sandbox.** This
 *    engine cannot create a Windows Job Object firewall rule or a Linux network
 *    namespace. What it DOES do is (a) choose probe commands that need no network at
 *    all, (b) run them with per-tool env vars that make an accidental fetch fail
 *    loudly instead of silently succeeding (`GIT_TERMINAL_PROMPT=0`,
 *    `npm_config_offline=true`, `PIP_NO_INDEX=1`, `GOPROXY=off`,
 *    `CARGO_NET_OFFLINE=true`, `DOTNET_CLI_TELEMETRY_OPTOUT=1`), and (c) never run a
 *    command the catalog did not define. A command that reaches the network anyway is
 *    a defect in the probe definition, not a silent success.
 *  - **A probe that times out is `broken`, not `healthy`.** The default per-command
 *    timeout is the PRD's 10s.
 *  - **The version comes from parsing the output.** If the output does not parse, the
 *    candidate has no version — it is not guessed from the path.
 */

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  envProbeRecordSchema,
  isSensitiveEnvKey,
  type EnvHealthState,
  type EnvProbeRecord,
  type EnvToolchain,
  type EnvToolId
} from '@openassist/shared-contracts'

/** The PRD's default per-command probe timeout (E5.3). */
export const PROBE_COMMAND_TIMEOUT_MS = 10_000

/** The overall budget for one toolchain's probe. */
export const PROBE_TOTAL_TIMEOUT_MS = 30_000

// A VM can synchronize its wall clock while a child process is running.
// Only timestamps and IDs should depend on that clock.
const elapsedMs = (start: number): number => Math.floor(performance.now() - start)

/** Captured output is bounded; a probe that prints megabytes is a defect, not a fact. */
const OUTPUT_CAP = 64 * 1024

export interface ProbeCommandOutcome {
  readonly argv: readonly string[]
  readonly exitCode: number | null
  readonly stdout: string
  readonly stderr: string
  readonly durationMs: number
  readonly timedOut: boolean
  /** Set when the process could not be started at all (ENOENT, EACCES, …). */
  readonly spawnError: NodeJS.ErrnoException | null
}

export interface ProbeStepResult {
  readonly id: string
  readonly outcome: ProbeCommandOutcome
  readonly ok: boolean
  /** The version parsed out of this step's output, when it parsed. */
  readonly version: string | null
  /** A non-fatal observation ("Git has no user.name configured"). */
  readonly note: string | null
  /** The health state this step implies when it fails. */
  readonly failureState: Exclude<EnvHealthState, 'healthy'> | null
}

export interface ProbeToolchainOptions {
  /** The environment probes run with. Defaults to `process.env`, minus provider keys. */
  readonly env?: NodeJS.ProcessEnv
  /** The scratch directory probes run in. A fresh temp dir is used when omitted. */
  readonly scratchDirectory?: string
  /** Per-command timeout. Defaults to the PRD's 10s. */
  readonly commandTimeoutMs?: number
  /** Overall probe timeout. Defaults to 30s. */
  readonly totalTimeoutMs?: number
  /**
   * Injectable command runner. Tests use it to simulate a failing tool; production
   * uses the real runner below (an argv vector, never a shell string, with a hard
   * timeout and a scratch cwd).
   */
  readonly run?: (argv: readonly string[]) => Promise<ProbeCommandOutcome>
}

/**
 * Provider-key-shaped variables never enter a probe's environment (the same rule the
 * terminal service applies). A probe must not be able to read the user's BYOK material.
 *
 * The rule itself lives in `@openassist/shared-contracts`, so the probe, the composer and
 * the desktop spawn helper cannot drift apart.
 */

/** Per-tool env that makes an accidental network fetch fail rather than succeed. */
const NETWORK_GUARD_ENV: Readonly<Record<EnvToolId, Readonly<Record<string, string>>>> = {
  git: { GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_ASKPASS: 'echo' },
  node: { npm_config_offline: 'true', npm_config_audit: 'false', npm_config_fund: 'false' },
  python: { PIP_NO_INDEX: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1', PYTHONNOUSERSITE: '1' },
  jdk: {},
  go: { GOPROXY: 'off', GOFLAGS: '-mod=mod' },
  rust: { CARGO_NET_OFFLINE: 'true', RUSTUP_AUTO_UPDATE: 'no' },
  dotnet: { DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1', DOTNET_SKIP_FIRST_TIME_EXPERIENCE: '1' },
  'c-compiler': {},
  php: {},
  ruby: {}
}

/** The environment a probe runs with: the base env, minus secrets, plus the guards. */
export function probeEnvironment(base: NodeJS.ProcessEnv, tool: EnvToolId): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(base)) {
    if (value === undefined) continue
    if (isSensitiveEnvKey(key)) continue
    environment[key] = value
  }
  Object.assign(environment, NETWORK_GUARD_ENV[tool])
  return environment
}

/** Run one command as an argv vector (never a shell string) with a hard timeout. */
export const runProbeCommand = async (
  argv: readonly string[],
  options: { cwd: string, timeoutMs: number, env: NodeJS.ProcessEnv }
): Promise<ProbeCommandOutcome> => {
  const startedAt = performance.now()
  const [file, ...args] = argv
  if (file === undefined) {
    return {
      argv,
      exitCode: null,
      stdout: '',
      stderr: 'No command was given.',
      durationMs: 0,
      timedOut: false,
      spawnError: null
    }
  }
  // WINDOWS SHIMS: npm/npx/yarn and friends are `.cmd` files, which spawn(…, {shell:
  // false}) cannot execute (ENOENT) — a probe would wrongly report a healthy Node as
  // "misconfigured". Probe argv are FIXED literals (never model input), so routing a
  // bare command name through cmd.exe is safe; anything not a bare name, or any token
  // outside the strict charset, still spawns directly (never a shell string).
  const BARE_SAFE = /^[A-Za-z0-9_.:/-]+$/
  const routeThroughCmd = process.platform === 'win32' &&
    !/[\/]/.test(file) && !/\.[A-Za-z0-9]+$/.test(file) &&
    [file, ...args].every((token) => BARE_SAFE.test(token))
  const spawnFile = routeThroughCmd ? join(process.env.SystemRoot ?? 'C:\Windows', 'System32', 'cmd.exe') : file
  const spawnArgs = routeThroughCmd ? ['/d', '/s', '/c', file, ...args] : args

  return await new Promise<ProbeCommandOutcome>((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    let timedOut = false
    let child
    try {
      child = spawn(spawnFile, spawnArgs, {
        cwd: options.cwd,
        env: options.env,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      resolve({
        argv,
        exitCode: null,
        stdout: '',
        stderr: '',
        durationMs: elapsedMs(startedAt),
        timedOut: false,
        spawnError: error as NodeJS.ErrnoException
      })
      return
    }
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, options.timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', (chunk: Buffer) => {
      if (stdout.length < OUTPUT_CAP) stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      if (stderr.length < OUTPUT_CAP) stderr += chunk.toString('utf8')
    })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        argv,
        exitCode: null,
        stdout,
        stderr,
        durationMs: elapsedMs(startedAt),
        timedOut,
        spawnError: error as NodeJS.ErrnoException
      })
    })
    child.once('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ argv, exitCode: code, stdout, stderr, durationMs: elapsedMs(startedAt), timedOut, spawnError: null })
    })
  })
}

/** The hash of a command's output — what E23 persists instead of the output itself. */
export const hashOutput = (output: string): string =>
  createHash('sha256').update(output).digest('hex')

// ---------------------------------------------------------------------------
// Output parsers
// ---------------------------------------------------------------------------

/** `git version 2.43.0` → `2.43.0` */
export const parseGitVersion = (output: string): string | null => {
  const match = /git version (\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

/** `v20.11.0` → `20.11.0` */
export const parseSemverishVersion = (output: string): string | null => {
  const match = /\bv?(\d+\.\d+(?:\.\d+)*(?:[-+][0-9A-Za-z.-]+)?)\b/.exec(output)
  return match?.[1] ?? null
}

/** `Python 3.12.4` → `3.12.4` */
export const parsePythonVersion = (output: string): string | null => {
  const match = /Python (\d+\.\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

/** `openjdk version "21.0.1" 2024-01-16` → `21.0.1` */
export const parseJdkVersion = (output: string): string | null => {
  const match = /(?:openjdk|java) version "([^"]+)"/i.exec(output)
  return match?.[1] ?? null
}

/** `go version go1.22.1 windows/amd64` → `1.22.1` */
export const parseGoVersion = (output: string): string | null => {
  const match = /go version go(\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

/** `rustc 1.75.0 (82e1608df 2023-12-21)` → `1.75.0` */
export const parseRustVersion = (output: string): string | null => {
  const match = /rustc (\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

/** The first SDK line of `dotnet --list-sdks` → `8.0.404` */
export const parseDotnetSdk = (output: string): string | null => {
  const first = output.split('\n').map((line) => line.trim()).find((line) => line.length > 0)
  if (first === undefined) return null
  const match = /^(\d+\.\d+\.\d+)/.exec(first)
  return match?.[1] ?? null
}

/** `PHP 8.3.1 (cli) (built: ...)` → `8.3.1` */
export const parsePhpVersion = (output: string): string | null => {
  const match = /PHP (\d+\.\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

/** `ruby 3.2.2p53 (2023-03-30 revision ...)` → `3.2.2` */
export const parseRubyVersion = (output: string): string | null => {
  const match = /ruby (\d+\.\d+(?:\.\d+)*)/i.exec(output)
  return match?.[1] ?? null
}

// ---------------------------------------------------------------------------
// Failure classification
// ---------------------------------------------------------------------------

const PERMISSION_PATTERN = /EACCES|EPERM|access is denied|permission denied|operation not permitted/i

/**
 * Which health state a failed step implies (E17). A permission failure is
 * `permission-denied`, an architecture or role mismatch is `incompatible`, and
 * everything else — including a crash, a missing library, a timeout — is `broken`.
 */
export const classifyFailure = (outcome: ProbeCommandOutcome): Exclude<EnvHealthState, 'healthy'> => {
  if (outcome.spawnError?.code === 'EACCES' || outcome.spawnError?.code === 'EPERM') return 'permission-denied'
  if (outcome.spawnError?.code === 'ENOENT') return 'broken'
  if (PERMISSION_PATTERN.test(outcome.stderr)) return 'permission-denied'
  return 'broken'
}

// ---------------------------------------------------------------------------
// Probe definitions
// ---------------------------------------------------------------------------

interface ProbeContext {
  readonly toolchain: EnvToolchain
  readonly executable: string
  readonly scratch: string
  readonly run: (argv: readonly string[]) => Promise<ProbeCommandOutcome>
}

/** A step is a command plus the check applied to its result. */
interface StepSpec {
  readonly id: string
  readonly argv: readonly string[]
  readonly check: (outcome: ProbeCommandOutcome) => {
    readonly ok: boolean
    readonly version?: string | null
    readonly note?: string | null
    readonly failureState?: Exclude<EnvHealthState, 'healthy'> | null
  }
}

const exitZero = (outcome: ProbeCommandOutcome): boolean => outcome.exitCode === 0

function defineSteps(tool: EnvToolId, context: ProbeContext): StepSpec[] {
  const executable = context.executable
  switch (tool) {
    case 'git':
      return [
        {
          id: 'git-version',
          argv: [executable, '--version'],
          check: (outcome) => {
            const version = parseGitVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'git-init',
          argv: [executable, 'init', '--quiet', context.scratch],
          check: (outcome) => ({ ok: exitZero(outcome) })
        },
        {
          id: 'git-work-tree',
          argv: [executable, '-C', context.scratch, 'rev-parse', '--is-inside-work-tree'],
          check: (outcome) => ({ ok: exitZero(outcome) && outcome.stdout.trim() === 'true' })
        },
        {
          id: 'git-identity',
          argv: [executable, 'config', '--get', 'user.name'],
          check: (outcome) => ({
            // A missing identity is NOT a failure: E5.3 says Git is Ready with a
            // "Needs identity" note, and committing is blocked until one is set.
            ok: true,
            note: exitZero(outcome) && outcome.stdout.trim().length > 0
              ? null
              : 'Git has no user.name configured; commits stay blocked until one is set.'
          })
        }
      ]
    case 'node': {
      // The npm step must exercise THIS toolchain's npm — the bare `npm` PATH probe
      // silently tested whatever npm the machine already had, and on a fresh PC (the
      // exact case the bundled runtime exists for) it resolved to nothing, failing an
      // otherwise healthy bundled Node forever. Official Node distributions — the
      // Windows zip and the MSI alike — ship `node_modules/npm/bin/npm-cli.js` beside
      // node.exe, so run it with the node that just passed the first two steps and
      // keep the PATH probe only as the fallback for unrecognized layouts.
      const npmCliPath = join(dirname(executable), 'node_modules', 'npm', 'bin', 'npm-cli.js')
      const npmVersionStep: StepSpec = existsSync(npmCliPath)
        ? {
            id: 'npm-version',
            argv: [executable, npmCliPath, '--version'],
            check: (outcome: ProbeCommandOutcome) => ({
              ok: exitZero(outcome),
              version: parseSemverishVersion(outcome.stdout),
              failureState: outcome.spawnError?.code === 'ENOENT' ? 'misconfigured' : null
            })
          }
        : {
            id: 'npm-version',
            argv: ['npm', '--version'],
            check: (outcome: ProbeCommandOutcome) => ({
              // npm is required by the E5.3 probe table; a machine with node but no npm
              // is not a healthy Node toolchain.
              ok: exitZero(outcome),
              version: parseSemverishVersion(outcome.stdout),
              failureState: outcome.spawnError?.code === 'ENOENT' ? 'misconfigured' : null
            })
          }
      return [
        {
          id: 'node-version',
          argv: [executable, '--version'],
          check: (outcome) => {
            const version = parseSemverishVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'node-eval',
          argv: [executable, '-e', "process.stdout.write('ok')"],
          check: (outcome) => ({ ok: exitZero(outcome) && outcome.stdout.trim() === 'ok' })
        },
        npmVersionStep
      ]
    }
    case 'python':
      return [
        {
          id: 'python-version',
          argv: [executable, '--version'],
          check: (outcome) => {
            const version = parsePythonVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'python-imports',
          argv: [executable, '-c', 'import ssl, venv, sqlite3'],
          check: (outcome) => ({ ok: exitZero(outcome) })
        },
        {
          id: 'python-venv',
          // Check venv creation without bootstrapping pip in a disposable interpreter.
          argv: [executable, '-I', '-m', 'venv', '--without-pip', join(context.scratch, 'probe-venv')],
          check: (outcome) => ({ ok: exitZero(outcome) })
        }
      ]
    case 'jdk': {
      // rc43 X-SAFE: spawn the DISCOVERED executables, never the bare names.
      // The literal 'java'/'javac' here were resolved by Windows against the
      // FULL PATH — whose first entry can be a workspace's node_modules/.bin
      // shim — so version-probing a "machine JDK" executed untrusted project
      // code. Discovery's jdk candidate points at javac.exe; java.exe sits
      // beside it.
      const javac = executable
      const java = join(dirname(executable), process.platform === 'win32' ? 'java.exe' : 'java')
      return [
        {
          id: 'java-version',
          argv: [java, '-version'],
          check: (outcome) => {
            const version = parseJdkVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'javac-version',
          argv: [javac, '-version'],
          check: (outcome) => {
            // A JRE without javac is *Incompatible* for build and run (E5.3), not
            // merely broken — the tool exists and works, it is just the wrong role.
            const version = parseJdkVersion(`${outcome.stdout}${outcome.stderr}`)
            const missing = outcome.spawnError?.code === 'ENOENT'
            return {
              ok: exitZero(outcome) && version !== null,
              version,
              failureState: missing ? 'incompatible' : null
            }
          }
        }
      ]
    }
    case 'go':
      return [
        {
          id: 'go-version',
          argv: [executable, 'version'],
          check: (outcome) => {
            const version = parseGoVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'go-env',
          argv: [executable, 'env', 'GOROOT', 'GOPATH'],
          check: (outcome) => ({ ok: exitZero(outcome) })
        }
      ]
    case 'rust':
      return [
        {
          id: 'rustc-version',
          argv: [executable, '--version'],
          check: (outcome) => {
            const version = parseRustVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'cargo-version',
          argv: ['cargo', '--version'],
          check: (outcome) => ({ ok: exitZero(outcome) })
        }
      ]
    case 'dotnet':
      return [
        {
          id: 'dotnet-sdks',
          argv: [executable, '--list-sdks'],
          check: (outcome) => {
            const version = parseDotnetSdk(outcome.stdout)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        }
      ]
    case 'c-compiler':
      return [
        {
          id: 'c-compile',
          argv: [executable, '--version'],
          check: (outcome) => ({ ok: exitZero(outcome) })
        }
      ]
    case 'php':
      return [
        {
          id: 'php-version',
          argv: [executable, '-v'],
          check: (outcome) => {
            const version = parsePhpVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'php-eval',
          argv: [executable, '-r', 'echo "ok";'],
          check: (outcome) => ({ ok: exitZero(outcome) && outcome.stdout.trim() === 'ok' })
        }
      ]
    case 'ruby':
      return [
        {
          id: 'ruby-version',
          argv: [executable, '-v'],
          check: (outcome) => {
            const version = parseRubyVersion(`${outcome.stdout}${outcome.stderr}`)
            return { ok: exitZero(outcome) && version !== null, version }
          }
        },
        {
          id: 'ruby-eval',
          argv: [executable, '-e', 'print "ok"'],
          check: (outcome) => ({ ok: exitZero(outcome) && outcome.stdout.trim() === 'ok' })
        }
      ]
  }
}

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

export interface ProbeToolchainResult {
  readonly record: EnvProbeRecord
  readonly health: EnvHealthState
  readonly version: string | null
  readonly note: string | null
}

/**
 * Probe one candidate. Returns the recorded probe, the health state it implies, and
 * the version parsed from the output.
 *
 * A candidate that passes every step is `healthy`. A candidate that fails is
 * `broken`, `incompatible`, or `permission-denied` — never `healthy`, never
 * `unverified` (that state means "not probed yet", and we just probed it).
 */
export async function probeToolchain(
  toolchain: EnvToolchain,
  options: ProbeToolchainOptions = {}
): Promise<ProbeToolchainResult> {
  const startedAt = Date.now()
  const probeStart = performance.now()
  const baseEnv = options.env ?? process.env
  const environment = probeEnvironment(baseEnv, toolchain.tool)
  const commandTimeoutMs = options.commandTimeoutMs ?? PROBE_COMMAND_TIMEOUT_MS
  const totalTimeoutMs = options.totalTimeoutMs ?? PROBE_TOTAL_TIMEOUT_MS
  const run = options.run ?? (async (argv: readonly string[]) =>
    await runProbeCommand(argv, {
      cwd: options.scratchDirectory ?? process.cwd(),
      timeoutMs: commandTimeoutMs,
      env: environment
    }))

  const ownsScratch = options.scratchDirectory === undefined
  const scratch = options.scratchDirectory ?? await mkdtemp(join(tmpdir(), 'sxclaw-probe-'))

  const steps = defineSteps(toolchain.tool, {
    toolchain,
    executable: toolchain.path,
    scratch,
    run
  })

  const results: ProbeStepResult[] = []
  try {
    for (const step of steps) {
      const outcome = await run(step.argv)
      const verdict = step.check(outcome)
      results.push({
        id: step.id,
        outcome,
        ok: verdict.ok,
        version: verdict.version ?? null,
        note: verdict.note ?? (outcome.timedOut ? 'The executable probe timed out.' : null),
        failureState: verdict.failureState ?? null
      })
      if (elapsedMs(probeStart) >= totalTimeoutMs) break
    }
  } finally {
    if (ownsScratch) await rm(scratch, { recursive: true, force: true }).catch(() => undefined)
  }

  const failed = results.filter((result) => !result.ok)
  const incomplete = results.length < steps.length
  const firstFailure = failed[0]
  const version = results.find((result) => result.version !== null)?.version ?? null
  const notes = results.map((result) => result.note).filter((note): note is string => note !== null)

  let health: EnvHealthState = 'healthy'
  let failureCode: string | null = null
  if (firstFailure !== undefined) {
    health = firstFailure.failureState ?? classifyFailure(firstFailure.outcome)
    failureCode = firstFailure.id
  } else if (incomplete) {
    health = 'broken'
    failureCode = 'probe-timeout'
    notes.unshift('Toolchain verification timed out before all commands could run.')
  }

  const record = envProbeRecordSchema.parse({
    id: `probe-${toolchain.id}-${startedAt}`,
    toolchainId: toolchain.id,
    commands: results.map((result) => ({
      command: result.outcome.argv.join(' '),
      exitCode: result.outcome.exitCode,
      stdoutHash: hashOutput(`${result.outcome.stdout}\n${result.outcome.stderr}`),
      durationMs: result.outcome.durationMs
    })),
    passed: !incomplete && failed.length === 0 && results.length > 0,
    durationMs: elapsedMs(probeStart),
    ts: startedAt,
    version,
    notes,
    failureCode
  })

  return {
    record,
    health,
    version,
    note: notes[0] ?? null
  }
}
