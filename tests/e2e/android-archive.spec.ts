import { pickDropdown } from './custom-select'
import { expect, test } from 'playwright/test'
import { mkdtemp, copyFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('compare Android packages in the editor without extracting or launching them', async () => {
  test.setTimeout(120_000)
  const output = process.env.SXCLAW_TEST_ANDROID_OUTPUT
  test.skip(!output, 'Requires Gradle debug APK and app bundle')
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-archive-'))
  const apk = join(root, 'build-one.apk')
  const aab = join(root, 'build-two.aab')
  await copyFile(join(output!, 'apk/debug/app-debug.apk'), apk)
  await copyFile(join(output!, 'bundle/debug/app-debug.aab'), aab)
  await writeFile(join(root, 'damaged.aab'), 'invalid archive')
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, root)
    const tree = page.locator('.code-tree')
    const view = page.getByRole('region', { name: 'Android package analysis' })
    await tree.getByText('build-one.apk', {exact:true}).click()
    await expect(view).toContainText('DEX bytecode')
    await expect(view).toContainText('Resources')
    await expect(view).toContainText('Manifests')
    await view.getByText('Largest files', {exact:false}).first().click()
    await expect(view.locator('li').first()).toContainText('classes.dex')
    await tree.getByText('build-two.aab', {exact:true}).click()
    await pickDropdown(view.getByLabel('Compare with', { exact: true }), 'build-one.apk')
    const change = (await stat(aab)).size - (await stat(apk)).size
    await expect(view.getByRole('status')).toContainText(change > 0 ? '+' : change < 0 ? '−' : '0 B')
    await expect(view.getByRole('table')).toContainText('Δ packed')
    for (const path of ['build-one.apk','build-two.aab']) {
      const result = await page.evaluate(path => window.desktopApi.codefs.inspectFile({path}), path)
      if (!result.ok || !result.data.archive?.ok) throw new Error('No directory')
      const { entries, groups, largest } = result.data.archive
      expect(groups.reduce((n, g) => n + g.count, 0)).toBe(entries)
      expect(largest.length).toBeLessThanOrEqual(20)
      console.log(path, entries, groups.find(g => g.label === 'DEX bytecode')?.compressed)
    }
    await tree.getByText('damaged.aab', {exact:true}).click()
    await expect(page.locator('.sx-file-inspection')).toContainText('Incomplete or invalid package')
  } finally {
    await closeApp(running)
    await rm(root,{recursive:true,force:true,maxRetries:5})
  }
})
