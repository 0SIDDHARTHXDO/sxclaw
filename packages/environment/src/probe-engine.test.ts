import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { EnvToolchain } from '@openassist/shared-contracts'
import {
  PROBE_COMMAND_TIMEOUT_MS,
  classifyFailure,
  hashOutput,
  parseDotnetSdk,
  parseGitVersion,
  parseGoVersion,
  parseJdkVersion,
  parsePhpVersion,
  parsePythonVersion,
  parseRubyVersion,
  parseRustVersion,
  parseSemverishVersion,
  probeEnvironment,
  probeToolchain,
  runProbeCommand,
  type ProbeCommandOutcome
} from './probe-engine'

const candidate = (over: Partial<EnvToolchain> = {}): EnvToolchain => ({
  id: 'tc-test',
  tool: 'node',
  version: null,
  source: 'path',
  path: 'C:\\fake\\node.exe',
  arch: null,
  fingerprint: null,
  health: 'unverified',
  lastProbeId: null,
  installedByJobId: null,
  note: null,
  ...over
})

const outcome = (over: Partial<ProbeCommandOutcome> = {}): ProbeCommandOutcome => ({
  argv: ['x'],
  exitCode: 0,
  stdout: '',
  stderr: '',
  durationMs: 1,
  timedOut: false,
  spawnError: null,
  ...over
})

describe('probe output parsers (E5.3)', () => {
  it('parses each tool version out of its real output shape', () => {
    expect(parseGitVersion('git version 2.43.0')).toBe('2.43.0')
    expect(parseGitVersion('git version 2.55.0.windows.5')).toBe('2.55.0')
    expect(parseSemverishVersion('v20.11.0')).toBe('20.11.0')
    expect(parseSemverishVersion('10.2.4')).toBe('10.2.4')
    expect(parsePythonVersion('Python 3.12.10')).toBe('3.12.10')
    expect(parseJdkVersion('openjdk version "21.0.1" 2024-01-16')).toBe('21.0.1')
    expect(parseGoVersion('go version go1.22.1 windows/amd64')).toBe('1.22.1')
    expect(parseRustVersion('rustc 1.75.0 (82e1608df 2023-12-21)')).toBe('1.75.0')
    expect(parseDotnetSdk('8.0.404 [C:\\Program Files\\dotnet\\sdk]')).toBe('8.0.404')
    expect(parsePhpVersion('PHP 8.3.1 (cli) (built: Jan 1 2024)')).toBe('8.3.1')
    expect(parseRubyVersion('ruby 3.2.2p53 (2023-03-30 revision ...)')).toBe('3.2.2')
  })

  it('returns null rather than guessing when the output does not parse', () => {
    expect(parseGitVersion('not a version')).toBeNull()
    expect(parsePythonVersion('')).toBeNull()
    expect(parseDotnetSdk('')).toBeNull()
    expect(parseSemverishVersion('no digits here')).toBeNull()
  })
})

describe('probe failure classification (E17)', () => {
  it('classifies a permission failure as permission-denied', () => {
    expect(classifyFailure(outcome({ exitCode: 1, stderr: 'EACCES: permission denied' }))).toBe('permission-denied')
    expect(classifyFailure(outcome({ spawnError: Object.assign(new Error('x'), { code: 'EPERM' }) }))).toBe('permission-denied')
  })

  it('classifies a crash or a missing binary as broken', () => {
    expect(classifyFailure(outcome({ exitCode: 1, stderr: 'crash' }))).toBe('broken')
    expect(classifyFailure(outcome({ spawnError: Object.assign(new Error('x'), { code: 'ENOENT' }) }))).toBe('broken')
  })
})

describe('probe environment', () => {
  it('never lets a provider key reach a probe', () => {
    const environment = probeEnvironment({ OPENAI_API_KEY: 'sk-secret', PATH: 'x' }, 'node')
    expect(environment.OPENAI_API_KEY).toBeUndefined()
    expect(environment.PATH).toBe('x')
  })

  it('makes an accidental network fetch fail instead of silently succeed', () => {
    const environment = probeEnvironment({}, 'git')
    expect(environment.GIT_TERMINAL_PROMPT).toBe('0')
    expect(probeEnvironment({}, 'node').npm_config_offline).toBe('true')
    expect(probeEnvironment({}, 'go').GOPROXY).toBe('off')
    expect(probeEnvironment({}, 'python').PIP_NO_INDEX).toBe('1')
  })
})

