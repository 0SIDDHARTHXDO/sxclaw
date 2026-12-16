import { expect, test } from 'playwright/test'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp } from './harness'

test('project setup stays scoped, asks trust first and does nothing on decline', async ({}, testInfo) => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-setup-ui-'))
  await writeFile(join(root, 'settings.gradle.kts'), 'rootProject.name = "setup-test"\ninclude(":app")\n')
  await writeFile(join(root, 'build.gradle.kts'), 'plugins { id("com.android.application") version "8.7.3" apply false }\n')
  await mkdir(join(root, 'app/src/main'), { recursive: true })
  await writeFile(join(root, 'app/src/main/AndroidManifest.xml'), '<manifest package="test.setup"/>')
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    await enterCode(page)
    await page.evaluate(async (path) => { await window.desktopApi.codefs.openFolder({ path }) }, root)
    const dialog = page.locator('.trustflow-dialog')
    await expect(dialog.getByRole('button', { name: 'Keep read-only', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Keep read-only', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.getByRole('button', { name: 'Project setup', exact: true }).click()
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Trust folder', exact: true }).click()
    await expect(dialog.getByRole('heading', { name: 'Project setup', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Approve selected tools', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Approve selected tools', exact: true })).toBeDisabled()
    // Background mode is a scheduling preference, independent of consent.
    await expect(dialog.locator('.trustflow-rows input[type="checkbox"]:checked, .trustflow-note input[type="checkbox"]:checked')).toHaveCount(0)
    await expect(dialog.getByLabel('Continue coding during setup')).toBeChecked()
    await expect(dialog).toContainText('JDK')
    await expect(dialog).toContainText('Gradle')
    await expect(dialog).toContainText('Android SDK command-line tools')
    await expect(dialog).not.toContainText('manual-python')
    await page.screenshot({ path: testInfo.outputPath('project-setup-review.png') })
    await dialog.getByRole('button', { name: 'Decline', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Review again / retry', exact: true })).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(dialog).toBeHidden()
    const pending = await page.evaluate(async path => window.desktopApi.projectSetup.pending({ workspacePath: path }), root)
    expect(pending.ok).toBe(true)
    if (pending.ok) expect(pending.data.dependencies.filter(row => row.status === 'deferred').length).toBeGreaterThan(0)
    await page.reload()
    await enterApp(page)
    await enterCode(page)
    await expect(page.locator('.trustflow-dialog')).toBeHidden()
    const reopened = await page.evaluate(async path => window.desktopApi.projectSetup.pending({ workspacePath: path }), root)
    expect(reopened.ok && reopened.data.dependencies.some(row => row.status === 'deferred')).toBe(true)
    const result = await page.evaluate(async () => window.desktopApi.env.installJobs())
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.data.filter((job) => job.trigger !== 'setup')).toHaveLength(0)
  } finally { await closeApp(running); await rm(root, { recursive: true, force: true }) }
})


test('Languages opens the approved C++ setup for the current calculator project', async ({}, info) => {
  test.setTimeout(900_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-calculator-'))
  const app = await launchApp()
  try {
    const { page } = app
    await writeFile(join(root, 'CMakeLists.txt'), 'cmake_minimum_required(VERSION 3.20)\nproject(calculator LANGUAGES CXX)\nset(CMAKE_CXX_STANDARD 20)\nadd_executable(calculator main.cpp)\n')
    await writeFile(join(root, 'main.cpp'), '#include <iostream>\nint main(){std::cout << (6 * 7) << std::endl;}\n')
    await enterApp(page)
    await enterCode(page)
    await page.evaluate(path => window.desktopApi.codefs.openFolder({path}),root)
    const dialog = page.locator('.trustflow-dialog')
    await dialog.getByRole('button',{name:'Keep read-only'}).click()
    await page.locator('.icon-rail').getByRole('button',{name:/^(AI Agent|Chat|Agent)$/i}).click()
    const side = page.locator('.right-panel')
    const settings = side.getByRole('tab',{name:'Settings',exact:true})
    if (!await settings.isVisible()) await side.locator('button').first().click()
    await settings.click()
    await page.getByRole('tab',{name:'Environment',exact:true}).click()
    const languages = page.locator('#env-tabpanel-languages')
    const cpp = languages.locator('.lang-card').filter({hasText:'C / C++'})
    await expect(cpp).toBeVisible({timeout:60_000})
    await languages.getByRole('button',{name:'Project setup',exact:true}).first().click()
    await dialog.getByRole('button',{name:'Trust folder',exact:true}).click()
    const compiler = dialog.locator('.trustflow-row').filter({hasText:/WinLibs|C \/ C\+\+ \(GCC/}).first()
    await expect(compiler).toBeVisible()
    if (process.env.SXCLAW_VERIFY_CPP_INSTALL === '1') {
      await expect(dialog.getByLabel('Continue coding during setup')).toBeChecked()
      await compiler.getByRole('checkbox').check()
      await dialog.getByRole('button',{name:'Approve selected tools'}).click()
      await expect(dialog).toBeHidden()
      await languages.getByRole('button',{name:'Project setup',exact:true}).first().click()
      await expect(compiler).toHaveAttribute('data-state','ready',{timeout:720_000})
      const result = await page.evaluate(() => window.desktopApi.env.languageToolchains())
      expect(result.ok && result.data.languages.find(row=>row.id==='cpp')?.state).toBe('ready')
    }
    await page.screenshot({path:info.outputPath('calculator-setup.png')})
  } finally {
    await closeApp(app)
    await rm(root,{recursive:true,force:true})
  }
})
