/**
 * REAL language-server editor features (Milestone 27).
 *
 * The actual app, production IdeService, a real `typescript-language-server`, real
 * IPC and Monaco: hover text from the server, F12 to a cross-file declaration,
 * Shift+F12 reference search and the document-symbol outline.
 *
 * Provisioning (once):
 *   mkdir %TEMP%\sxclaw-lsp-real
 *   npm install --prefix %TEMP%\sxclaw-lsp-real typescript-language-server@5 typescript@5.9.3 --no-save
 * A missing fixture SKIPS with that command.
 */
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

const provisioned = process.env.SXCLAW_E2E_LSP_FIXTURE ?? join(tmpdir(), 'sxclaw-lsp-real')
const serverShim = join(
  provisioned,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'typescript-language-server.cmd' : 'typescript-language-server'
)

async function openTrustedWorkspace(page: Awaited<ReturnType<typeof launchApp>>['page'], workspace: string): Promise<void> {
  await enterApp(page)
  await page.evaluate(async () => {
    await (window as unknown as { desktopApi: { workspace: { choose: () => Promise<unknown> } } }).desktopApi.workspace.choose()
  })
  const trust = page.locator('.trust-bar-state')
  await expect(trust).toBeEnabled({ timeout: 15_000 })
  if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
  await expect(trust).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })

  await enterCode(page)
  await openFolder(page, workspace)
}

