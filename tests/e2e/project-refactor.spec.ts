import { createHash } from 'node:crypto'
import type { DesktopApi } from '@openassist/shared-contracts'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder, openSitePreview } from './harness'

test('project refactoring from the editor preserves the audit, handles new files and fixes imports', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-move-'))
  const files = ['ledger.mjs','ledger.test.mjs','build.mjs','audit.py','package.json','index.html','dashboard.mjs']
  for (const name of files) await cp(join(process.cwd(),'examples','warehouse-audit',name), join(root,name))
  const model = 'export function price(n: number) { return n * 2 }\n'
  await writeFile(join(root,'math.ts'), model)
  await writeFile(join(root,'order.ts'), 'export const total = price(42)\n')
  const read = (path: string) => readFile(join(root,path), 'utf8')
  const originals = await Promise.all(files.map(read))
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE: root}})
  const {page} = running
  try {
    await enterApp(page)
    await page.evaluate(() => (window as unknown as {desktopApi:{workspace:{choose:()=>Promise<unknown>}}}).desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust','trusted')
    await enterCode(page)
    await openFolder(page, root)
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    const dialog = page.locator('.code-rename-dialog')
    const diff = dialog.locator('.rr-diff')
    const apply = dialog.getByRole('button',{name:'Apply changes'})
    const undo = page.getByRole('button',{name:'Undo refactor'})
    const open = async (name:string, expected:string) => {
      await page.locator('.code-tree').getByText(name,{exact:true}).click()
      await expect(editor.locator('.view-lines')).toContainText(expected, {timeout:25000})
      await editor.click()
    }
    const command = async (label:string) => {
      await page.getByRole('button',{name:'Refactor',exact:true}).click()
      await page.locator('.rr-picker').getByRole('button',{name:label}).click()
      await expect(dialog).toBeVisible()
    }
    await open('ledger.mjs','Ledger')
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+Alt+M')
    await dialog.locator('#code-rename-name').fill('inventory.mjs')
    await page.keyboard.press('Enter')
    await expect(dialog.locator('.rr-list')).toContainText('inventory.mjs',{timeout:35000})
    await dialog.getByRole('button',{name:'ledger.test.mjs',exact:true}).click()
    await expect(diff).toContainText('inventory.mjs')
    await expect(diff.locator('.char-insert').first()).toBeVisible()
    await page.screenshot({path:test.info().outputPath('project-move.png')})
    await apply.click()
    await expect(undo).toBeVisible()
    expect(await read('inventory.mjs')).toContain('class Ledger')
    expect(await read('ledger.mjs')).toContain('export { Ledger }')
    expect(await read('build.mjs')).toContain('inventory.mjs')
    execFileSync(process.execPath,['--test',join(root,'ledger.test.mjs')],{timeout:30000})
    console.log(execFileSync(process.execPath,[join(root,'build.mjs')],{encoding:'utf8',timeout:60000}).trim())
    if (process.env.SXCLAW_SQL_AUDIT==='1') {
      console.log(execFileSync(process.platform==='win32'?'python':'python3',[join(root,'audit.py')],{encoding:'utf8',timeout:60000}).trim())
    }
    const preview = await openSitePreview(page)
    await expect(preview.locator('#totals')).toContainText('256 depots · 654,208 units on hand')
    await expect(preview.locator('tbody tr')).toHaveCount(256)
    await preview.locator('#filter').fill('Depot-144')
    await expect(preview.locator('tbody tr')).toHaveCount(1)
    await expect(preview.locator('tbody tr')).toContainText('Depot-144')
    await page.screenshot({path:test.info().outputPath('warehouse-preview.png')})
    await page.getByRole('button', {name:'Close preview'}).click()
    await undo.click()
    // The button changes its name to Working while disk writes are still pending.
    await expect(page.locator('.code-rename-receipt')).toHaveCount(0)
    await expect(page.locator('.code-run-error')).toHaveCount(0)
    expect(existsSync(join(root,'inventory.mjs'))).toBe(false)
    expect(await Promise.all(files.map(read))).toEqual(originals)

    await open('order.ts','price')
    await command('Fix imports')
    await dialog.getByRole('button',{name:'Review changes'}).click()
    await expect(diff).toContainText('./math')
    await apply.click()
    await expect(undo).toBeVisible()
    expect(await read('order.ts')).toContain('./math')
    await open('math.ts','price')
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    for (let i=0; i<5; i++) await page.keyboard.press('Shift+ArrowLeft')
    await expect(editor.locator('.selected-text').first()).toBeVisible()
    await command('Extract named function')
    await dialog.locator('#code-rename-name').fill('doublePrice')
    await page.keyboard.press('Enter')
    await expect(diff).toContainText('doublePrice')
    await page.screenshot({path:test.info().outputPath('extract.png')})
    await apply.click()
    await expect(dialog).toHaveCount(0)
    await expect(undo).toBeVisible()
    expect(await read('math.ts')).toContain('function doublePrice')
    execFileSync(process.execPath,[join(process.cwd(),'node_modules/typescript/bin/tsc'),'--ignoreConfig','--module','commonjs',
      '--target','es2022','--skipLibCheck','--outDir',join(root,'out'),join(root,'math.ts'),join(root,'order.ts')],{timeout:60000})
    await writeFile(join(root,'out/package.json'), JSON.stringify({type:'commonjs'}))
    const value = execFileSync(process.execPath,['-e','process.stdout.write(String(require(process.argv[1]).total))',
      join(root,'out/order.js')],{encoding:'utf8',timeout:30000})
    console.log('Compiled order', JSON.stringify(value))
    expect(value.trim()).toBe('84')
    await undo.click()
    // The button changes its name to Working while disk writes are still pending.
    await expect(page.locator('.code-rename-receipt')).toHaveCount(0)
    await expect(page.locator('.code-run-error')).toHaveCount(0)
    expect(await read('math.ts')).toBe(model)
  } catch (error) {
    console.error(error)
    await page.screenshot({path:test.info().outputPath('project-failure.png')}).catch(()=>undefined)
    throw error
  } finally {
    try { await closeApp(running) }
    finally { await rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:200}) }
  }
})

