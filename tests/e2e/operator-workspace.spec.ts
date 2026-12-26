import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('Computer Use has its own task, controls and responsive sidebar', async () => {
  const running = await launchApp()
  try {
    const { page, app } = running
    await enterApp(page)
    const rail = page.locator('.rail-items button')
    await expect(rail.first()).toHaveAccessibleName('Chat')
    await expect(rail.nth(1)).toHaveAccessibleName('Computer Use')
    await expect(page.locator('.chat-pane')).toBeVisible()
    await expect(page.locator('.op-composer')).toHaveCount(0)
    await rail.nth(1).click()
    await expect(page.locator('.chat-pane')).toHaveCount(0)
    const workspace = page.locator('.operator-space')
    await expect
      .poll(() => page.locator('.skip-link').evaluate((el) => getComputedStyle(el).position))
      .toBe('fixed')
    const team = workspace.getByRole('button', { name: 'Agent team' })
    await team.click()
    await expect(team).toHaveAttribute('aria-pressed', 'true')
    await expect(workspace.getByText(/two extra requests/)).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('workspace.png') })
    await workspace.getByRole('button',{name:'Voice input'}).click()
    await expect(workspace.getByRole('group',{name:'Dictation'})).toContainText('Win + H')
    await workspace.getByRole('button',{name:'Close voice input'}).click()
    await workspace.getByText('More settings', { exact: true }).click()
    await workspace.locator('.op-library summary').click()
    await expect(workspace.locator('.op-library')).toContainText('No saved procedures yet')
    await workspace.locator('.op-schedule summary').click()
    await expect(workspace.getByRole('button',{name:'Schedule text task'})).toBeDisabled()
    await workspace.locator('.op-schedule summary').click()
    await workspace.locator('.op-library summary').click()
    await page.locator('.rail-footer').getByRole('button', { name: 'Toggle theme' }).click()
    await app.evaluate(({ BrowserWindow }) => {
      const main = BrowserWindow.getAllWindows().find((win) => win.isVisible())!
      main.unmaximize()
      main.setSize(1024, 710)
    })
    await expect(workspace.getByRole('button', { name: 'Review task' })).toBeInViewport()
    await expect(workspace.getByRole('button', { name: 'Set up a model' })).toBeInViewport()
    await expect(workspace.locator('.op-starters button')).toHaveText([
      'Compare sources', 'Draft & review', 'Use an app', 'More tasks'
    ])
    await page.screenshot({ path: test.info().outputPath('compact.png') })
    await workspace.getByRole('button', { name: 'More tasks' }).click()
    await expect(workspace.locator('.op-starters button:not(.op-more-tasks)')).toHaveText([
      'Compare sources', 'Draft & review', 'Use an app', 'Compare exports', 'Analyse data',
      'Audit a folder', 'Check my PC', 'Diagnose & fix', 'Plan a deck', 'Check a form'
    ])
    expect((await workspace.locator('.op-mark').boundingBox())!.width).toBeLessThanOrEqual(125)
    expect((await workspace.locator('.op-composer').boundingBox())!.height).toBeLessThan(155)
    for (const area of ['.op-main', '.computer-chat-task', '.op-composer']) {
      expect(await page.locator(area).evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    }
    await page.screenshot({ path: test.info().outputPath('expanded.png') })
    await workspace.getByRole('button', { name: 'Action library' }).click()
    const actions = workspace.getByRole('dialog', { name: 'Action library' })
    await expect(actions).toBeVisible()
    await actions.getByLabel('Search actions').fill('freeze')
    await page.screenshot({ path: test.info().outputPath('actions.png') })
    await actions.getByRole('button', { name: /Freeze First Row/ }).click()
    await expect(actions).toBeHidden()
    await expect(workspace.getByLabel('Computer task')).toHaveValue(/LibreOffice Calc.*Freeze First Row/)
    await expect(workspace.getByRole('group', { name: 'Suggested approach' })).toContainText('pinned headers')
    await expect(workspace.getByLabel('Computer task')).toBeFocused()
    await workspace.getByRole('button', { name: 'Action library' }).click()
    await actions.getByLabel('Search actions').fill('nothing-here-77320')
    await expect(actions).toContainText('No matching action')
    await page.keyboard.press('Escape')
    await expect(actions).toBeHidden()
    await expect(workspace.getByLabel('Computer task')).toHaveValue(/Freeze First Row/)
    await workspace.getByLabel('Computer task').fill('')
    await workspace.getByRole('button', { name: 'Operator settings' }).click()
    await expect(workspace.locator('.computer-chat-task')).toHaveCount(0)
    await workspace.getByRole('button', { name: 'Analyse data' }).click()
    await expect(workspace.getByLabel('Computer task')).toHaveValue(/statistical summary/)
    await workspace.getByLabel('Computer task').fill('Compare these files')
    await rail.first().click()
    await expect(page.locator('.chat-pane textarea').last()).toHaveValue('')
    await rail.nth(1).click()
    await expect(workspace.getByLabel('Computer task')).toHaveValue('Compare these files')
    await expect(team).toHaveAttribute('aria-pressed', 'true')
  } finally {
    await closeApp(running)
  }
})

