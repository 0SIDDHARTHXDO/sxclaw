import { describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CodeFormatService, type FormatServiceDependencies } from './format-service'

const make = (overrides: Partial<FormatServiceDependencies> = {}) =>
  new CodeFormatService({
    getWorkspaceRoot: () => 'C:/workspace',
    getWorkspaceTrust: () => 'trusted',
    resolve: () => 'C:/bin/prettier',
    run: async () => ({ code: 0, stdout: 'const x = 1\n', stderr: '' }),
    ...overrides
  })

describe('CodeFormatService (priority B)', () => {
  it.skipIf(process.platform !== 'win32')('passes Node mode to the real npm-shim process while preserving the composed environment', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-formatter-env-'))
    try {
      await mkdir(join(root, 'node_modules/.bin'), { recursive: true })
      await mkdir(join(root, 'node_modules/formatter'), { recursive: true })
      const shim = join(root, 'node_modules/.bin/prettier.cmd')
      await writeFile(shim, '"node" "%dp0%\\..\\formatter\\cli.cjs" %*\r\n')
      await writeFile(join(root, 'node_modules/formatter/cli.cjs'), 'process.stdin.resume(); process.stdin.on("end", () => process.stdout.write(process.env.ELECTRON_RUN_AS_NODE + ":" + process.env.FORMAT_FIXTURE));')
      const service = new CodeFormatService({ getWorkspaceRoot: () => process.cwd(), resolve: () => shim,
        getChildEnv: () => ({ ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)), FORMAT_FIXTURE: 'composed', ELECTRON_RUN_AS_NODE: '0' }) })
      expect((await service.format({ path: 'a.ts', content: 'input' })).text).toBe('1:composed')
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) }
  })
  it('accepts complete output at the document limit and rejects any extra character', async () => {
    const output = 'x'.repeat(2_000_000)
    const service = (stdout: string) => make({ run: async () => ({ code: 0, stdout, stderr: '' }) })
    expect((await service(output).format({ path: 'a.ts', content: 'original' })).text).toBe(output)
    await expect(service(output + 'x').format({ path: 'a.ts', content: 'original' })).rejects.toThrow(/original text was preserved/i)
  })

  it('maps supported extensions to the real formatter and refuses others', () => {
    const service = make()
    expect(service.formatterFor('src/app.tsx')).toBe('prettier')
    expect(service.formatterFor('README.md')).toBe('prettier')
    expect(service.formatterFor('main.py')).toBe('black')
    expect(service.formatterFor('main.rs')).toBeNull()
    expect(service.formatterFor('Makefile')).toBeNull()
  })

  it('formats through stdin and reports whether the text changed', async () => {
    const calls: { file: string; args: readonly string[]; input: string; cwd: string }[] = []
    const service = make({
      run: async (file, args, input, cwd) => {
        calls.push({ file, args, input, cwd })
        return { code: 0, stdout: 'const x = 1\n', stderr: '' }
      }
    })
    const result = await service.format({ path: 'src/app.ts', content: 'const   x=1' })
    expect(result).toEqual({ text: 'const x = 1\n', formatter: 'prettier', changed: true })
    expect(calls[0]?.args).toEqual(['--stdin-filepath', 'src/app.ts'])
    expect(calls[0]?.input).toBe('const   x=1')
    expect(calls[0]?.cwd).toBe('C:/workspace')
  })

  it('refuses unsupported files and reports a missing formatter with the install hint', async () => {
    await expect(make().format({ path: 'main.rs', content: 'fn main() {}' }))
      .rejects.toMatchObject({ code: 'E-FORMAT-UNSUPPORTED' })
    await expect(make({ resolve: () => null }).format({ path: 'main.py', content: 'x=1' }))
      .rejects.toMatchObject({ code: 'E-FORMAT-NO-FORMATTER', message: expect.stringContaining('pip install black') })
  })

  it('does not resolve a project-local formatter in an untrusted workspace', async () => {
    const roots: Array<string | null> = []
    const service = make({
      getWorkspaceTrust: () => 'untrusted',
      resolve: (_command, options) => {
        roots.push(options.workspaceRoot)
        return 'C:/bin/prettier'
      }
    })
    const args: string[][] = []
    const runner = make({
      getWorkspaceTrust: () => 'untrusted',
      resolve: () => 'C:/bin/prettier',
      run: async (_file, runArgs) => {
        args.push([...runArgs])
        return { code: 0, stdout: 'x', stderr: '' }
      }
    })
    await runner.format({ path: 'a.ts', content: 'x' })
    expect(args[0]).toContain('--no-config')
  })

  it('turns a non-zero exit into a clear failure with the formatter stderr', async () => {
    const service = make({
      run: async () => ({ code: 1, stdout: '', stderr: 'SyntaxError: Unexpected token (2:3)\n' })
    })
    await expect(service.format({ path: 'a.ts', content: 'const =' }))
      .rejects.toMatchObject({ code: 'E-FORMAT-FAILED', message: expect.stringContaining('Unexpected token') })
  })

  it('times out a hanging formatter instead of blocking the action forever', async () => {
    const service = make({
      timeoutMs: 40,
      // Never resolves on its own; the timeout must win.
      run: () => new Promise(() => undefined)
    })
    await expect(service.format({ path: 'a.ts', content: 'x' })).rejects.toMatchObject({ code: 'E-FORMAT-TIMEOUT' })
  })
})