describe('probe engine (E5.3)', () => {
  it('records every command it ran, with its exit code and an output hash', async () => {
    const result = await probeToolchain(candidate({ tool: 'git', path: 'git' }), {
      env: { PATH: process.env.PATH ?? '' },
      run: async (argv) => {
        if (argv.includes('--version')) return outcome({ argv, stdout: 'git version 2.43.0' })
        if (argv.includes('rev-parse')) return outcome({ argv, stdout: 'true' })
        if (argv.includes('config')) return outcome({ argv, exitCode: 1, stdout: '' })
        return outcome({ argv })
      }
    })
    expect(result.record.commands.length).toBeGreaterThan(0)
    for (const command of result.record.commands) {
      expect(command.stdoutHash).toMatch(/^[0-9a-f]{64}$/)
      expect(command.durationMs).toBeGreaterThanOrEqual(0)
    }
  })

  it('promotes a candidate to healthy only when every step passed', async () => {
    const result = await probeToolchain(candidate({ tool: 'git', path: 'git' }), {
      env: {},
      run: async (argv) => {
        if (argv.includes('--version')) return outcome({ argv, stdout: 'git version 2.43.0' })
        if (argv.includes('rev-parse')) return outcome({ argv, stdout: 'true' })
        return outcome({ argv, stdout: 'Test User' })
      }
    })
    expect(result.health).toBe('healthy')
    expect(result.record.passed).toBe(true)
    expect(result.version).toBe('2.43.0')
  })

  it('never reports healthy when a step failed', async () => {
    const result = await probeToolchain(candidate({ tool: 'git', path: 'git' }), {
      env: {},
      run: async (argv) => {
        if (argv.includes('--version')) return outcome({ argv, stdout: 'git version 2.43.0' })
        if (argv.includes('rev-parse')) return outcome({ argv, exitCode: 128, stderr: 'not a repository' })
        return outcome({ argv })
      }
    })
    expect(result.health).not.toBe('healthy')
    expect(result.record.passed).toBe(false)
    expect(result.record.failureCode).toBe('git-work-tree')
  })

  it('treats a missing Git identity as Ready with a note, not a failure', async () => {
    const result = await probeToolchain(candidate({ tool: 'git', path: 'git' }), {
      env: {},
      run: async (argv) => {
        if (argv.includes('--version')) return outcome({ argv, stdout: 'git version 2.43.0' })
        if (argv.includes('rev-parse')) return outcome({ argv, stdout: 'true' })
        if (argv.includes('config')) return outcome({ argv, exitCode: 1 })
        return outcome({ argv })
      }
    })
    expect(result.health).toBe('healthy')
    expect(result.record.passed).toBe(true)
    expect(result.record.notes.join(' ')).toContain('user.name')
  })

  it('reports a JRE without javac as incompatible, not merely broken', async () => {
    const result = await probeToolchain(candidate({ tool: 'jdk', path: 'java' }), {
      env: {},
      run: async (argv) => {
        // The rc43 probe spawns the DISCOVERED javac.exe beside java.exe, so the
        // ENOENT javac mock keys on the FILE NAME, not the argv position.
        const launcher = String(argv[0] ?? '')
        // With the candidate pointing at the JRE's java launcher, the derived
        // java.exe ('java.exe') answers; the candidate itself ('java', the JRE's
        // non-existent javac sibling) ENOENTs — exactly the JRE shape.
        if (argv.includes('-version') && launcher === (process.platform === 'win32' ? 'java.exe' : 'java')) {
          return outcome({ argv, stderr: 'openjdk version "21.0.1" 2024-01-16' })
        }
        return outcome({ argv, spawnError: Object.assign(new Error('not found'), { code: 'ENOENT' }) })
      }
    })
    expect(result.health).toBe('incompatible')
    expect(result.record.passed).toBe(false)
  })

  it('reports a permission failure as permission-denied', async () => {
    const result = await probeToolchain(candidate({ tool: 'node', path: 'node' }), {
      env: {},
      run: async (argv) => outcome({ argv, exitCode: 1, stderr: 'EACCES: permission denied, open \'node\'' })
    })
    expect(result.health).toBe('permission-denied')
  })

  it('parses no version when the output does not contain one', async () => {
    const result = await probeToolchain(candidate({ tool: 'node', path: 'node' }), {
      env: {},
      run: async (argv) => outcome({ argv, stdout: 'something else' })
    })
    expect(result.version).toBeNull()
    expect(result.health).not.toBe('healthy')
  })
})

