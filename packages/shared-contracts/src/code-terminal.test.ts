import { describe, expect, it } from 'vitest'
import {
  codeTermCreateInputSchema,
  codeTermEventSchema,
  codeTermExecInputSchema,
  codeTermExecResultSchema,
  codeTermExecRiskSchema,
  codeTermResizeInputSchema,
  codeTermSessionIdInputSchema,
  codeTermSessionSchema,
  codeTermSessionStateSchema,
  codeTermShellIdSchema,
  codeTermShellSchema,
  codeTermStateSchema,
  codeTermWriteInputSchema
} from './code-terminal'

const sessionId = '123e4567-e89b-12d3-a456-426614174000'

it('accepts typed remote targets and rejects shell fragments, options and invalid ports', () => {
  const valid = (remote: unknown) => codeTermCreateInputSchema.safeParse({remote}).success
  expect(valid({kind:'ssh', target:'tester@127.0.0.1', port:2222})).toBe(true)
  const tunnel = {kind:'ssh',target:'localhost',forward:{local:3000,remote:80}}
  expect(valid(tunnel)).toBe(true)
  for (const kind of ['sftp','docker','wsl']) expect(valid({...tunnel,kind})).toBe(false)
  for (const local of [0,1023,1.2,65536]) expect(valid({...tunnel,forward:{local,remote:80}})).toBe(false)
  expect(valid({...tunnel,forward:{...tunnel.forward,host:'example.org'}})).toBe(false)
  expect(valid({kind:'wsl',target:'Ubuntu-24.04'})).toBe(true)
  expect(valid({kind:'wsl',target:'--exec'})).toBe(false)
  expect(valid({kind:'sftp', target:'dev-box'})).toBe(true)
  expect(valid({kind:'ssh', target:'host', port:65536})).toBe(false)
  for (const kind of ['docker','podman']) {
    expect(valid({kind, target:'dev_container-1'})).toBe(true)
    expect(valid({kind, target:'server',port:22})).toBe(false)
  }
  for (const kind of ['ssh','sftp','docker','podman']) {
    for (const target of ['-v','host --help','a;b','user@-host','--','host\nexit']) expect(valid({kind,target})).toBe(false)
  }
})

const shell = {
  id: 'pwsh' as const,
  label: 'PowerShell 7',
  executable: 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
  available: true,
  note: null
}

const session = {
  id: sessionId,
  shellId: 'pwsh' as const,
  title: 'pwsh',
  cwd: '',
  state: 'running' as const,
  exitCode: null,
  createdBy: 'user' as const,
  createdAt: 1_700_000_000
}

const state = {
  mode: 'pty' as const,
  defaultShellId: 'pwsh' as const,
  shells: [shell],
  sessions: [session]
}

const execResult = {
  exitCode: 0,
  stdout: 'ok',
  stderr: '',
  durationMs: 12,
  timedOut: false,
  truncated: false
}

describe('codeTermShellIdSchema / codeTermShellSchema', () => {
  it('enumerates the 5 shells and bounds the shell descriptor', () => {
    expect(codeTermShellIdSchema.options).toEqual(['pwsh', 'powershell', 'cmd', 'gitbash', 'wsl'])
    expect(codeTermShellIdSchema.safeParse('bash').success).toBe(false)
    expect(codeTermShellSchema.safeParse(shell).success).toBe(true)
    expect(codeTermShellSchema.safeParse({ ...shell, available: false, note: 'Install WSL' }).success).toBe(true)
    expect(codeTermShellSchema.safeParse({ ...shell, label: '' }).success).toBe(false)
    expect(codeTermShellSchema.safeParse({ ...shell, label: 'x'.repeat(61) }).success).toBe(false)
    expect(codeTermShellSchema.safeParse({ ...shell, executable: '' }).success).toBe(false)
    expect(codeTermShellSchema.safeParse({ ...shell, note: 'n'.repeat(201) }).success).toBe(false)
    expect(codeTermShellSchema.safeParse({ ...shell, id: 'zsh' }).success).toBe(false)
    expect(codeTermShellSchema.safeParse({ ...shell, extra: 1 }).success).toBe(false)
  })
})

