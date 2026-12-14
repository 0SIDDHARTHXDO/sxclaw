import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('run a Jupyter notebook and read its executed cells in the editor', async () => {
  test.setTimeout(240_000)
  test.skip(!process.env.SXCLAW_TEST_JUPYTER, 'Requires nbconvert and a python3 kernel on PATH')
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-notebook-'))
  const source = JSON.stringify({
    nbformat: 4, nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' } },
    cells: ['subtotal = 6 * 7', 'print(subtotal)', 'if "subtotal" not in globals():\n    import time\n    for i in range(350): time.sleep(0.1)'].map((source, index) => ({
      cell_type: 'code', id: 'cell-' + index, metadata: {}, execution_count: null, outputs: [], source
    }))
  }, null, 2)
  await writeFile(join(workspace, 'order totals.ipynb'), source)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: workspace } })
  const { page } = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page)
    await openFolder(page, workspace)
    if(process.env.SXCLAW_NOTEBOOK_LOG){
      page.on('console',msg=>{if(msg.text().startsWith('kernel:'))console.log(msg.text())})
      await page.evaluate(()=>{window.desktopApi.codetasks.onEvent(event=>{
        if(event.type==='output')console.log('kernel:'+event.chunk.slice(-1500))
      })})
    }
    const tree = page.locator('.code-tree')
    await tree.getByText('order totals.ipynb', { exact: true }).click()
    const preview = page.getByRole('region', { name: 'Notebook cells' })
    await page.getByRole('button', { name: 'Notebook cells', exact: true }).click()
    await expect(preview.locator('article')).toHaveCount(3)
    const run = preview.getByRole('button',{name:'Run cell',exact:true})
    const stale = await page.evaluate(() => window.desktopApi.codetasks.notebook({
      action: 'run', path: 'order totals.ipynb', index: 0, hash: '0'.repeat(64)
    }))
    expect(stale.ok).toBe(false)
    await run.first().click()
    await expect(preview.getByRole('status')).toContainText('Cell 1 finished',{timeout:80000})
    await run.nth(1).click()
    await expect(preview.locator('pre[aria-label="Cell output"]')).toHaveText('42')
    await expect(preview.locator('details')).toContainText('subtotal')
    await preview.getByRole('button',{name:'Reset kernel'}).click()
    await expect(preview.getByRole('status')).toContainText('Kernel stopped')
    await run.nth(1).click()
    await expect(preview.getByRole('status')).toContainText('Cell failed',{timeout:80000})
    await expect(preview.locator('pre[aria-label="Cell output"]')).toContainText('NameError')
    await run.last().click()
    await preview.getByRole('button',{name:'Interrupt',exact:true}).click()
    await expect(preview.locator('article').nth(2)).toContainText('KeyboardInterrupt',{timeout:20000})
    await run.first().click()
    await expect(preview.getByRole('status')).toContainText('Cell 1 finished')
    await run.nth(1).click()
    await expect(preview.locator('article').nth(1).locator('pre[aria-label="Cell output"]')).toHaveText('42')
    await preview.getByRole('button',{name:'Reset kernel'}).click()
    await expect(preview.getByRole('status')).toContainText('Kernel stopped')
    await page.getByRole('button', { name: 'Run current file', exact: true }).click()
    const results = () => readdir(workspace).then(names => names.filter(name => /^executed-.+\.ipynb$/.test(name)))
    await expect.poll(async()=>{
      const state=await page.evaluate(()=>window.desktopApi.codetasks.getState())
      if(!state.ok)return state.error.message
      const run=state.data.runs.find(r=>r.label.startsWith('Run notebook'))
      return run?.state==='failed' ? await page.locator('body').innerText().then(s=>s.slice(-1400)) : run?.state
    },{timeout:110000}).toBe('passed')
    await expect.poll(results, { timeout: 10_000 }).toHaveLength(1)
    expect(await readFile(join(workspace, 'order totals.ipynb'), 'utf8')).toBe(source)
    const [name] = await results()
    await page.getByRole('button', { name: 'Refresh', exact: true }).first().click()
    await tree.getByText(name!, { exact: true }).click()
    await page.getByRole('button', { name: 'Notebook cells', exact: true }).click()
    await expect(preview.locator('pre[aria-label="Cell output"]')).toHaveText('42')
  } finally {
    await closeApp(running)
    await rm(workspace, { recursive: true, force: true, maxRetries: 5 })
  }
})