test('All apps is the remembered default but never carries a grant across tasks', async () => {
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const rail = page.locator('.rail-items button')
    await rail.nth(1).click()
    const panel = page.locator('.computer-chat-task')
    const wide = panel.getByRole('button', { name: 'All apps', exact: true })
    const auto = panel.getByRole('checkbox', { name: /Autonomous mode/ })
    const draft = page.getByLabel('Computer task')
    await expect(wide).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByRole('button', { name:'Fast', exact:true })).toHaveAttribute('aria-pressed','true')
    await page.screenshot({ path: test.info().outputPath('fast-home.png') })
    const adaptive = panel.getByRole('button', {name:'Auto', exact:true})
    await adaptive.click()
    await expect(adaptive).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.getByRole('button', { name:'Fast', exact:true })).toHaveAttribute('aria-pressed','false')
    await draft.fill('youtube open krke koy song bjao')
    await expect(page.locator('.op-route')).toContainText('Check that playback started')
    await expect(page.locator('.op-starters')).toHaveCount(0)
    await page.screenshot({ path: test.info().outputPath('playback.png') })
    await draft.fill('Build the project and inspect the tests')
    await expect(page.locator('.op-route')).toContainText('Check build or test output')
    await draft.fill('')
    await panel.getByText('More settings',{exact:true}).click()
    const pulse = panel.getByRole('checkbox',{name:/Pulse screen border/})
    await expect(pulse).toBeChecked()
    await pulse.uncheck()
    await expect(pulse).not.toBeChecked()
    await panel.getByText('More settings',{exact:true}).click()
    await panel.getByRole('button', { name:'Ultra', exact:true }).click()
    await page.getByRole('button', { name: 'More tasks' }).click()
    await page.getByRole('button', { name: 'Diagnose & fix' }).click()
    await expect(draft).toHaveValue(/Check PC health first/)
    await wide.click()
    await auto.check()
    await expect(panel.getByText('Notepad', { exact: true })).toHaveCount(0)
    await page.screenshot({ path: test.info().outputPath('autonomous.png') })
    await panel.getByText('More settings', { exact:true }).click()
    const monitors = panel.getByRole('checkbox',{name:/Follow across monitors/})
    await monitors.check()
    await rail.first().click()
    await rail.nth(1).click()
    await panel.getByText('More settings', { exact: true }).click()
    await expect(monitors).not.toBeChecked()
    await expect(wide).toHaveAttribute('aria-pressed', 'true')
    await expect(auto).not.toBeChecked()
    await panel.getByRole('checkbox', { name: /Work in the background/ }).check()
    await expect(wide).toHaveCount(0)
    await panel.getByRole('checkbox', { name: /Work in the background/ }).uncheck()
    await expect(wide).toHaveAttribute('aria-pressed', 'true')
    await auto.check()
    await panel.getByRole('checkbox', { name: /Learn from verified tasks/ }).uncheck()
    await draft.fill('Open Chrome')
    await draft.press('Enter')
    await expect(page.locator('.approval-preview')).toContainText('All apps')
    await expect(page.locator('.approval-preview')).toContainText('No timer')
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await expect(wide).toHaveAttribute('aria-pressed', 'true')
    await expect(draft).toHaveValue('Open Chrome')
    await draft.press('Enter')
    await expect(page.locator('.approval-preview')).toContainText('All apps')
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await panel.getByRole('button', { name:'Selected apps' }).click()
    await draft.press('Enter')
    await expect(page.locator('.computer-chat-status')).toContainText('Select Chrome')
    await expect(page.locator('.approval-preview')).toHaveCount(0)
    await page.reload()
    await enterApp(page)
    await rail.nth(1).click()
    await expect(wide).toHaveAttribute('aria-pressed', 'false')
    await wide.click()
    await expect(auto).not.toBeChecked()
  } finally {
    await closeApp(running)
  }
})

