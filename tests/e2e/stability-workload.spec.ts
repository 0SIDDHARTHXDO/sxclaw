import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'

test('10,000 source files, cold open, rapid saves and a real module build', async () => {
  test.setTimeout(360_000)
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-modules-'))
  const running = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { app, page } = running
  try {
    // Cap concurrent writes on slower disks. The build imports every generated module.
    const paths: string[] = []
    for (let group = 0; group < 100; group++) {
      const dir = 'group-' + String(group).padStart(2, '0')
      await mkdir(join(root, dir))
      for (let offset = 0; offset < 100; offset += 20) {
        await Promise.all(Array.from({ length: 20 }, (_, i) => {
          const file = dir + '/part-' + String(offset + i).padStart(2, '0') + '.js'
          paths.push('./' + file)
          return writeFile(join(root, file), 'module.exports = ' + (group * 100 + offset + i) + '\n')
        }))
      }
    }
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'stability', private: true, scripts: { build: 'node build.js' } }))
    await writeFile(join(root, 'build.js'), [
      'const inputs = ' + JSON.stringify(paths),
      'const sum = inputs.reduce((n, path) => n + require(path), 0)',
      "if (sum !== 49995000) throw new Error('Unexpected checksum')",
      "require('node:fs').writeFileSync('result.txt', String(sum))"
    ].join('\n'))
    await enterApp(page)
    await enterCode(page)
    // Optional renderer-only stress profile. The Node build and main process
    // remain unthrottled. This is not a hardware benchmark.
    const rendererSlowdown = process.env.SXCLAW_SLOW_RENDERER === '1' ? 4 : 1
    if (rendererSlowdown > 1) {
      const client = await page.context().newCDPSession(page)
      await client.send('Emulation.setCPUThrottlingRate', { rate: rendererSlowdown })
    }
    const started = Date.now()
    await openFolder(page, root)
    const tree = page.locator('.code-tree')
    await expect(tree.getByText('group-99', { exact: true })).toBeVisible({ timeout: 60_000 })
    const opened = Date.now()
    const trust = page.locator('.trust-bar-state')
    await expect(trust).toBeEnabled()
    if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
    await expect(trust).toHaveAttribute('data-trust', 'trusted')
    await tree.getByText('group-99', { exact: true }).click()
    await tree.getByText('part-99.js', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor')
    await editor.click()
    await page.keyboard.press('Control+End')
    const saves = Date.now()
    let text = 'module.exports = 9999\n'
    for (let n = 0; n < 12; n++) {
      const suffix = ' // revision-' + n
      text += suffix
      await page.keyboard.insertText(suffix)
      await page.keyboard.press('Control+s')
    }
    await expect.poll(async () => (await readFile(join(root, 'group-99', 'part-99.js'), 'utf8')).replace(/\r\n/g, '\n')).toBe(text)
    await expect(page.locator('.code-file-dirty-badge')).toHaveCount(0)
    const saved = Date.now()
    await page.getByRole('tab', { name: 'Tasks', exact: true }).click()
    await page.locator('.code-task-row[data-task-id="npm:build"] .code-task-run').click()
    await expect(page.locator('.code-task-run-row[data-task-id="npm:build"]').first()).toHaveAttribute('data-state', 'passed', { timeout: 120_000 })
    expect(await readFile(join(root, 'result.txt'), 'utf8')).toBe('49995000')
    const results = { rendererSlowdown, files: paths.length, treeReadyMs: opened - started, twelveSavesMs: saved - saves,
      buildAndVerifyMs: Date.now() - saved, mainRss: await app.evaluate(() => process.memoryUsage().rss) }
    await mkdir(join(process.cwd(), 'docs', 'perf'), { recursive: true })
    await writeFile(join(process.cwd(), 'docs', 'perf', rendererSlowdown > 1 ? 'modules-10000-slow.json' : 'modules-10000.json'), JSON.stringify(results, null, 2))
  } finally {
    await closeApp(running)
    await rm(root, { recursive: true, force: true, maxRetries: 4 })
  }
})