describe('codeTermSessionStateSchema / codeTermSessionSchema', () => {
  it('keeps a running session at exitCode null and an exited session at a real code', () => {
    expect(codeTermSessionStateSchema.options).toEqual(['starting', 'running', 'exited'])
    expect(codeTermSessionStateSchema.safeParse('crashed').success).toBe(false)
    expect(codeTermSessionSchema.safeParse(session).success).toBe(true)
    expect(codeTermSessionSchema.safeParse({ ...session, state: 'exited', exitCode: 0 }).success).toBe(true)
    expect(codeTermSessionSchema.safeParse({ ...session, createdBy: 'agent' }).success).toBe(true)
    expect(codeTermSessionSchema.safeParse({ ...session, id: 'not-a-uuid' }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, title: '' }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, exitCode: 1.5 }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, createdBy: 'system' }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, createdAt: -1 }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, state: 'paused' }).success).toBe(false)
    expect(codeTermSessionSchema.safeParse({ ...session, extra: 1 }).success).toBe(false)
  })
})

describe('codeTermStateSchema', () => {
  it('accepts pty and pipe transport modes and caps shells and sessions', () => {
    expect(codeTermStateSchema.safeParse(state).success).toBe(true)
    expect(codeTermStateSchema.safeParse({ ...state, mode: 'pipe', defaultShellId: null }).success).toBe(true)
    expect(codeTermStateSchema.safeParse({ ...state, mode: 'ssh' }).success).toBe(false)
    const shells16 = Array.from({ length: 16 }, () => shell)
    expect(codeTermStateSchema.safeParse({ ...state, shells: shells16 }).success).toBe(true)
    expect(codeTermStateSchema.safeParse({ ...state, shells: [...shells16, shell] }).success).toBe(false)
    const sessions24 = Array.from({ length: 24 }, () => session)
    expect(codeTermStateSchema.safeParse({ ...state, sessions: sessions24 }).success).toBe(true)
    expect(codeTermStateSchema.safeParse({ ...state, sessions: [...sessions24, session] }).success).toBe(false)
    expect(codeTermStateSchema.safeParse({ ...state, extra: 1 }).success).toBe(false)
  })
})

describe('codeTermCreateInputSchema', () => {
  it('defaults cwd/cols/rows and bounds the terminal geometry', () => {
    const created = codeTermCreateInputSchema.parse({})
    expect(created).toMatchObject({ cwd: '', cols: 100, rows: 28 })
    expect(created.shellId).toBeUndefined()
    expect(codeTermCreateInputSchema.safeParse({ cols: 20, rows: 4 }).success).toBe(true)
    expect(codeTermCreateInputSchema.safeParse({ cols: 19 }).success).toBe(false)
    expect(codeTermCreateInputSchema.safeParse({ cols: 501 }).success).toBe(false)
    expect(codeTermCreateInputSchema.safeParse({ rows: 3 }).success).toBe(false)
    expect(codeTermCreateInputSchema.safeParse({ rows: 201 }).success).toBe(false)
    expect(codeTermCreateInputSchema.safeParse({ title: '' }).success).toBe(false)
    expect(codeTermCreateInputSchema.safeParse({ extra: 1 }).success).toBe(false)
  })
})