test('Check my PC gives a local read-only report without a model', async () => {
  test.setTimeout(90000)
  const running = await launchApp()
  try {
    const {page} = running
    await enterApp(page)
    await page.locator('.rail-items button').nth(1).click()
    await page.getByRole('button', {name:'More tasks'}).click()
    await page.getByRole('button', { name: 'Check my PC', exact:true }).click()
    await page.getByRole('button',{name:'Review task'}).click()
    await expect(page.locator('.approval-preview')).toContainText('No model or screen access')
    await page.locator('.approval-actions .primary-button').click()
    const status = page.locator('.computer-chat-status')
    await expect(status).toContainText('Windows checks available',{timeout:55000})
    await expect(status).toContainText('No settings were changed')
    await page.locator('.op-log summary').filter({hasText:'Task report'}).click()
    await expect(page.locator('.op-log pre')).toContainText('Free memory')
    await page.screenshot({path:test.info().outputPath('local-check.png')})
  } finally {await closeApp(running)}
})

test('Compare exports verifies an offline Excel report through Computer Use', async () => {
  test.setTimeout(90000)
  const { mkdir, readFile, writeFile } = await import('node:fs/promises')
  const { readWorkbook } = await import('../../packages/computer-use/src/spreadsheet')
  const running = await launchApp()
  try {
    const { page, app } = running
    await enterApp(page)
    await page.locator('.rail-items button').nth(1).click()
    await mkdir(test.info().outputDir, { recursive: true })
    const original = test.info().outputPath('inventory-original.csv')
    const revised = test.info().outputPath('inventory-revised.tsv')
    const output = test.info().outputPath('Inventory comparison.xlsx')
    const stress = process.env.SXCLAW_EXPORT_STRESS === '1'
    if (stress) {
      const ids = Array.from({ length: 25000 }, (_, i) => i + 1)
      const key = (id: number) => String(id).padStart(6, '0')
      await writeFile(original, 'ID,Item,Units\n' + ids.map(id => [key(id), 'Product ' + id, id].join(',')).join('\n'))
      await writeFile(revised, 'Item\tID\tUnits\n' + ids.reverse().map(id =>
        ['Product ' + id, key(id), id % 10 === 0 ? id + 1 : id].join('\t')).join('\n'))
    } else {
      await writeFile(original, 'ID,Item,Units\n001,"Pencils, blue",14\n002,Markers,4\n003,Books,11\n004,Sticky notes,8\n004,Sticky notes,5')
      await writeFile(revised, 'Item\tID\tUnits\nBooks\t003\t11\nPencils, blue\t001\t24\nSticky notes\t004\t12\nFolders\t005\t20')
    }
    // Only native file dialogs are replaced. IPC, approval, comparison and verification run in the app.
    await app.evaluate(({ dialog }, files) => {
      const paths = [files.original, files.revised]
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()!] })
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: files.output })
    }, { original, revised, output })
    await page.getByRole('button', {name:'More tasks'}).click()
    await page.getByRole('button', { name: 'Compare exports', exact: true }).click()
    await page.getByRole('button', { name: 'Review task' }).click()
    await expect(page.locator('.approval-preview')).toContainText('No screen access')
    await page.locator('.approval-actions .primary-button').click()
    const status = page.locator('.computer-chat-status')
    await expect(status).toContainText(stress ? '2500 changed and 22500 unchanged' : '1 added, 1 removed, 1 changed and 1 unchanged', { timeout: 45000 })
    await expect(status).toContainText(stress ? '0 records need review' : '3 records need review')
    const report = readWorkbook(await readFile(output))
    expect(report.ok).toBe(true)
    expect(report.sheetNames).toEqual(['Overview','Changed fields','Added','Removed','Review'])
    if (stress) {
      const changes = report.sheets[1]!.rows.slice(1)
      expect(changes.length).toBe(2500)
      for (const [index, row] of changes.entries()) {
        const id = (index + 1) * 10
        expect(row.map(cell => cell.text)).toEqual([String(id).padStart(6, '0'), 'Units', String(id), String(id + 1)])
      }
    } else {
      expect(report.sheets[1]?.rows[1]?.map(cell => cell.text)).toEqual(['001','Units','14','24'])
      expect(report.sheets[4]?.rows).toHaveLength(4)
    }
    await page.screenshot({ path: test.info().outputPath('compare-exports.png') })
  } finally {
    await closeApp(running)
  }
})
