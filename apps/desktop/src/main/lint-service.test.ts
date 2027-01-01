import { describe, expect, it } from 'vitest'
import { LintService, type LintServiceDependencies } from './lint-service'

const fixtureRoot = process.platform === 'win32' ? 'C:/workspace' : '/workspace'
const eslintJson = (messages: unknown[], filePath = fixtureRoot + '/src/app.ts'): string =>
  JSON.stringify([{ filePath, messages }])

const make = (overrides: Partial<LintServiceDependencies> = {}) => {
  const runs: { args: readonly string[]; input: string; cwd: string }[] = []
  const service = new LintService({
    getWorkspaceRoot: () => fixtureRoot,
    getWorkspaceTrust: () => 'trusted',
    resolve: () => 'C:/bin/eslint',
    run: async (_file, args, input, cwd) => {
      runs.push({ args, input, cwd })
      return { code: 0, stdout: eslintJson([]), stderr: '' }
    },
    now: () => 1_000,
    ...overrides
  })
  return { service, runs }
}

describe('LintService — ESLint JSON to structured diagnostics', () => {
  it('runs ESLint over stdin and maps severity, rule and end positions', async () => {
    const calls: { args: readonly string[]; input: string; cwd: string }[] = []
    const { service } = make({
      run: async (_file, args, input, cwd) => {
        calls.push({ args, input, cwd })
        return {
        code: 1, // findings, not a failure
        stdout: eslintJson([
          { ruleId: 'no-unused-vars', severity: 2, message: "'x' is assigned a value but never used.", line: 3, column: 7, endLine: 3, endColumn: 8 },
          { ruleId: null, severity: 1, message: 'Parsing error details.', line: 1, column: 1 }
        ]),
        stderr: ''
        }
      }
    })
    const result = await service.lint({ path: 'src/app.ts', content: 'let x = 1' })
    expect(result.status).toBe('ok')
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ file: 'src/app.ts', line: 3, column: 7, severity: 'error', ruleId: 'no-unused-vars' }),
      expect.objectContaining({ severity: 'warning', ruleId: null, endLine: null })
    ])
    expect(calls[0]?.args).toEqual(['--format', 'json', '--stdin', '--stdin-filename', 'src/app.ts'])
    expect(calls[0]?.input).toBe('let x = 1')
    expect(result.elapsedMs).toBe(0)
  })

  it('reports a genuinely clean result separately from findings', async () => {
    const { service } = make()
    const result = await service.lint({ path: 'src/app.ts', content: 'export const ok = 1' })
    expect(result).toEqual({ diagnostics: [], status: 'ok', elapsedMs: 0 })
  })

  it('drops diagnostics whose path escapes the workspace', async () => {
    const { service } = make({
      run: async () => ({
        code: 1,
        stdout: eslintJson([
          { severity: 2, message: 'outside', line: 1, column: 1 }
        ], fixtureRoot + '/../elsewhere/secret.ts'),
        stderr: ''
      })
    })
    expect((await service.lint({ path: 'src/app.ts', content: 'x' })).diagnostics).toEqual([])
  })

  it('refuses an untrusted workspace and a missing ESLint with typed errors', async () => {
    await expect(make({ getWorkspaceTrust: () => 'untrusted' }).service.lint({ path: 'a.ts', content: 'x' }))
      .rejects.toMatchObject({ code: 'E-LINT-UNTRUSTED' })
    await expect(make({ resolve: () => null }).service.lint({ path: 'a.ts', content: 'x' }))
      .rejects.toMatchObject({ code: 'E-LINT-NO-ESLINT', message: expect.stringContaining('npm install -D eslint') })
  })

  it('distinguishes malformed output, configuration errors and execution failures', async () => {
    await expect(make({ run: async () => ({ code: 0, stdout: 'not json', stderr: '' }) }).service.lint({ path: 'a.ts', content: 'x' }))
      .rejects.toMatchObject({ code: 'E-LINT-PARSE' })
    await expect(make({ run: async () => ({ code: 2, stdout: '', stderr: 'Error: Cannot read config file eslint.config.js' }) }).service.lint({ path: 'a.ts', content: 'x' }))
      .rejects.toMatchObject({ code: 'E-LINT-CONFIG' })
    await expect(make({ run: async () => ({ code: 2, stdout: '', stderr: 'boom' }) }).service.lint({ path: 'a.ts', content: 'x' }))
      .rejects.toMatchObject({ code: 'E-LINT-FAILED' })
  })

  it('treats an ignored file as ignored — never as clean findings', async () => {
    const { service } = make({
      run: async () => ({ code: 2, stdout: '', stderr: 'Warning: File ignored because of a matching ignore pattern.' })
    })
    expect(await service.lint({ path: 'dist/out.js', content: 'x' })).toMatchObject({ status: 'ignored', diagnostics: [] })
  })

  it('cancels via the path handle and via an external signal', async () => {
    const hanging = () => new Promise<never>(() => undefined)
    const service = make({ run: hanging }).service
    const first = service.lint({ path: 'h.ts', content: 'x' })
    service.cancel('h.ts')
    await expect(first).rejects.toMatchObject({ code: 'E-LINT-CANCELLED' })

    const external = new AbortController()
    const second = service.lint({ path: 'i.ts', content: 'x' }, external.signal)
    external.abort()
    await expect(second).rejects.toMatchObject({ code: 'E-LINT-CANCELLED' })
  })

  it('times out a hung ESLint instead of hanging the UI', async () => {
    const service = make({ run: () => new Promise<never>(() => undefined), timeoutMs: 40 }).service
    await expect(service.lint({ path: 'a.ts', content: 'x' })).rejects.toMatchObject({ code: 'E-LINT-TIMEOUT' })
  })
})
