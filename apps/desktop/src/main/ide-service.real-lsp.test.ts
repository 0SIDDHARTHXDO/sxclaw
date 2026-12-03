/**
 * REAL language-server integration (Milestone 23).
 *
 * Unlike `ide-service-lifecycle.test.ts` (a scripted stdio server), this test
 * drives the production `IdeService` against a REAL `typescript-language-server`
 * installed once into a disposable fixture. It proves the parts only a real
 * server can: executable resolution through an npm `.cmd` shim, the `initialize`
 * handshake, `didOpen`, a genuine tsserver diagnostic with the right position and
 * message, `didChange` causing that diagnostic to be withdrawn, `didClose`, and
 * clean disposal.
 *
 * Provisioning (once):
 *   mkdir %TEMP%\sxclaw-lsp-real
 *   npm install --prefix %TEMP%\sxclaw-lsp-real typescript-language-server@5 typescript@5.9.3 --no-save
 * Override the path with SXCLAW_E2E_LSP_FIXTURE. When the fixture is absent the
 * test SKIPS with that command — a visible skip, never a passing fake.
 */

import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { IdeService } from './ide-service'

const provisioned = process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real')
const shim = join(
  provisioned,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server'
)
const ready = existsSync(shim)

const roots: string[] = []

const waitFor = async <T>(read: () => T | null, timeoutMs = 45_000, stepMs = 100): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

/** Like waitFor, for probes that need a real request round trip. */
const waitForAsync = async <T>(read: () => Promise<T | null>, timeoutMs = 60_000, stepMs = 150): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

describe.skipIf(!ready)('IdeService with the real TypeScript language server', () => {
  it('handshakes, publishes a real type error, retracts it after didChange, and disposes', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-lsp-real-ws-'))
    roots.push(workspace)
    await mkdir(join(workspace, 'src'), { recursive: true })
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'lsp-real', private: true }), 'utf8')
    await writeFile(join(workspace, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true } }), 'utf8')
    await writeFile(join(workspace, 'src', 'app.ts'), 'const count: number = "not a number"\nconsole.log(count)\n', 'utf8')
    // The server is resolved from the workspace's own node_modules/.bin, so the
    // disposable workspace carries the provisioned dependency tree.
    await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })

    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined
    })

    try {
      const session = await service.openLspSession({ serverId: null, filePath: 'src/app.ts' })
      expect(session.state).toBe('ready')
      expect(session.serverId).toBe('typescript-language-server')
      expect(session.filePath).toBe('src/app.ts')

      // A real tsserver diagnostic for the type error, at the real position.
      const withError = await waitFor(() => {
        const listed = service.listLspSessions()[0]
        if (listed === undefined) return null
        return listed.diagnostics.some((diagnostic) => /assignable/u.test(diagnostic.message)) ? listed : null
      })
      expect(withError).not.toBeNull()
      const diagnostic = withError?.diagnostics.find((entry) => /assignable/u.test(entry.message))
      expect(diagnostic?.severity).toBe('error')
      expect(diagnostic?.line).toBe(0)
      expect(diagnostic?.file).toBe('src/app.ts')
      expect(diagnostic?.message).toMatch(/Type 'string' is not assignable to type 'number'/u)
      expect(diagnostic?.source).toContain('typescript')

      // Fix the file in the editor: the server must re-analyse and retract it.
      service.sendDocumentChange({
        sessionId: session.id,
        text: 'const count: number = 42\nconsole.log(count)\n'
      })
      const cleaned = await waitFor(() => {
        const listed = service.listLspSessions()[0]
        if (listed === undefined || !listed.diagnosticsReceived) return null
        return listed.diagnostics.length === 0 ? listed : null
      })
      expect(cleaned).not.toBeNull()

      // didClose: the document is no longer analysed, and that is stated honestly.
      const closed = service.closeDocument({ sessionId: session.id })
      expect(closed.diagnostics).toEqual([])
      expect(closed.diagnosticsReceived).toBe(false)
      expect(closed.openedDocuments).toBe(1)

      // Workspace change: the server process is disposed with its session.
      await service.disposeForWorkspaceChange()
      expect(service.listLspSessions()).toHaveLength(0)
    } finally {
      await service.shutdown()
    }
  }, 120_000)
})

