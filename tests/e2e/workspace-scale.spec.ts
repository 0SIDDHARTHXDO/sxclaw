import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('matches all three files, edits the final line of a 9 MiB file and opens sibling 2001', async () => {
  test.setTimeout(240000)
  const root = await mkdtemp(join(tmpdir(),'sxclaw-scale-'))
  const line = 'item'.repeat(31) + 'abc\n'
  const content = (n:number) => 'value0 \n' + line.repeat(n*8192) + 'needlesample2026 auditlastline'
  for (const size of [0,2,9]) await writeFile(join(root,'data'+size+'.txt'),content(size))
  const running = await launchApp({env:{OPENASSIST_E2E_WORKSPACE:root}})
  const {page} = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page,root)
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    const result = await page.evaluate(() => window.desktopApi.codefs.searchText({query:'needlesample2026',maxResults:100,showIgnored:false,matchCase:false}))
    if (!result.ok) throw Error(result.error.message)
    expect(result.data.hits.map(hit=>hit.file).sort()).toEqual(['data0.txt','data2.txt','data9.txt'])
    expect(result.data.truncated).toBe(false)
    const tree = page.locator('.code-tree')
    await tree.getByText('data9.txt',{exact:true}).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await expect(editor.locator('.view-lines')).toContainText('value0',{timeout:45000})
    await editor.locator('.view-line').first().click()
    await page.keyboard.press('Control+End')
    await expect(editor.locator('.view-lines')).toContainText('auditlastline')
    await page.keyboard.insertText(' saved')
    await page.keyboard.press('Control+s')
    const expected = content(9)+' saved'
    await expect.poll(async()=> (await readFile(join(root,'data9.txt'),'utf8')).replace(/\r\n/g,'\n') === expected,{timeout:30000}).toBe(true)
    const folder = join(root,'pages')
    await mkdir(folder)
    for (let n=1;n<=2001;n+=40) {
      await Promise.all(Array.from({length:Math.min(40,2002-n)},(_,i)=>writeFile(join(folder,'item'+(n+i)+'.txt'),'Opened sibling '+(n+i))))
    }
    await tree.getByText('pages',{exact:true}).click()
    await tree.getByRole('button',{name:/Load more.*2001/}).click({timeout:40000})
    await tree.getByText('item2001.txt',{exact:true}).click()
    await expect(editor.locator('.view-lines')).toContainText('Opened sibling 2001')
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})

test('100k sources: replace an in-flight search, find every shard and cap a dense query', async () => {
  test.skip(process.env.SXCLAW_LARGE_SEARCH !== '1', 'Opt in to creating 100,000 files')
  test.setTimeout(1_200_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-scale-100k-'))
  try {
    for (let shard = 0; shard < 100; shard++) {
      const dir = join(root, 'pkg' + shard)
      await mkdir(dir)
      for (let offset = 0; offset < 1000; offset += 40) {
        await Promise.all(Array.from({ length: 40 }, (_, i) => writeFile(join(dir, (offset + i) + '.ts'),
          'export const value = ' + (offset + i) + (offset + i === 999 ? ' // 🚀 shardmarker' : ''))))
      }
    }
    const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
    try {
      const { page } = running
      await enterApp(page)
      await enterCode(page)
      await openFolder(page, root)
      const results = await page.evaluate(async () => {
        const search = (query: string, maxResults = 200) =>
          window.desktopApi.codefs.searchText({ panel: true, query, maxResults, matchCase: true, showIgnored: false })
        const [old, current] = await Promise.all([search('absent_100k'), search('shardmarker')])
        const pending = search('absent_stop_100k')
        const stop = await window.desktopApi.codefs.cancelPanelSearch()
        const stopped = await pending
        const capped = await search('export const', 25)
        return { old, current, capped, stop, stopped }
      })
      expect(results.old).toMatchObject({ok:false,error:{code:'E-SEARCH-CANCELLED'}})
      expect(results.stop.ok).toBe(true)
      expect(results.stopped).toMatchObject({ok:false,error:{code:'E-SEARCH-CANCELLED'}})
      if (!results.current.ok) throw Error(results.current.error.message)
      const { hits, durationMs, searchedFiles, truncated } = results.current.data
      console.log('100k search (ms)', durationMs, 'reported searched', searchedFiles)
      expect(truncated).toBe(false)
      expect(hits.map(hit => hit.file).sort()).toEqual(Array.from({length:100}, (_,i) => 'pkg' + i + '/999.ts').sort())
      expect(hits.every(hit => hit.column === 'export const value = 999 // 🚀 '.length + 1)).toBe(true)
      if (!results.capped.ok) throw Error(results.capped.error.message)
      expect(results.capped.data.hits).toHaveLength(25)
      expect(results.capped.data.truncated).toBe(true)

      await page.locator('.code-activity-button[data-tool="search"]').click()
      const searchPanel = page.locator('.code-search-panel')
      const field = searchPanel.getByPlaceholder('Search in files…')
      await field.fill('shardmarker')
      await searchPanel.getByRole('button', { name: 'Stop', exact: true }).click()
      await expect(searchPanel.locator('.code-search-status')).toHaveCount(0)
      await expect(field).toHaveValue('shardmarker')
      await field.press('Enter')
      await expect(searchPanel.locator('.code-search-hit').first()).toContainText('shardmarker', {timeout:60000})
      await field.press('Escape')
      await expect(searchPanel.locator('.code-search-hit')).toHaveCount(0)
    } finally { await closeApp(running) }
  } finally { await rm(root, { recursive: true, force: true, maxRetries: 5 }) }
})
