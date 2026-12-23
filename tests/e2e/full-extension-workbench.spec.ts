import {test, expect} from 'playwright/test'
import {mkdtemp, mkdir, readFile, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {launchApp, closeApp, enterApp, enterCode, openFolder} from './harness'

test('SXCLAW runs a 300-module Python project and selects an interpreter in the original window', async ({}, info) => {
  test.setTimeout(480_000)
  const workspace = await mkdtemp(join(tmpdir(), 'sxclaw-analysis-'))
  const profile = await mkdtemp(join(tmpdir(), 'sxclaw-e2e-'))
  const packages = ['ms-python.python-2026.10.0.vsix', 'formulahendry.code-runner-0.12.2.vsix'].map(name => resolve('.local/rc81-real-extensions', name))
  await mkdir(join(workspace, 'segments'))
  await writeFile(join(workspace, 'requirements.txt'), '')
  // All modules are imported and executed, so a truncated workload changes the result.
  for (let n = 0; n < 300; n++) {
    await writeFile(join(workspace, 'segments', 'part_' + n + '.py'), 'def compute():\n    return sum(range(' + n + '))\n')
  }
  await writeFile(join(workspace, 'analysis.py'), 'from pathlib import Path\nfrom importlib import import_module\nresult = sum(import_module(f"segments.part_{n}").compute() for n in range(300))\nPath(__file__).with_suffix(".result").write_text(str(result))\n')
  const running = await launchApp({profile, env:{OPENASSIST_E2E_WORKSPACE:workspace, OPENASSIST_E2E_PICK_VSIX:packages.join(';')}})
  const {page,app} = running
  try {
    await enterApp(page)
    await page.evaluate(() => window.desktopApi.workspace.choose())
    const trust = page.locator('.trust-bar-state')
    if (await trust.getAttribute('data-trust') !== 'trusted') await trust.click()
    await enterCode(page); await openFolder(page, workspace)
    await expect(page.locator('.code-ide')).toHaveAttribute('data-family','general')
    await page.locator('.code-tree').getByText('analysis.py',{exact:true}).click()
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    for (const name of ['Python','Code Runner']) {
      await page.locator('.code-extensions-install-vsix').click()
      await expect(page.locator('.sx-runtime-tools').getByRole('list', {name:'Runtime packages'}).getByText(name, {exact:true})).toBeVisible({timeout:120_000})
    }
    const tools = page.locator('.sx-runtime-tools')
    await expect(tools.getByRole('list', {name:'Runtime packages'})).toContainText('Code Runner', {timeout:100_000})
    const pythonRail = page.getByRole('button', {name:'Python', exact:true}).filter({has:page.locator('.sx-runtime-icon')})
    await expect.poll(() => pythonRail.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await pythonRail.click()
    await expect(tools.getByRole('heading', {name:'Python'})).toBeVisible()
    const choices = tools.getByRole('list',{name:'Python interpreters'}).getByRole('button')
    await expect(choices.first()).toBeVisible({timeout:100_000})
    const choice = choices.first()
    const interpreter = await choice.getAttribute('title')
    await choice.click()
    await expect(tools.locator('.sx-runtime-content')).toHaveAttribute('aria-busy','false',{timeout:100_000})
    await expect(tools.getByRole('alert')).toHaveCount(0)
    await expect(tools.getByRole('list',{name:'Python interpreters'}).getByTitle(interpreter!, {exact:true}).locator('svg')).toHaveCount(1)
    const runnerRail = page.locator('.code-activity-button[data-tool="runtime:formulahendry.code-runner"]')
    await expect.poll(() => runnerRail.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0)
    await runnerRail.click()
    await expect(tools.getByRole('heading', {name:'Code Runner'})).toBeVisible()
    await tools.getByRole('button',{name:'Run with Code Runner'}).click()
    await expect.poll(() => readFile(join(workspace,'analysis.result'),'utf8').catch(() => ''),{timeout:60_000}).toBe('4455100')
    expect(await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows().length)).toBe(1)
    await page.screenshot({path:info.outputPath('integrated-python.png')})
    await page.locator('.code-activity-button[data-tool="extensions"]').click()
    const toggle = tools.getByRole('button', { name: 'Extension tools' })
    await expect(toggle).toBeVisible()
    expect(await toggle.evaluate(button => button.parentElement!.clientHeight >= button.offsetHeight)).toBe(true)
    await toggle.click()
    await page.screenshot({path: info.outputPath('runtime-tools.png')})
    await tools.getByRole('button', {name:'Commands for Code Runner'}).click()
    await rm(join(workspace, 'analysis.result'))
    await tools.getByRole('list', {name:'Extension commands'}).getByTitle('code-runner.run', {exact:true}).click()
    await expect.poll(() => readFile(join(workspace,'analysis.result'),'utf8').catch(() => ''), {timeout:60_000}).toBe('4455100')
    await tools.getByRole('button', { name:'Packages', exact:true }).click()
    await tools.getByRole('button', { name: 'Uninstall Code Runner', exact: true }).click()
    await expect(runnerRail).toHaveCount(0, {timeout: 30_000})
    await expect(tools.getByRole('list', {name:'Runtime packages'})).toContainText('Python')
  } catch (err) {
    console.log(await page.locator('.sx-runtime-tools, .code-ext-error, .trustflow-dialog, .code-ext-host-error').allTextContents().catch(() => ['Window closed']))
    throw err
  } finally {
    await closeApp(running)
    await rm(workspace,{recursive:true,force:true,maxRetries:5})
  }
})