describe('session-id, write and resize inputs', () => {
  it('requires a uuid session id and bounds write payload and resize geometry', () => {
    expect(codeTermSessionIdInputSchema.safeParse({ sessionId }).success).toBe(true)
    expect(codeTermSessionIdInputSchema.safeParse({ sessionId: 'nope' }).success).toBe(false)
    expect(codeTermSessionIdInputSchema.safeParse({ sessionId, extra: 1 }).success).toBe(false)
    expect(codeTermWriteInputSchema.safeParse({ sessionId, data: 'ls\r' }).success).toBe(true)
    expect(codeTermWriteInputSchema.safeParse({ sessionId, data: '' }).success).toBe(false)
    expect(codeTermWriteInputSchema.safeParse({ sessionId, data: 'x'.repeat(64_001) }).success).toBe(false)
    expect(codeTermResizeInputSchema.safeParse({ sessionId, cols: 100, rows: 28 }).success).toBe(true)
    expect(codeTermResizeInputSchema.safeParse({ sessionId, cols: 19, rows: 28 }).success).toBe(false)
    expect(codeTermResizeInputSchema.safeParse({ sessionId, cols: 100, rows: 3 }).success).toBe(false)
    expect(codeTermResizeInputSchema.safeParse({ sessionId, cols: 100, rows: 28, extra: 1 }).success).toBe(false)
  })
})

describe('agent exec input, risk and result', () => {
  it('defaults exec cwd/timeout, bounds the command and enumerates the risk tiers', () => {
    const exec = codeTermExecInputSchema.parse({ command: 'npm test' })
    expect(exec).toMatchObject({ command: 'npm test', cwd: '', timeoutMs: 120_000 })
    expect(codeTermExecInputSchema.safeParse({ command: '' }).success).toBe(false)
    expect(codeTermExecInputSchema.safeParse({ command: 'x'.repeat(2_001) }).success).toBe(false)
    expect(codeTermExecInputSchema.safeParse({ command: 'ls', timeoutMs: 1_000 }).success).toBe(true)
    expect(codeTermExecInputSchema.safeParse({ command: 'ls', timeoutMs: 999 }).success).toBe(false)
    expect(codeTermExecInputSchema.safeParse({ command: 'ls', timeoutMs: 600_001 }).success).toBe(false)
    expect(codeTermExecInputSchema.safeParse({ command: 'ls', extra: 1 }).success).toBe(false)
    expect(codeTermExecRiskSchema.options).toEqual(['safe', 'caution', 'danger'])
    expect(codeTermExecRiskSchema.safeParse('critical').success).toBe(false)
  })

  it('bounds the exec result and allows a null exit code on timeout', () => {
    expect(codeTermExecResultSchema.safeParse(execResult).success).toBe(true)
    expect(codeTermExecResultSchema.safeParse({ ...execResult, exitCode: null, timedOut: true }).success).toBe(true)
    expect(codeTermExecResultSchema.safeParse({ ...execResult, durationMs: -1 }).success).toBe(false)
    expect(codeTermExecResultSchema.safeParse({ ...execResult, durationMs: 1.5 }).success).toBe(false)
    expect(codeTermExecResultSchema.safeParse({ ...execResult, stdout: 'x'.repeat(200_001) }).success).toBe(false)
    expect(codeTermExecResultSchema.safeParse({ ...execResult, extra: 1 }).success).toBe(false)
  })
})

describe('codeTermEventSchema — pushed output stream', () => {
  it('discriminates data/exit/session/state and rejects unknown or malformed events', () => {
    expect(codeTermEventSchema.safeParse({ type: 'data', sessionId, chunk: 'hello' }).success).toBe(true)
    expect(codeTermEventSchema.safeParse({ type: 'exit', sessionId, exitCode: 0 }).success).toBe(true)
    expect(codeTermEventSchema.safeParse({ type: 'exit', sessionId, exitCode: null }).success).toBe(true)
    expect(codeTermEventSchema.safeParse({ type: 'session', session }).success).toBe(true)
    expect(codeTermEventSchema.safeParse({ type: 'state', state }).success).toBe(true)
    expect(codeTermEventSchema.safeParse({ type: 'data', sessionId, chunk: 'x'.repeat(64_001) }).success).toBe(false)
    expect(codeTermEventSchema.safeParse({ type: 'data', sessionId }).success).toBe(false)
    expect(codeTermEventSchema.safeParse({ type: 'resize', sessionId }).success).toBe(false)
    expect(codeTermEventSchema.safeParse({}).success).toBe(false)
    expect(codeTermEventSchema.safeParse({ type: 'data', sessionId, chunk: 'ok', extra: 1 }).success).toBe(false)
  })
})
