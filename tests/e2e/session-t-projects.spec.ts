import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

async function projectFixture(root: string): Promise<void> {
  await mkdir(join(root, 'one'), { recursive: true }); await mkdir(join(root, 'two'), { recursive: true })
  await writeFile(join(root, 'Workspace.slnx'), '<Solution><Project Path="one/App.csproj"/><Project Path="two/App.csproj"/></Solution>')
  for (const dir of ['one', 'two']) {
    await writeFile(join(root, dir, 'App.csproj'), '<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework></PropertyGroup></Project>')
    await writeFile(join(root, dir, 'Main.cs'), `class ${dir} { string Value = "${dir}-real-source"; }`)
  }
}
test('T-PROJ: nested collapse, duplicate labels, filter, selection and source actions survive reload', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-t-project-state-'))
  await projectFixture(root)
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } }); const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const tree = page.locator('.code-project-hierarchy')
    await tree.locator(':scope > summary').click()
    const project = (path: string) => tree.locator(`details[data-node-id=${JSON.stringify(JSON.stringify(['solution', 'Workspace.slnx', 'project', path]))}]`)
    const first = project('one/App.csproj'); const second = project('two/App.csproj')
    await expect(first).toHaveAttribute('open', '')
    await expect(second).toHaveAttribute('open', '')
    const firstId = await first.getAttribute('data-node-id'); const secondId = await second.getAttribute('data-node-id')
    expect(firstId).not.toBe(secondId)
    await tree.getByRole('button', { name: 'one/Main.cs', exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('one-real-source')
    await first.locator(':scope > summary').focus(); await page.keyboard.press('Enter')
    await expect(first).not.toHaveAttribute('open', '')
    const search = tree.getByLabel('Search project files')
    await search.fill('two/Main.cs')
    await expect(tree.getByRole('button', { name: 'two/Main.cs', exact: true })).toBeVisible()
    await expect(tree.getByRole('button', { name: 'one/Main.cs', exact: true })).toHaveCount(0)
    await tree.getByRole('button', { name: 'two/Main.cs', exact: true }).click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('two-real-source')
    const selectedId = await tree.locator('button[aria-current="true"]').locator('..').getAttribute('data-node-id')
    await page.reload(); await enterApp(page); await enterCode(page)
    await expect(search).toHaveValue('two/Main.cs')
    await expect(tree.getByRole('button', { name: 'two/Main.cs', exact: true })).toHaveAttribute('aria-current', 'true')
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('two-real-source')
    await page.locator('.code-tab[title="one/Main.cs"]').click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('one-real-source')
    await page.locator('.code-tab[title="two/Main.cs"]').click()
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('two-real-source')
    await search.fill('')
    await expect.poll(async () => await tree.locator('details.code-project-node').evaluateAll((nodes, id) => nodes.filter((node) => node.getAttribute('data-node-id') === id).map((node) => node.hasAttribute('open')), firstId)).toEqual([false])
    expect(selectedId).toBeTruthy()
    const refused = await page.evaluate(() => window.desktopApi.env.revealProjectFile({ path: '../outside.txt' }))
    expect(refused.ok).toBe(false)
    const tasks = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok && tasks.data.runs.length).toBe(0)
    expect(existsSync(join(root, 'one/obj'))).toBe(false)
    await expect(page.locator('.code-monaco-host .view-lines')).toContainText('two-real-source', { timeout: 20000 })
    await mkdir(join(process.cwd(), 'docs/implementation/session-t-evidence'), { recursive: true })
    const png = await running.app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString('base64'))
    await writeFile(join(process.cwd(), 'docs/implementation/session-t-evidence/project-state.png'), Buffer.from(png, 'base64'))
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})

test('T-PROJ: bounded large hierarchy searches real metadata without rendering every file', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-t-large-tree-'))
  await mkdir(join(root, 'src'), { recursive: true })
  const names = Array.from({ length: 1000 }, (_, i) => `src/File${String(i).padStart(4, '0')}.cs`)
  await Promise.all(names.map((name) => writeFile(join(root, name), `class C${name.replace(/\D/gu, '')} {}`)))
  await writeFile(join(root, 'App.csproj'), `<Project><ItemGroup>${names.map((name) => `<Compile Include="${name}"/>`).join('')}</ItemGroup></Project>`)
  await writeFile(join(root, 'Workspace.slnx'), '<Solution><Project Path="App.csproj"/></Solution>')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } }); const { page } = running
  try {
    await enterApp(page); await enterCode(page); await openFolder(page, root)
    const tree = page.locator('.code-project-hierarchy'); await tree.locator(':scope > summary').click()
    expect(await tree.locator('.code-project-file-row').count()).toBeLessThanOrEqual(600)
    const measuredScroll = await tree.evaluate((element) => { element.scrollTop = 100; element.dispatchEvent(new Event('scroll')); return element.scrollTop })
    expect(measuredScroll).toBeGreaterThan(0)
    await page.reload(); await enterApp(page); await enterCode(page)
    await expect.poll(async () => await tree.evaluate((element) => element.scrollTop)).toBe(measuredScroll)
    await tree.getByLabel('Search project files').fill('File0450.cs')
    await expect(tree.getByRole('button', { name: 'src/File0450.cs', exact: true })).toBeVisible()
    expect(await tree.locator('.code-project-file-row').count()).toBe(1)
    const tasks = await page.evaluate(() => window.desktopApi.codetasks.getState())
    expect(tasks.ok && tasks.data.runs).toHaveLength(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) }
})