describe('probe engine — real execution', () => {
  it('keeps valid command and probe durations when Windows sets the clock back during startup', async () => {
    const start = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start)
    try {
      const result = await probeToolchain(candidate({ path: process.execPath }), {
        run: async argv => {
          if (argv[1] !== '-e') return outcome({ argv, stdout: 'v24.22.1' })
          const command = runProbeCommand(argv, { cwd: tmpdir(), timeoutMs: 10_000, env: process.env })
          clock.mockReturnValue(start - 180_000)
          return await command
        }
      })
      expect(result.record.ts).toBe(start)
      expect(result.record.passed).toBe(true)
      expect(result.record.commands).toHaveLength(3)
      expect(result.record.durationMs).toBeGreaterThanOrEqual(result.record.commands[1]!.durationMs)
      expect(result.record.commands[1]!.durationMs).toBeGreaterThanOrEqual(0)
    } finally { clock.mockRestore() }
  })

  it('never reports a tool as ready if the budget expired before the remaining commands ran', async () => {
    const result = await probeToolchain(candidate(), {
      totalTimeoutMs: 0, run: async argv => outcome({ argv, stdout: 'v24.22.1' })
    })
    expect(result.health).toBe('broken')
    expect(result.record).toMatchObject({ passed: false, failureCode: 'probe-timeout' })
    expect(result.record.commands).toHaveLength(1)
  })

  it('runs the real Git probe on this machine and reaches healthy', async () => {
    const gitPath = await realPathFor('git')
    if (gitPath === null) return
    const result = await probeToolchain(candidate({ tool: 'git', path: gitPath }), {
      env: { ...process.env }
    })
    expect(result.record.passed).toBe(true)
    expect(result.health).toBe('healthy')
    expect(result.version).toMatch(/^\d+\.\d+/)
  })

  it('runs the real Node probe on this machine and reaches healthy', async () => {
    const nodePath = await realPathFor('node')
    if (nodePath === null) return
    const result = await probeToolchain(candidate({ tool: 'node', path: nodePath }), {
      env: { ...process.env }
    })
    expect(result.record.passed).toBe(true)
    expect(result.health).toBe('healthy')
    expect(result.version).toMatch(/^\d+\.\d+/)
  })

  it('runs the real Python probe on this machine and reaches healthy', async () => {
    const pythonPath = await realPathFor('python')
    if (pythonPath === null) return
    const result = await probeToolchain(candidate({ tool: 'python', path: pythonPath }), {
      env: { ...process.env }
    })
    expect(result.record.passed).toBe(true)
    expect(result.health).toBe('healthy')
    expect(result.version).toMatch(/^\d+\.\d+/)
  })

  it('reports a candidate that does not exist as broken, never healthy', async () => {
    const result = await probeToolchain(candidate({ tool: 'node', path: join(tmpdir(), 'sxclaw-not-a-real-node') }), {
      env: { ...process.env }
    })
    expect(result.health).not.toBe('healthy')
    expect(result.record.passed).toBe(false)
  })

  it('kills a command that overruns its timeout', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'sxclaw-probe-timeout-'))
    const result = await runProbeCommand([process.execPath, '-e', 'setTimeout(() => {}, 60000)'], {
      cwd: scratch,
      timeoutMs: 500,
      env: { ...process.env }
    })
    expect(result.timedOut).toBe(true)
  })

  it('uses the PRD default of a 10s per-command timeout', () => {
    expect(PROBE_COMMAND_TIMEOUT_MS).toBe(10_000)
  })
})

describe('output hashing', () => {
  it('hashes deterministically and differently for different output', () => {
    expect(hashOutput('a')).toBe(hashOutput('a'))
    expect(hashOutput('a')).not.toBe(hashOutput('b'))
    expect(hashOutput('a')).toMatch(/^[0-9a-f]{64}$/)
  })
})

const realPathFor = async (name: string): Promise<string | null> => {
  const { findOnPath } = await import('./platform-probe')
  return findOnPath(process.platform === 'win32' ? `${name}.exe` : name, process.env)
}