test('project move updates every consumer and protects edited destinations on undo', async () => {
  test.setTimeout(240_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-module-move-'))
  const count = process.env.SXCLAW_LARGE_REFACTOR === '1' ? 998 : 64
  const model = 'export function charge(n: number) { return n * 3 }\r\n'
  const names = Array.from({length: count}, (_, i) => 'order' + i)
  const consumer = (i: number) => "import { charge as rate } from './price'\r\nexport const amount = rate(" + i + ")\r\n"
  const entry = names.map(name => "import { amount as " + name + " } from './" + name + "'").join('\n') +
    '\nexport const total = [' + names.join(', ') + '].reduce((sum, n) => sum + n, 0)\n'
  const target = join(root, 'rates.ts')
  const read = (file: string) => readFile(join(root, file), 'utf8')
  const compile = () => {
    execFileSync(process.execPath,[join(process.cwd(),'node_modules/typescript/bin/tsc'),'-p',root],{timeout:60000})
    const result = execFileSync(process.execPath,['-e','process.stdout.write(String(require(process.argv[1]).total))',
      join(root,'out/main.js')],{encoding:'utf8',timeout:30000})
    expect(result).toBe(String(3 * count * (count - 1) / 2))
    return result
  }
  try {
    await writeFile(join(root, 'tsconfig.json'), JSON.stringify({compilerOptions: {
      module: 'commonjs', target: 'es2022', types: [], strict: true, outDir: 'out', skipLibCheck: true
    }, include: ['*.ts']}))
    await writeFile(join(root, 'price.ts'), model)
    await writeFile(join(root, 'main.ts'), entry)
    for (let i = 0; i < count; i += 32) {
      await Promise.all(names.slice(i,i+32).map((name,j) => writeFile(join(root, name + '.ts'), consumer(i+j))))
    }
    const before = compile()
    const running = await launchApp({env:{ OPENASSIST_E2E_WORKSPACE:root }})
    try {
      const page = running.page
      await enterApp(page)
      await page.evaluate(() => (window as unknown as {desktopApi:DesktopApi}).desktopApi.workspace.choose())
      const trust = page.locator('.trust-bar-state')
      await expect(trust).toBeEnabled()
      if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
      await expect(trust).toHaveAttribute('data-trust','trusted')
      const start = Date.now()
      const plan = await page.evaluate(async input => {
        const result = await (window as unknown as {desktopApi:DesktopApi}).desktopApi.ide.projectRefactor({
          action:'move', path:'price.ts', start:0, end:input.end, value:'rates.ts', baseHash:input.hash
        })
        if (!result.ok) throw new Error(result.error.message)
        return { id:result.data.planId, files:result.data.files.length, edits:result.data.totalEdits }
      }, {end:model.trim().length,hash:createHash('sha256').update(model).digest('hex')})
      const prepared = Date.now()
      expect(plan.files).toBe(count+2)
      expect(existsSync(target)).toBe(false)
      const apply = (planId:string) => page.evaluate(id =>
        (window as unknown as {desktopApi:DesktopApi}).desktopApi.ide.applyRename({planId:id}), planId)
      const applied = await apply(plan.id)
      if (!applied.ok) throw new Error(applied.error.message)
      const changed = Date.now()
      expect(applied.data.filesChanged).toHaveLength(count+2)
      expect(await read('rates.ts')).toContain('function charge')
      expect(await read('main.ts')).toBe(entry)
      expect(compile()).toBe(before)
      for (let i = 0; i < count; i++) {
        expect(await read(names[i] + '.ts')).toContain('./rates')
      }
      const undo = applied.data.undoPlanId
      if (!undo) throw new Error('No undo ID returned')
      const originalTarget = await read('rates.ts')
      const userEdit = originalTarget + '// Changed since the move\n'
      await writeFile(target,userEdit)
      const conflict = await apply(undo)
      expect(conflict.ok).toBe(false)
      if (!conflict.ok) expect(conflict.error.code).toBe('E-RENAME-CONFLICT')
      expect(await read('rates.ts')).toBe(userEdit)
      expect(await read('order0.ts')).toContain('./rates')
      console.log('Project move', {files:count+2, edits:plan.edits, prepareMs:prepared-start, applyMs:changed-prepared, total:before})
    } finally {
      await closeApp(running)
    }
  } finally {
    await rm(root,{recursive:true,force:true,maxRetries:12,retryDelay:200})
  }
})