test('real server: hover text, F12 to a cross-file declaration, references and outline', async () => {
  test.skip(!existsSync(serverShim), `LSP fixture not provisioned (${provisioned}); run npm install typescript-language-server@5 typescript@5.9.3 there`)
  const heavy = process.env.SXCLAW_LARGE_RENAME === '1'
  test.setTimeout(heavy ? 600_000 : 240_000)

  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-lsp-ui-'))
  await mkdir(join(workspace, 'src'), { recursive: true })
  await writeFile(join(workspace, 'package.json'), JSON.stringify({ name: 'lsp-ui', private: true }), 'utf8')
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
  const consumers = Array.from({ length: heavy ? 998 : 127 }, (_, index) => 'worker' + index)
  const workerDir = join(workspace, 'src', 'workers')
  await mkdir(workerDir)
  for (const name of consumers) {
    await writeFile(join(workerDir, name + '.ts'), "import { greet } from '../model'\nexport const result = greet({name:'" + name + "', age:42})\n")
  }
  await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })

  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  /** The product's own session state, read over real IPC: the readiness signal. */
  const sessionState = async (): Promise<string | null> =>
    await page.evaluate(async () => {
      const api = (window as unknown as {
        desktopApi: { ide: { listSessions: () => Promise<{ ok: boolean; data?: { sessions: { state: string }[] } }> } }
      }).desktopApi
      const result = await api.ide.listSessions()
      return result.ok ? (result.data?.sessions[0]?.state ?? null) : null
    })

  try {
    await openTrustedWorkspace(page, workspace)
    await page.locator('.code-tree').getByText('src', { exact: true }).click()
    await page.locator('.code-tree').getByText('app.ts', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await expect.poll(sessionState, { timeout: 90_000 }).toBe('ready')

    // --- Hover: server text at the call to `greet` --------------------------
    await editor.click()
    await page.keyboard.press('Control+G')
    await page.keyboard.type('3:25')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Control+K')
    await page.keyboard.press('Control+I')
    const hover = page.locator('.monaco-hover').first()
    await expect(hover).toBeVisible({ timeout: 30_000 })
    await expect(hover).toContainText('greet')

    // The same query over the product IPC, so a UI-wiring problem is distinguishable
    // from a language-server problem.
    const definitionViaIpc = () => page.evaluate(async () => {
      const api = (window as unknown as {
        desktopApi: {
          ide: {
            listSessions: () => Promise<{ ok: boolean; data: { sessions: { id: string; filePath: string | null }[] } }>
            definition: (input: { sessionId: string; line: number; character: number }) => Promise<
              { ok: true; data: { locations: { file: string | null; line: number }[] } } | { ok: false; error: { code: string } }
            >
          }
        }
      }).desktopApi
      const sessions = await api.ide.listSessions()
      const id = sessions.data.sessions.find(session => session.filePath?.endsWith('app.ts'))?.id
      if (id === undefined) return 'no-session'
      const result = await api.ide.definition({ sessionId: id, line: 2, character: 25 })
      return result.ok
        ? result.data.locations.map((location) => `${location.file}:${location.line}`).join(',')
        : `error:${result.error.code}`
    })
    // A newly opened tsserver project can briefly resolve the local import alias
    // before indexing its source. Require the actual cross-file result before F12.
    await expect.poll(definitionViaIpc, { timeout: 30_000 }).toContain('src/model.ts')

    // --- Go to definition (F12): lands in the OTHER file --------------------
    // The cursor is still on the call from the hover step; a click would move it.
    await page.keyboard.press('F12')
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'src/model.ts', {
      timeout: 45_000
    })

    // --- References (Shift+F12) from the declaration ------------------------
    // The cursor is on the declaration after the jump; search from there.
    await editor.click()
    await page.keyboard.press('Control+G')
    await page.keyboard.type('2:17')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Shift+F12')
    const peek = page.locator('.monaco-editor .peekview-widget, .monaco-editor .reference-zone-widget').first()
    await expect(peek).toBeVisible({ timeout: 45_000 })
    await expect(peek).toContainText('app.ts', { timeout: 30_000 })
    // The references widget owns a nested Monaco editor and a different F2 command.
    await peek.locator('.codicon-close').first().click()
    await expect(peek).not.toBeVisible()

    // --- Outline: document symbols from the server ---------------------------
    await editor.click()
    await page.keyboard.press('Control+Shift+O')
    // Monaco keeps several quick-input widgets in the DOM; only one is shown.
    const outline = page.locator('.quick-input-widget:visible').first()
    await expect(outline).toBeVisible({ timeout: 30_000 })
    // The list is virtualised, so filter to the symbol instead of reading every row.
    await page.keyboard.type('greet')
    await expect(outline).toContainText('greet', { timeout: 15_000 })
    await page.keyboard.press('Escape')

    // --- Completion over the product IPC (LANG-002) -------------------------
    const completion = await page.evaluate(async () => {
      const api = (window as unknown as {
        desktopApi: {
          ide: {
            listSessions: () => Promise<{ ok: boolean; data: { sessions: { id: string; filePath: string | null }[] } }>
            completion: (input: { sessionId: string; line: number; character: number }) => Promise<
              { ok: true; data: { items: { label: string; insertText: string; kind: number }[]; isIncomplete: boolean } } | { ok: false; error: { code: string } }
            >
          }
        }
      }).desktopApi
      const sessions = await api.ide.listSessions()
      const session = sessions.data.sessions.find((entry) => entry.filePath?.endsWith('app.ts') === true)
      if (session === undefined) return { labels: [] as string[], error: 'no-session' }
      const result = await api.ide.completion({ sessionId: session.id, line: 3, character: 12 })
      if (!result.ok) return { labels: [] as string[], error: result.error.code }
      return { labels: result.data.items.slice(0, 10).map((item) => item.label), error: null, total: result.data.items.length }
    })
    expect(completion.error).toBeNull()
    expect((completion.total ?? 0)).toBeGreaterThan(0)
    expect(completion.labels.every((label) => typeof label === 'string' && label.length > 0)).toBe(true)

    // F12 opened model.ts, which starts its OWN per-file session. The rename below
    // targets THAT session, and a starting session legitimately refuses queries
    // (IDE_SESSION_NOT_READY), so wait for it explicitly instead of assuming the
    // app.ts readiness also covered it.
    await expect.poll(async () => await page.evaluate(async () => {
      const api = (window as unknown as {
        desktopApi: { ide: { listSessions: () => Promise<{ ok: boolean; data: { sessions: { state: string; filePath: string | null }[] } }> } }
      }).desktopApi
      const sessions = await api.ide.listSessions()
      if (!sessions.ok) return null
      return sessions.data.sessions.find((entry) => entry.filePath?.endsWith('model.ts') === true)?.state ?? null
    }), { timeout: 90_000 }).toBe('ready')

    // --- Rename (LANG-006): preview, stale-file refusal, then apply ----------
    const originalModel = await readFile(join(workspace, 'src', 'model.ts'), 'utf8')
    const renameApi = (input: 'prepare' | 'apply', payload: Record<string, unknown>) => page.evaluate(async ([mode, body]) => {
      const api = (window as unknown as {
        desktopApi: {
          ide: {
            listSessions: () => Promise<{ ok: boolean; data: { sessions: { id: string; filePath: string | null }[] } }>
            prepareRename: (value: Record<string, unknown>) => Promise<
              { ok: true; data: { planId: string; files: { path: string }[]; totalEdits: number } } | { ok: false; error: { code: string; message: string } }
            >
            applyRename: (value: { planId: string }) => Promise<
              { ok: true; data: { filesChanged: string[]; totalEdits: number; undoPlanId?: string } } | { ok: false; error: { code: string; message: string } }
            >
          }
        }
      }).desktopApi
      const sessions = await api.ide.listSessions()
      const session = sessions.data.sessions.find((entry) => entry.filePath?.endsWith('model.ts') === true)
      if (session === undefined) return { ok: false, code: 'no-session' }
      if (mode === 'prepare') {
        const result = await api.ide.prepareRename({ ...body, sessionId: session.id })
        return result.ok
          ? { ok: true, planId: result.data.planId, files: result.data.files.map((file) => file.path), totalEdits: result.data.totalEdits }
          : { ok: false, code: result.error.code, message: result.error.message }
      }
      const result = await api.ide.applyRename({ planId: String(body['planId']) })
      return result.ok ? { ok: true, filesChanged: result.data.filesChanged, undoPlanId: result.data.undoPlanId } : { ok: false, code: result.error.code, message: result.error.message }
    }, [input, payload] as const)

    const firstPlan = await renameApi('prepare', { line: 1, character: 17, newName: 'welcome' })
    // Surface the REAL code in the failure instead of an opaque ok:false match.
    if (!firstPlan.ok) throw new Error(`prepare failed: ${firstPlan.code}: ${firstPlan.message ?? ''}`)
    expect(firstPlan.files).toHaveLength(consumers.length + 2)
    expect(firstPlan.totalEdits).toBeGreaterThan(0)
    expect(firstPlan.files).toEqual(expect.arrayContaining(['src/app.ts', 'src/model.ts']))

    const inspect = (planId: string, path: string) => page.evaluate(async input => {
      const api = (window as unknown as { desktopApi: { ide: {
        renameDiff: (value: typeof input) => Promise<unknown>
      } } }).desktopApi
      return api.ide.renameDiff(input)
    }, { planId, path })
    expect(await inspect(firstPlan.planId, 'src/model.ts')).toMatchObject({
      ok: true, data: { before: originalModel, after: originalModel.replace('greet', 'welcome') }
    })
    for (const path of ['package.json', '../src/model.ts']) {
      expect(await inspect(firstPlan.planId, path)).toMatchObject({ ok: false, error: { code: 'E-RENAME-INVALID' } })
    }

    // A file changed after the preview must refuse the apply, with no writes.
    await writeFile(join(workspace, 'src', 'model.ts'), originalModel + '// changed after preview\n', 'utf8')
    expect(await inspect(firstPlan.planId, 'src/model.ts')).toMatchObject({ ok: false, error: { code: 'E-RENAME-CONFLICT' } })
    const refused = await renameApi('apply', { planId: firstPlan.planId })
    expect(refused).toMatchObject({ ok: false, code: 'E-RENAME-CONFLICT' })
    expect(await readFile(join(workspace, 'src', 'app.ts'), 'utf8')).toContain('greet')
    await writeFile(join(workspace, 'src', 'model.ts'), originalModel, 'utf8')

    const started = Date.now()
    const secondPlan = await renameApi('prepare', { line: 1, character: 17, newName: 'welcome' })
    if (!secondPlan.ok) throw new Error(`second prepare failed: ${secondPlan.code}: ${secondPlan.message ?? ''}`)
    const attempts = await Promise.all([
      renameApi('apply', { planId: secondPlan.planId }),
      renameApi('apply', { planId: secondPlan.planId })
    ])
    const applied = attempts.find(attempt => attempt.ok)
    expect(attempts.filter(attempt => attempt.ok)).toHaveLength(1)
    expect(attempts.find(attempt => !attempt.ok)?.code).toBe('E-RENAME-PLAN-EXPIRED')
    console.log('Rename preview + apply (ms)', consumers.length + 2, Date.now() - started)
    const appAfter = await readFile(join(workspace, 'src', 'app.ts'), 'utf8')
    const modelAfter = await readFile(join(workspace, 'src', 'model.ts'), 'utf8')
    expect(appAfter).toContain('welcome')
    expect(appAfter).not.toContain('greet')
    expect(modelAfter).toContain('function welcome')
    expect(modelAfter).not.toContain('function greet')
    expect(applied?.filesChanged).toHaveLength(consumers.length + 2)
    const output = join(workspace, 'out')
    execFileSync(process.execPath, [join(provisioned, 'node_modules/typescript/bin/tsc'), '-p', workspace, '--outDir', output], { timeout: 90_000 })
    expect(execFileSync(process.execPath, [join(output, 'app.js')], { encoding: 'utf8' }).trim()).toBe('Hello Alice')
    for (const name of consumers) {
      expect(await readFile(join(workerDir, name + '.ts'), 'utf8')).toContain('import { welcome }')
    }
    expect(applied?.undoPlanId).toBeTruthy()
    expect(await inspect(secondPlan.planId, 'src/app.ts')).toMatchObject({ ok: false, error: { code: 'E-RENAME-PLAN-EXPIRED' } })
    expect(await inspect(applied!.undoPlanId!, 'src/app.ts')).toMatchObject({ ok: false, error: { code: 'E-RENAME-PLAN-EXPIRED' } })
    const undoStart = Date.now()
    const undone = await renameApi('apply', { planId: applied?.undoPlanId })
    console.log('Undo (ms)', Date.now() - undoStart)
    expect(undone.filesChanged).toHaveLength(consumers.length + 2)
    expect(undone.undoPlanId).toBeUndefined()
    expect(await readFile(join(workspace, 'src', 'model.ts'), 'utf8')).toBe(originalModel)
    expect(await readFile(join(workspace, 'src', 'app.ts'), 'utf8')).toContain('greet(alice)')
    for (const name of consumers) {
      expect(await readFile(join(workerDir, name + '.ts'), 'utf8')).toBe("import { greet } from '../model'\nexport const result = greet({name:'" + name + "', age:42})\n")
    }
    expect(await renameApi('apply', { planId: applied?.undoPlanId })).toMatchObject({ ok: false, code: 'E-RENAME-PLAN-EXPIRED' })

    // Repeat from the real F2 command to verify the preview, receipt and open models.
    await editor.click()
    await page.keyboard.press('Control+G')
    await page.keyboard.type('2:17')
    await page.keyboard.press('Enter')
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.monaco-editor') !== null)).toBe(true)
    await page.keyboard.press('F2')
    const dialog = page.locator('.code-rename-dialog')
    await dialog.locator('input').fill('salute', {timeout:8000})
    await dialog.getByRole('button', {name:'Preview rename'}).click()
    const filter = dialog.getByRole('searchbox', { name: 'Filter files' })
    await expect(filter).toBeVisible({ timeout: 90000 })
    const diff = dialog.locator('.rr-diff')
    await expect(diff).toContainText('salute')
    await dialog.getByRole('button', {name:'Next files'}).click()
    await expect(dialog.locator('.rr-pages')).toContainText('51')
    await dialog.getByRole('button', {name:'Previous files'}).click()
    await dialog.getByRole('button', {name:'src/app.ts', exact: true}).click()
    await expect(dialog.locator('.rr-path')).toContainText('src/app.ts')
    await expect(diff).toContainText('alice')
    await expect(diff).toContainText('salute')
    await expect(diff.locator('.char-insert').first()).toBeVisible()
    const apply = dialog.getByRole('button', { name: 'Apply rename' })
    // A file watcher notification must never intercept a modal action.
    expect(await apply.evaluate(button => {
      const box = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    })).toBe(true)
    await page.screenshot({ path: test.info().outputPath('rename-impact.png') })
    await filter.fill('nothing-matches')
    await expect(dialog.getByRole('button', { name: 'Apply rename' })).toBeDisabled()
    await filter.fill('worker10.ts')
    await expect(diff).toContainText('worker10')
    await filter.fill('model.ts')
    await expect(dialog.locator('.rr-path')).toContainText('src/model.ts')
    await expect(diff).toContainText('salute')
    await dialog.getByRole('button', {name:'Apply rename'}).click({timeout:90000})
    const receipt = page.locator('.code-rename-receipt')
    await expect(receipt).toContainText(String(consumers.length + 2), {timeout:90000})
    await page.screenshot({path:test.info().outputPath('rename-receipt.png')})
    await expect(editor.locator('.view-lines')).toContainText('salute', {timeout:30000})
    expect(await readFile(join(workerDir, 'worker10.ts'), 'utf8')).toContain('import { salute }')
    await receipt.getByRole('button', {name:'Undo rename'}).click()
    await expect(receipt).toHaveCount(0, {timeout:90000})
    await expect(editor.locator('.view-lines')).toContainText('greet', {timeout:30000})
    expect(await readFile(join(workspace, 'src', 'model.ts'), 'utf8')).toBe(originalModel)
  } catch (error) {
    await page.screenshot({path:test.info().outputPath('lsp-failure.png')}).catch(() => undefined)
    throw error
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})

