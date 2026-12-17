import { test, expect, type Page } from 'playwright/test'
import { mkdtemp, writeFile, rm, readdir, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { chooseCustomOption } from './custom-select'
import { launchApp, closeApp, openFolder, enterApp, enterCode } from './harness'
import { projectTemplateFiles } from '../../apps/desktop/src/main/code-project-templates'

async function workspace(page: Page, root: string) {
  await enterApp(page)
  await enterCode(page)
  await openFolder(page, root)
  const trust = page.locator('.trust-bar-state')
  if ((await trust.getAttribute('data-trust')) !== 'trusted') await trust.click()
  await expect(trust).toHaveAttribute('data-trust', 'trusted')
  const close = page.locator('.trustflow-dialog').getByRole('button', { name: 'Close', exact: true })
  await page.addLocatorHandler(close, () => close.click())
}
async function run(page: Page, prefix: string) {
  const catalog = await page.evaluate(() => window.desktopApi.codetasks.detect())
  if (!catalog.ok) throw Error(catalog.error.message)
  const taskId = catalog.data.tasks.find((t) => t.id.startsWith(prefix))?.id
  if (!taskId) throw Error('Missing ' + prefix + ' from ' + catalog.data.tasks.map((t) => t.id).join(','))
  const result = await page.evaluate((taskId) => window.desktopApi.codetasks.run({ taskId }), taskId)
  if (!result.ok) throw Error(result.error.message)
  await expect
    .poll(
      () =>
        page.evaluate(async (id) => {
          const state = await window.desktopApi.codetasks.getState()
          if (!state.ok) throw Error(state.error.message)
          const run = state.data.runs.find((r) => r.id === id)
          if (run?.state === 'failed') throw Error(JSON.stringify(run))
          return run?.state
        }, result.data.id),
      { timeout: 90000 }
    )
    .toBe('passed')
}

test('phase two | 16 workers, allocation windows and 120 hardware D3D11 transfers', async ({}, info) => {
  test.skip(process.platform !== 'win32' || process.env.SXCLAW_TEST_GPU !== '1')
  const root = await mkdtemp(join(tmpdir(), 'sx inventory '))
  for (const { path, content } of projectTemplateFiles('cpp-cmake', 'metrics')) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
  const cmake = join(root, 'CMakeLists.txt')
  await writeFile(cmake, (await readFile(cmake, 'utf8')) + '\ntarget_link_libraries(metrics PRIVATE d3d11)\n')
  await writeFile(join(root, 'src/main.cpp'), await readFile('examples/phase2/inventory.cpp'))
  const app = await launchApp()
  const { page } = app
  try {
    await workspace(page, root)
    await run(page, 'cmake:configure')
    await run(page, 'cmake:profile')
    const created = await readdir(root)
    async function report(suffix: string) {
      const file = created.find((f) => f.endsWith(suffix))
      if (!file) throw Error('Missing ' + suffix + ' from ' + created.join(','))
      const contents = await readFile(join(root, file), 'utf8')
      await writeFile(info.outputPath(file), contents)
      await page.locator('.code-tree').getByText(file, { exact: true }).click()
      return JSON.parse(contents)
    }
    const snapshot = await report('.allocations.json')
    expect(snapshot.limited).toBe(false)
    // MSVC debug iterators may add a proxy allocation to each pmr::vector.
    const blocks = snapshot.blocks as [number, number, number][]
    const live = blocks.filter((b) => b[2] === -1)
    expect(blocks.filter((b) => b[0] === 2048 && b[2] >= 0)).toHaveLength(12288)
    expect(live.filter((b) => b[0] === 8192)).toHaveLength(1)
    const bytes = (rows: typeof blocks) => rows.reduce((sum, b) => sum + b[0], 0).toLocaleString('en-US') + ' B'
    console.log('Live', bytes(live), 'allocated and released', bytes(blocks.filter((b) => b[2] >= 0)))
    await page.getByRole('button', { name: 'Allocations', exact: true }).click()
    const memory = page.getByRole('region', { name: 'Memory comparison' })
    await expect(memory).toContainText(bytes(live))
    await expect(memory).toContainText(bytes(blocks.filter((b) => b[2] >= 0 && b[1] > 0)))
    await memory.getByLabel('Start percent').press('End')
    await expect(memory).toContainText('0 new live blocks')
    await memory.getByRole('button', { name: 'Full range' }).click()
    await expect(memory).toContainText(live.length + ' new live block')
    await memory.screenshot({ path: info.outputPath('heap.png') })
    const counters = await report('.counters.json')
    expect(counters.Limited).toBe(false)
    const events = counters.Events as { name: string; tags: string; value: number }[]
    const gpu = events
      .filter((e) => e.name === 'GPU elapsed (ms)')
      .map((e) => e.value)
      .sort((a, b) => a - b)
    expect(gpu).toHaveLength(120)
    expect(gpu[0]).toBeGreaterThan(0)
    for (const name of ['Worker scope (ms)', 'Lock wait (ms)', 'Lock held (ms)']) {
      const series = events.filter((e) => e.name === name)
      expect(series).toHaveLength(768)
      expect(new Set(series.map((e) => e.tags)).size).toBe(16)
    }
    console.log('GPU median, P95, P99 and max (ms)', gpu[59], gpu[113], gpu[118], gpu[119])
    console.log('Recorded blocks', snapshot.blocks.length, 'counter samples', events.length)
    await page.getByRole('button', { name: 'Runtime counters', exact: true }).click()
    const timings = page.getByRole('region', { name: 'GPU pass analysis' })
    await timings.getByLabel('Budget per pass (ms)').fill(String(gpu[59]))
    await expect(timings).toContainText(gpu.filter((n) => n > gpu[59]!).length + ' of 120 over budget')
    await expect(timings).toContainText(gpu[113]!.toLocaleString('en-US', { maximumFractionDigits: 3 }) + ' ms')
    const dismiss = page.getByRole('button', { name: 'Clear all', exact: true }).first()
    if (await dismiss.isVisible()) await dismiss.click()
    await timings.screenshot({ path: info.outputPath('gpu.png') })
    const threads = page.getByRole('region', { name: 'Thread timing' })
    await expect(threads).toContainText('16 thread and scope pairs')
    await threads.getByLabel('Filter workers').fill('absent')
    await expect(threads).toContainText('0 thread and scope pairs')
    await threads.getByLabel('Filter workers').fill('Inventory')
    await expect(threads.locator('article').first()).toContainText('48')
    await threads.getByRole('button', { name: 'More workers' }).click()
    await expect(threads.locator('article')).toHaveCount(16)
  } catch (error) {
    await page.screenshot({ path: info.outputPath('error.png') }).catch(() => undefined)
    throw error
  } finally {
    await closeApp(app)
    await rm(root, { recursive: true, force: true, maxRetries: 15 })
  }
})

test('phase two | debugpy switches real paused threads and invalidates stale selections', async ({}, info) => {
  test.skip(!process.env.SXCLAW_TEST_THREADS, 'Needs Python with debugpy')
  const root = await mkdtemp(join(tmpdir(), 'sx paused '))
  await mkdir(join(root, '.vscode'))
  await writeFile(
    join(root, '.vscode', 'launch.json'),
    JSON.stringify({
      version: '0.2.0',
      configurations: [
        {
          name: 'Thread lab',
          type: 'python',
          request: 'launch',
          program: '$' + '{workspaceFolder}/app.py',
          stopOnEntry: false
        }
      ]
    })
  )
  const source = await readFile('examples/phase2/workers.py', 'utf8')
  await writeFile(join(root, 'app.py'), source)
  const app = await launchApp({ env: { OPENASSIST_E2E_WORKSPACE: root } })
  const { page } = app
  try {
    await workspace(page, root)
    await page.locator('.code-tree').getByText('app.py', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await editor.click()
    const line = source.split('\n').findIndex((row) => row.includes('# pause here')) + 1
    await page.keyboard.press('Control+G')
    await page.keyboard.type(String(line) + ':1')
    await page.keyboard.press('Enter')
    await page.keyboard.press('F9')
    await page.getByRole('button', { name: 'Run and Debug', exact: true }).click()
    await expect(page.locator('.code-debug-bp-row')).toHaveAttribute('title', 'app.py:' + line)
    await chooseCustomOption(page, page.locator('#code-debug-launch-config'), 'Thread lab')
    await page.getByRole('button', { name: 'Run configuration', exact: true }).click()
    await expect(page.locator('.code-debug-frame').first()).toHaveAttribute(
      'title',
      new RegExp('app.py:' + line + '$'),
      { timeout: 90000 }
    )
    const panel = page.getByRole('region', { name: 'Thread inspector' })
    await panel.getByRole('button', { name: 'Pin locals' }).click()
    await panel.getByRole('button', { name: 'Inspect threads' }).click()
    const filter = panel.getByLabel('Search threads or frames')
    await filter.fill('Depot-07')
    const target = panel.getByRole('button', { name: /Depot-07/ })
    await expect(target).toHaveCount(1)
    const getSession = () =>
      page.evaluate(async () => {
        const result = await window.desktopApi.dap.listSessions()
        if (!result.ok) throw Error(result.error.message)
        return result.data.sessions[0]!
      })
    const before = await getSession()
    expect(before.threadInspection!.total).toBeGreaterThanOrEqual(13)
    await target.click()
    await expect(target).toHaveAttribute('aria-pressed', 'true')
    const workerFrame = page.locator('.code-debug-frame').filter({ hasText: 'consolidate' }).first()
    await workerFrame.click()
    const local = page.locator('.code-debug-var').filter({ hasText: 'depot_id' }).first()
    await expect(local.locator('.code-debug-var-value')).toHaveText('7')
    const difference = panel.locator('.sx-local-diff > div').filter({ hasText: 'depot_id' })
    await expect(difference.locator('del')).toHaveText('Out of scope')
    await expect(difference.locator('ins')).toHaveText('7')
    const after = await getSession()
    expect(after.threadInspection!.selected).not.toBe(before.threadInspection!.selected)
    expect(after.lastStop).toEqual(before.lastStop)
    console.log(
      'Threads',
      after.threadInspection!.total,
      'original stop',
      before.lastStop,
      'selected',
      after.threadInspection!.selected
    )
    await panel.screenshot({ path: info.outputPath('debug.png') })
    await panel.getByRole('button', { name: 'Clear baseline' }).click()
    await panel.getByRole('button', { name: 'Pin locals' }).click()
    await expect(panel.locator('.sx-local-diff summary')).toContainText('consolidate')
    await expect(panel.locator('.sx-local-diff summary')).toContainText('0 changes')
    await panel.getByRole('button', { name: 'Refresh stacks' }).click()
    await expect.poll(async () => (await getSession()).threadInspection?.id).not.toBe(before.threadInspection!.id)
    const stale = await page.evaluate(
      (s) =>
        window.desktopApi.dap.control({
          action: 'select-thread',
          sessionId: s.id,
          snapshotId: s.threadInspection!.id,
          threadId: s.lastStop!.threadId!
        }),
      before
    )
    expect(stale.ok).toBe(false)
    await page.getByRole('button', { name: 'Disconnect', exact: true }).click()
  } catch (error) {
    await page.screenshot({ path: info.outputPath('error.png') }).catch(() => undefined)
    throw error
  } finally {
    await closeApp(app)
    await rm(root, { recursive: true, force: true, maxRetries: 15 })
  }
})

test('phase two | distinguish recorded lock inversion and repeated retention from repaired traces', async ({}, info) => {
  const fixture = process.env.SXCLAW_LOCK_LAB
  test.skip(!fixture, 'Needs audit and repaired MSVC profiler recordings')
  const root = await mkdtemp(join(tmpdir(), 'sx lock records '))
  for (const state of ['audit', 'repaired']) {
    const dir = join(fixture!, state)
    for (const ext of ['allocations', 'counters']) {
      const path = (await readdir(dir)).find((name) => name.endsWith('.' + ext + '.json'))
      if (!path) throw Error('Missing ' + state + ' ' + ext)
      await writeFile(join(root, state + '.' + ext + '.json'), await readFile(join(dir, path)))
    }
  }
  const app = await launchApp()
  const { page } = app
  try {
    await workspace(page, root)
    for (const state of ['audit', 'repaired']) {
      for (const [ext, tab, region, warning] of [
        ['allocations', 'Allocations', 'Memory comparison', 'Repeated retention'],
        ['counters', 'Runtime counters', 'Thread timing', 'Potential deadlock']
      ] as const) {
        await page
          .locator('.code-tree')
          .getByText(state + '.' + ext + '.json', { exact: true })
          .click()
        await page.getByRole('button', { name: tab, exact: true }).click()
        await expect(page.getByRole('region', { name: region })).toBeVisible()
        const alert = page.locator('.sx-risk').filter({ hasText: warning })
        if (state === 'audit') {
          await expect(alert).toContainText(ext === 'allocations' ? '262,144 B' : 'Catalog -> Documents')
          if (ext === 'counters') await expect(alert).toContainText('Documents -> Catalog')
          await alert.screenshot({ path: info.outputPath(ext + '.png') })
        } else await expect(alert).toHaveCount(0)
      }
    }
  } catch (err) {
    await page.screenshot({ path: info.outputPath('error.png') }).catch(() => {})
    throw err
  } finally {
    await closeApp(app)
    await rm(root, { recursive: true, force: true, maxRetries: 12 })
  }
})