describe.skipIf(!ready)('IdeService real TypeScript server — editor features', () => {
  it('answers hover, definition, references and document symbols from the real server', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-lsp-features-'))
    roots.push(workspace)
    await mkdir(join(workspace, 'src'), { recursive: true })
    await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'lsp-features', private: true }), 'utf8')
    await writeFile(
      join(workspace, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { strict: true, module: 'commonjs', moduleResolution: 'node', target: 'es2020' }, include: ['src'] }),
      'utf8'
    )
    await writeFile(
      join(workspace, 'src', 'model.ts'),
      [
        'export interface User { name: string; age: number }',
        'export function greet(user: User): string {',
        '  return `Hello ${user.name}`',
        '}',
        ''
      ].join('\n'),
      'utf8'
    )
    await writeFile(
      join(workspace, 'src', 'app.ts'),
      [
        "import { greet, User } from './model'",
        "const alice: User = { name: 'Alice', age: 42 }",
        'const message: string = greet(alice)',
        'console.log(message)',
        ''
      ].join('\n'),
      'utf8'
    )
    await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })

    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined
    })

    try {
      const session = await service.openLspSession({ serverId: null, filePath: 'src/app.ts' })
      expect(session.state).toBe('ready')
      // The negotiated capability set is what the server advertised, not a guess.
      expect(session.features).toEqual({
        hover: true,
        definition: true,
        references: true,
        documentSymbol: true,
        completion: true,
        rename: true
      })

      // Wait until the server has parsed the document (documentSymbol is a cheap probe).
      const symbolsReady = await waitForAsync(async () => {
        const data = await service.symbols(session.id)
        return data.symbols.length > 0 ? data : null
      })
      expect(symbolsReady).not.toBeNull()

      // Hover on the CALL `greet(alice)` (line 2, char 25): real server text that
      // names the symbol under the cursor, in tsserver's markdown form.
      const hover = await service.hover({ sessionId: session.id, line: 2, character: 25 })
      expect(hover.hover).not.toBeNull()
      expect(hover.hover).toContain('greet')
      expect(hover.hover).toContain('```typescript')

      // Definition of `greet` -> src/model.ts, `export function` line (index 1).
      // No settle here: the service follows a same-file import alias once, which is
      // what makes the FIRST cross-file definition land on the declaration.
      const definition = await service.definition({ sessionId: session.id, line: 2, character: 25 })
      // The failure message lists what the server actually returned.
      expect(definition.locations.map((location) => `${location.file}:${location.line}`)).toContain('src/model.ts:1')
      const importDefinition = await service.definition({ sessionId: session.id, line: 0, character: 10 })
      expect(importDefinition.locations.map((location) => `${location.file}:${location.line}`)).toContain('src/model.ts:1')

      // References of `greet` from its declaration, including the declaration.
      const modelSession = await service.openLspSession({ serverId: null, filePath: 'src/model.ts' })
      expect(modelSession.id).not.toBe(session.id)
      await waitForAsync(async () => {
        const data = await service.symbols(modelSession.id)
        return data.symbols.length > 0 ? data : null
      })
      // Same project-loading settle as the definition query above.
      await new Promise((resolve) => setTimeout(resolve, 4_000))
      // includeDeclaration is false, so this must find the USE in the other file.
      const references = await service.references({ sessionId: modelSession.id, line: 1, character: 17 })
      const files = references.locations.map((location) => location.file)
      expect(files).toContain('src/app.ts')
      expect(references.locations.length).toBeGreaterThanOrEqual(1)

      // Document symbols carry real positions (not line 0 for everything).
      const modelSymbols = await service.symbols(modelSession.id)
      const names = modelSymbols.symbols.map((symbol) => symbol.name)
      expect(names).toContain('User')
      expect(names).toContain('greet')
      const greetSymbol = modelSymbols.symbols.find((symbol) => symbol.name === 'greet')
      expect(greetSymbol?.line).toBe(1)
    } finally {
      await service.shutdown()
    }
  }, 180_000)
})
