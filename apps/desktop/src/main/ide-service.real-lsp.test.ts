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

import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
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
        'export class Parser {',
        '  static parse = (n:number) => 2*n',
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
        'class Person implements User { name = "Ada"; age = 20 }',
        'function present(user: User) { return greet(user) }',
        "import { Parser } from './model'",
        'Parser.parse(12)',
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
      // No settle here. The first semantic request must reach the declaration.
      const definition = await service.definition({ sessionId: session.id, line: 2, character: 25 })
      // The failure message lists what the server actually returned.
      expect(definition.locations.map((location) => `${location.file}:${location.line}`)).toContain('src/model.ts:1')
      const importDefinition = await service.definition({ sessionId: session.id, line: 0, character: 10 })
      expect(importDefinition.locations.map((location) => `${location.file}:${location.line}`)).toContain('src/model.ts:1')
      const member = await service.definition({sessionId:session.id,line:7,character:9})
      expect(member.locations).toContainEqual(expect.objectContaining({file:'src/model.ts',line:5,character:9}))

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

      const jump = (navigation: 'typeDefinition'|'implementation'|'incomingCalls'|'outgoingCalls',
          sessionId:string,line:number,character:number) =>
        service.definition({sessionId,line,character,navigation}).then(data => data.locations.map(loc=>[loc.file,loc.line]))
      expect(await jump('typeDefinition',session.id,1,7)).toContainEqual(['src/model.ts',0])
      expect(await jump('implementation',modelSession.id,0,18)).toContainEqual(['src/app.ts',4])
      expect(await jump('incomingCalls',modelSession.id,1,17)).toContainEqual(['src/app.ts',5])
      expect(await jump('outgoingCalls',session.id,5,11)).toContainEqual(['src/model.ts',1])

      // A second tab must see the unsaved declaration in the same semantic project.
      const modelText = await readFile(join(workspace, 'src', 'model.ts'), 'utf8')
      service.sendDocumentChange({sessionId:modelSession.id,text:'// unsaved\n'+modelText})
      const moved = await service.definition({sessionId:session.id,line:7,character:9})
      expect(moved.locations).toContainEqual(expect.objectContaining({file:'src/model.ts',line:6,character:9}))
      const changed = await service.definition({sessionId:session.id,line:2,character:25})
      expect(changed.locations.map(loc=>[loc.file,loc.line])).toContainEqual(['src/model.ts',2])
      await expect(service.prepareRename({sessionId:session.id,line:2,character:25,newName:'welcome'}))
        .rejects.toMatchObject({code:'E-RENAME-CONFLICT'})
      await service.closeLspSession(session.id)
      expect((await service.symbols(modelSession.id)).symbols.some(symbol=>symbol.name==='greet')).toBe(true)
    } finally {
      await service.shutdown()
    }
  }, 180_000)

  it('reviews TS, JS and TSX consumers and refuses the plan after trust is revoked', async () => {
    const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-mixed-rename-'))
    roots.push(workspace)
    const source = 'export const units = 42\n'
    const files: Record<string, string> = {
      'tsconfig.json': JSON.stringify({ compilerOptions: { allowJs: true, jsx: 'preserve' } }),
      'model.ts': source,
      'total.js': "import { units } from './model'\nexport const total = units * 2\n",
      'view.tsx': "import { units } from './model'\nexport const view = <div>{units}</div>\n"
    }
    // Cross the project-info threshold and change a consumer after indexing.
    for (let i = 0; i < 32; i++) files['other' + i + '.ts'] = 'export const other = 0\n'
    for (const [path, content] of Object.entries(files)) await writeFile(join(workspace, path), content)
    await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })
    let trusted = true
    const service = new IdeService({
      getWorkspaceRoot: () => workspace,
      getWorkspaceTrust: () => trusted ? 'trusted' : 'untrusted',
      onEvent: () => undefined
    })
    try {
      const session = await service.openLspSession({ serverId: null, filePath: 'model.ts' })
      const plan = await service.prepareRename({ sessionId: session.id, line: 0, character: 14, newName: 'stock' })
      expect(plan.totalEdits).toBe(5)
      for (const path of ['model.ts', 'total.js', 'view.tsx']) {
        expect(await service.renameDiff(plan.planId, path)).toEqual({
          before: files[path], after: files[path]!.replaceAll('units', 'stock')
        })
      }
      files['other0.ts'] = "import { units } from './model'\nexport const recent = units + 1\n"
      await writeFile(join(workspace, 'other0.ts'), files['other0.ts'])
      const updated = await service.prepareRename({sessionId:session.id,line:0,character:14,newName:'stock'})
      expect(updated.totalEdits).toBe(7)
      expect(updated.files.map(f => f.path)).toContain('other0.ts')
      trusted = false
      await expect(service.renameDiff(plan.planId, 'model.ts')).rejects.toMatchObject({ code: 'IDE_WORKSPACE_UNTRUSTED' })
      await expect(service.applyRename(plan.planId)).rejects.toMatchObject({ code: 'IDE_WORKSPACE_UNTRUSTED' })
      for (const [path, content] of Object.entries(files)) expect(await readFile(join(workspace, path), 'utf8')).toBe(content)
    } finally {
      await service.shutdown()
    }
  }, 90_000)
})