test('Warehouse Audit: rename the ledger and verify inventory before and after undo', async () => {
  test.skip(!existsSync(serverShim), 'Provision the TypeScript language server fixture first')
  test.setTimeout(240_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-warehouse-'))
  const files = ['ledger.mjs', 'build.mjs', 'ledger.test.mjs']
  const read = (path: string) => readFile(join(workspace, path), 'utf8')
  const run = (args: string[]) => execFileSync(process.execPath, args, { cwd: workspace, encoding: 'utf8', timeout: 60_000 })
  const verify = () => {
    run(['--test', 'ledger.test.mjs'])
    console.log(run(['build.mjs']).trim())
    if (process.env.SXCLAW_SQL_AUDIT === '1') {
      console.log(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['audit.py'],
        { cwd: workspace, encoding: 'utf8', timeout: 60_000 }).trim())
    }
  }
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    for (const file of [...files, 'package.json', 'audit.py']) {
      await cp(join(process.cwd(), 'examples', 'warehouse-audit', file), join(workspace, file))
    }
    await cp(join(provisioned, 'node_modules'), join(workspace, 'node_modules'), { recursive: true })
    await writeFile(join(workspace, 'jsconfig.json'), JSON.stringify({
      compilerOptions: { allowJs: true, module: 'nodenext', target: 'es2022' }, include: ['*.mjs']
    }))
    const originals = await Promise.all(files.map(read))
    await openTrustedWorkspace(page, workspace)
    await page.locator('.code-tree').getByText('ledger.mjs', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.waitFor({ state: 'visible', timeout: 25_000 })
    await expect.poll(() => page.evaluate(async () => {
      const api = (window as unknown as {desktopApi: {ide: {listSessions: () => Promise<{
        data?: {sessions: {state: string}[]}
      }>}}}).desktopApi
      return (await api.ide.listSessions()).data?.sessions[0]?.state
    }), { timeout: 50_000 }).toBe('ready')
    await editor.click()
    await page.keyboard.press('Control+G')
    await page.keyboard.type('1:16')
    await page.keyboard.press('Enter')
    await page.keyboard.press('F2')
    const dialog = page.locator('.code-rename-dialog')
    await dialog.locator('#code-rename-name').fill('InventoryLedger')
    await page.keyboard.press('Enter')
    await dialog.getByRole('button', { name: 'ledger.test.mjs', exact: true }).click()
    await expect(dialog.locator('.rr-diff')).toContainText('InventoryLedger')
    await expect(dialog.locator('.char-insert').first()).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('warehouse.png') })
    await dialog.getByRole('button', { name: 'Next change' }).click()
    await dialog.getByRole('button', { name: 'Previous change' }).click()
    await dialog.getByRole('button', { name: 'Back' }).click()
    await expect(dialog.locator('#code-rename-name')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog.locator('.rr-diff')).toContainText('InventoryLedger')
    await dialog.getByRole('button', {name: 'Apply rename'}).click()
    const undo = page.getByRole('button', {name: 'Undo rename'})
    await expect(undo).toBeVisible()
    for (const file of files) expect(await read(file)).toContain('InventoryLedger')
    verify()
    const after = await read('summary.json')
    await undo.click()
    // The button changes its name to Working while disk writes are still pending.
    await expect(page.locator('.code-rename-receipt')).toHaveCount(0)
    await expect(page.locator('.code-run-error')).toHaveCount(0)
    expect(await Promise.all(files.map(read))).toEqual(originals)
    verify()
    expect(await read('summary.json')).toBe(after)
  } catch (error) {
    await page.screenshot({path:test.info().outputPath('warehouse-failure.png')}).catch(() => undefined)
    throw error
  } finally {
    await closeApp(running, false)
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined)
  }
})
