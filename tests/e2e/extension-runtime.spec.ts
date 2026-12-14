/**
 * Session J — real extension API, prompt, output and webview acceptance.
 *
 * Every fixture is a real VSIX archive installed through the production extractor,
 * permission review and disposable extension host. No renderer extension component
 * is mocked: trees, output, prompts and webviews all cross the real IPC boundaries.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { expect, test, type ElectronApplication, type Page } from 'playwright/test'
import { closeApp, enterApp, enterCode, launchApp, openFolder } from './harness'
import { buildFixtureVsixFrom } from './vsix-fixture'
import { captureView, stabilize } from './visual-capture'

const captureEvidence = async (page: Page, name: string): Promise<void> => {
  const path = test.info().outputPath(name)
  await page.screenshot({ timeout: 90_000, path })
  await test.info().attach(name, { path, contentType: 'image/png' })
}
const fixture = (name: string): string => resolve(process.cwd(), 'tests', 'fixtures', name)

const workspace = (name: string, readme: string): string => {
  const directory = join(mkdtempSync(join(tmpdir(), 'sxclaw-ext-j-')), name)
  mkdirSync(join(directory, 'src'), { recursive: true })
  writeFileSync(join(directory, 'README.md'), `${readme}\n`, 'utf8')
  writeFileSync(join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', private: true }), 'utf8')
  writeFileSync(join(directory, 'src', 'index.js'), 'export const answer = 42\n', 'utf8')
  return directory
}

const openExtensions = async (page: Page): Promise<void> => {
  if (!(await page.locator('.code-extensions').isVisible().catch(() => false))) {
    await page.getByRole('button', { name: 'Extensions', exact: true }).click()
  }
  await expect(page.locator('.code-extensions')).toBeVisible()
}

const trust = async (page: Page): Promise<void> => {
  const bar = page.locator('.trust-bar-state')
  await expect(bar).toBeEnabled({ timeout: 15_000 })
  if ((await bar.getAttribute('data-trust')) !== 'trusted') await bar.click()
  await expect(bar).toHaveAttribute('data-trust', 'trusted', { timeout: 10_000 })
}

const installNext = async (page: Page, title: string): Promise<ReturnType<Page['locator']>> => {
  await openExtensions(page)
  await page.locator('.code-extensions-install-vsix').click()
  const card = page.locator('.code-ext-card', { hasText: title }).first()
  await expect(card).toBeVisible({ timeout: 40_000 })
  await expect(card).toHaveAttribute('data-enabled', 'true')
  return card
}

const approveAll = async (card: ReturnType<Page['locator']>): Promise<void> => {
  await card.getByRole('button', { name: 'Approve selected', exact: true }).click()
  await expect(card.locator('.code-ext-permission-row[data-approved="false"]')).toHaveCount(0, { timeout: 30_000 })
}

const runPaletteCommand = async (page: Page, title: string): Promise<void> => {
  await page.keyboard.press('Control+Shift+P')
  const palette = page.locator('.code-palette')
  await expect(palette).toBeVisible()
  await page.locator('.code-palette-input').fill(title)
  await expect(page.locator('.code-palette-option').first()).toBeVisible()
  await page.locator('.code-palette-input').press('Enter')
  await expect(palette).toHaveCount(0)
}

const openSecondWindow = async (app: ElectronApplication, page: Page, path: string): Promise<Page> => {
  const next = app.waitForEvent('window')
  await page.evaluate(async (folder) => await (window as unknown as {
    desktopApi: { window: { openNew: (input: { path: string }) => Promise<unknown> } }
  }).desktopApi.window.openNew({ path: folder }), path)
  const second = await next
  await second.waitForLoadState('domcontentloaded')
  if (!(await second.locator('.app-shell').isVisible().catch(() => false))) await enterApp(second)
  await enterCode(second)
  return second
}

test('real Uri/workspace.fs, tree, output channel, Quick Pick and validated Input Box', async () => {
  test.setTimeout(300_000)
  const project = workspace('developer-tools', 'fixture-readme-ok')
  writeFileSync(join(project, 'NOTES.md'), 'notes-original\n', 'utf8')
  writeFileSync(join(project, 'LARGE.txt'), 'large line\n'.repeat(110_000), 'utf8')
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ext-j-root-'))
  const vsix = buildFixtureVsixFrom(fixture('vsix-developer-tools'), join(parent, 'sxclaw.fixture-developer-tools-1.0.0.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: vsix, OPENASSIST_E2E_AUTH_CONSENT: 'allow' } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, project)
    await trust(page)
    const card = await installNext(page, 'SXCLAW Developer Tools')
    await expect(card.locator('.code-ext-permission-row')).toHaveCount(10)
    await approveAll(card)

    // E1: open the contributed view; the real async provider reads README through workspace.fs.
    const activity = page.locator('.code-activity-button[data-container-id="sxclawTools"]')
    await expect(activity).toBeVisible({ timeout: 20_000 })
    await activity.click()
    const view = page.locator('.code-ext-views[data-container-id="sxclawTools"]')
    await expect(view).toBeVisible({ timeout: 30_000 })
    const readme = page.locator('li[data-node-id="readme"] > .code-ext-tree-row')
    await expect(readme).toBeVisible({ timeout: 30_000 })
    await readme.click()
    const content = page.locator('li[data-node-id="readme-content"] > .code-ext-tree-row')
    await expect(content).toContainText('fixture-readme-ok', { timeout: 20_000 })
    await captureEvidence(page, '01-workspace-fs-tree.png')

    // E2: a command writes a real Output channel in the bottom panel.
    await openExtensions(page)
    // View activation starts the host. Its installed dependencies share one context/cache.
    const modules = card.locator('.code-ext-command[data-command="sxclawTools.modules"]')
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await modules.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(modules.locator('.code-ext-command-result')).toHaveText(
        '{"label":"packaged-modules-ok","cycle":"b","loads":1,"sameJson":true,"refused":3,"process":"undefined","paths":true}',
        { timeout: 20_000 })
    }
    await captureEvidence(page, '00-packaged-commonjs-modules.png')

    const readmeCommand = card.locator('.code-ext-command', { hasText: 'sxclawTools.readFile' })
    await readmeCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(readmeCommand.locator('.code-ext-command-result')).toHaveText('fixture-readme-ok', { timeout: 20_000 })
    await expect(page.locator('.code-output-body')).toContainText('readFile(file://', { timeout: 20_000 })
    await expect(page.locator('.code-output-body')).toContainText('fixture-readme-ok')
    await expect(page.getByRole('tab', { name: 'Output', exact: true })).toHaveAttribute('data-active', 'true')
    await captureEvidence(page, '02-output-channel.png')

    // The extension sees the current unsaved Monaco buffer; disk stays unchanged.
    const documentCommand = card.locator('.code-ext-command[data-command="sxclawTools.document"]')
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('fixture-readme-ok', { timeout: 20_000 })
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('"dirty":false')


    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
    const editor = page.locator('.code-monaco-host .monaco-editor').first()
    await expect(editor).toBeVisible()
    await editor.click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+End')
    await openExtensions(page)
    const selectionCommand = card.locator('.code-ext-command[data-command="sxclawTools.selection"]')
    await expect(async () => {
      await selectionCommand.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(selectionCommand.locator('.code-ext-command-result')).toContainText('"text":"fixture-readme-ok"')
      await expect(selectionCommand.locator('.code-ext-command-result')).toContainText('"line":0')
    }).toPass({ timeout: 15_000 })
    // A document beyond the extension bridge limit must clear the previous selection.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('LARGE.txt', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'LARGE.txt')
    await openExtensions(page)
    await expect(async () => {
      await selectionCommand.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(selectionCommand.locator('.code-ext-command-result')).toHaveText('{"active":false}')
    }).toPass({ timeout: 15_000 })
    await page.locator('.code-tab').filter({ hasText: 'LARGE.txt' }).locator('.code-tab-close').click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'README.md')
    await editor.click()
    await page.keyboard.press('Control+Home')
    await page.keyboard.press('Shift+ArrowRight')
    await openExtensions(page)
    await expect(async () => {
      await selectionCommand.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(selectionCommand.locator('.code-ext-command-result')).toContainText('"sameEditor":true')
      await expect(selectionCommand.locator('.code-ext-command-result')).toContainText('"heldText":"f"')
    }).toPass({ timeout: 15_000 })
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' unsaved-document-bridge')
    await openExtensions(page)
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('unsaved-document-bridge', { timeout: 20_000 })
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('"dirty":true')
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('"language":"markdown"')
    expect(readFileSync(join(project, 'README.md'), 'utf8')).not.toContain('unsaved-document-bridge')
    const editCommand = card.locator('.code-ext-command[data-command="sxclawTools.editDocument"]')
    await editCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(editCommand.locator('.code-ext-command-result')).toHaveText('{"applied":true,"stale":false}', { timeout: 20_000 })
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('extension-edit: ')
    expect(readFileSync(join(project, 'README.md'), 'utf8')).not.toContain('extension-edit: ')
    await editor.click()
    await page.keyboard.press('Control+z')
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).not.toContainText('extension-edit: ')
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('unsaved-document-bridge')

    // Saving is still the user's normal conflict-checked editor action.
    await editCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(editCommand.locator('.code-ext-command-result')).toHaveText('{"applied":true,"stale":false}')
    await editor.click()
    await page.keyboard.press('Control+s')
    await expect.poll(() => readFileSync(join(project, 'README.md'), 'utf8')).toContain('extension-edit: ')
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' extension-save-proof')
    const saveCommand = card.locator('.code-ext-command[data-command="sxclawTools.saveDocument"]')
    await saveCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(saveCommand.locator('.code-ext-command-result')).toHaveText('{"saved":true}', { timeout: 20_000 })
    expect(readFileSync(join(project, 'README.md'), 'utf8')).toContain('extension-save-proof')
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('"dirty":false')

    const observe = card.locator('.code-ext-command[data-command="sxclawTools.observeDocument"]')
    const observed = card.locator('.code-ext-command[data-command="sxclawTools.observedState"]')
    // The command returns a snapshot. Re-run it when the host is still delivering
    // an event instead of waiting out the entire poll budget on a stale result.
    const observedResult = observed.locator('.code-ext-command-result')
    await observe.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(observe.locator('.code-ext-command-result')).toHaveText('observing')
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' live-document-proof')
    await expect(async () => {
      await observed.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(observedResult).toContainText('live-document-proof', { timeout: 1000 })
      await expect(observedResult).toContainText('"dirty":true', { timeout: 1000 })
    }).toPass({ timeout: 15_000 })
    await editor.click()
    await page.keyboard.press('Control+s')
    await expect(async () => {
      await observed.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(observedResult).toContainText('saved', { timeout: 1000 })
      await expect(observedResult).toContainText('"dirty":false', { timeout: 1000 })
    }).toPass({ timeout: 15_000 })
    await page.locator('.code-tab').filter({ hasText: 'README.md' }).locator('.code-tab-close').click()
    await expect(async () => {
      await observed.getByRole('button', { name: 'Run', exact: true }).click()
      await expect(observedResult).toContainText('"closed":true', { timeout: 1000 })
    }).toPass({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('README.md', { exact: true }).click()
    await openExtensions(page)

    const batchCommand = card.locator('.code-ext-command[data-command="sxclawTools.batchDocument"]')
    await batchCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(batchCommand.locator('.code-ext-command-result')).toContainText('"applied":false', { timeout: 20_000 })
    await expect(batchCommand.locator('.code-ext-command-result')).not.toContainText('batch-edit: ')
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await page.locator('.code-tree').getByText('NOTES.md', { exact: true }).click()
    await expect(page.locator('.code-crumb[data-file="true"]')).toHaveAttribute('title', 'NOTES.md')
    await openExtensions(page)
    await batchCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(batchCommand.locator('.code-ext-command-result')).toContainText('"applied":true,"stale":false', { timeout: 20_000 })
    await expect(batchCommand.locator('.code-ext-command-result')).toContainText('batch-edit: notes-original')
    expect(readFileSync(join(project, 'NOTES.md'), 'utf8')).toBe('notes-original\n')
    expect(readFileSync(join(project, 'README.md'), 'utf8')).not.toContain('batch-edit: ')
    await page.locator('.code-tab').filter({ hasText: 'README.md' }).click()

    const textTypes = card.locator('.code-ext-command[data-command="sxclawTools.textTypes"]')
    await textTypes.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(textTypes.locator('.code-ext-command-result')).toHaveText('{"files":1,"proposed":"proposed","reversed":true,"startLine":0,"text":"replacement","eol":2,"shifted":4}')

    // E3a: Quick Pick is a real modal; the chosen item comes back to the host.
    const pick = card.locator('.code-ext-command', { hasText: 'sxclawTools.pick' })
    await pick.getByRole('button', { name: 'Run', exact: true }).click()
    const quick = page.locator('.code-prompt[data-kind="quickPick"]')
    await expect(quick).toBeVisible({ timeout: 15_000 })
    await captureEvidence(page, '03-quickpick-input-box.png')
    await quick.locator('.code-prompt-option', { hasText: 'Beta' }).click()
    await expect(quick).toHaveCount(0)
    await expect(page.locator('.code-output-body')).toContainText('quickPick -> Beta', { timeout: 20_000 })

    // E3b: Input Box validation calls the extension's real validateInput callback.
    const input = card.locator('.code-ext-command', { hasText: 'sxclawTools.input' })
    await input.getByRole('button', { name: 'Run', exact: true }).click()
    const box = page.locator('.code-prompt[data-kind="inputBox"]')
    await expect(box).toBeVisible({ timeout: 15_000 })
    await box.locator('.code-prompt-input').fill('ab')
    await expect(box.locator('.code-prompt-validation')).toHaveText('Use at least 3 characters', { timeout: 10_000 })
    await captureEvidence(page, '03b-input-validation.png')
    await box.locator('.code-prompt-input').fill('release-candidate')
    await expect(box.locator('.code-prompt-validation')).toHaveCount(0, { timeout: 10_000 })
    await box.getByRole('button', { name: 'Confirm', exact: true }).click()
    await expect(box).toHaveCount(0)
    await expect(page.locator('.code-output-body')).toContainText('inputBox -> release-candidate', { timeout: 20_000 })

    // URI + read-only filesystem summary, including the refused write path.
    const fsInfo = card.locator('.code-ext-command', { hasText: 'sxclawTools.fsInfo' })
    await fsInfo.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(fsInfo.locator('.code-ext-command-result')).toContainText('"scheme":"file"', { timeout: 20_000 })
    await expect(page.locator('.code-output-body')).toContainText('"writable":false', { timeout: 20_000 })

    // Session M: real scoped state and SecretStorage through the extension context.
    const state = card.locator('.code-ext-command[data-command="sxclawTools.state"]')
    await state.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(state.locator('.code-ext-command-result')).toContainText('"global":1', { timeout: 20_000 })
    await expect(state.locator('.code-ext-command-result')).toContainText('"workspace":"developer-tools"')
    await expect(state.locator('.code-ext-command-result')).toContainText('"secret":"fixture-secret-value"')

    // Stop disposes the host/channels, then Activate reloads persisted global state.
    await card.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(card.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'stopped', { timeout: 20_000 })
    await expect(page.locator('.code-output')).toHaveCount(0, { timeout: 20_000 })
    await card.getByRole('button', { name: 'Run extension', exact: true }).click()
    await expect(card.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 20_000 })
    const stateRead = card.locator('.code-ext-command[data-command="sxclawTools.stateRead"]')
    await stateRead.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(stateRead.locator('.code-ext-command-result')).toContainText('"global":1', { timeout: 20_000 })
    await expect(stateRead.locator('.code-ext-command-result')).toContainText('"workspace":"developer-tools"')

    // Session M: explicit consent returns a real local session without exposing the token text.
    const auth = card.locator('.code-ext-command[data-command="sxclawTools.auth"]')
    await auth.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(auth.locator('.code-ext-command-result')).toContainText('"account":"Local user"', { timeout: 20_000 })
    await expect(auth.locator('.code-ext-command-result')).toContainText('"hasToken":true')
    await expect(auth.locator('.code-ext-command-result')).toContainText('"scopes":["profile"]')
    const remove = card.locator('.code-ext-command[data-command="sxclawTools.authRemove"]')
    await remove.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(remove.locator('.code-ext-command-result')).toHaveText('removed', { timeout: 20_000 })
    await remove.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(remove.locator('.code-ext-command-result')).toHaveText('none', { timeout: 20_000 })

    // A save conflict must preserve external disk content and the dirty editor.
    await editor.click()
    await page.keyboard.press('Control+End')
    await page.keyboard.type(' dirty-conflict-proof')
    writeFileSync(join(project, 'README.md'), 'external-disk-wins\n', 'utf8')
    await saveCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(saveCommand.locator('.code-ext-command-result')).toHaveText('{"saved":false}', { timeout: 20_000 })
    expect(readFileSync(join(project, 'README.md'), 'utf8')).toBe('external-disk-wins\n')
    const conflict = page.locator('.code-dialog[role="dialog"]')
    await expect(conflict).toBeVisible()
    await conflict.getByRole('button', { name: 'Cancel', exact: true }).click()
    await documentCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('dirty-conflict-proof')
    await expect(documentCommand.locator('.code-ext-command-result')).toContainText('"dirty":true')

    // Final stop disposes the restarted host's channels too.
    await card.getByRole('button', { name: 'Stop', exact: true }).click()
    await expect(card.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'stopped', { timeout: 20_000 })
    await expect(page.locator('.code-output')).toHaveCount(0, { timeout: 20_000 })
  } finally {
    await closeApp(running)
    rmSync(project, { recursive: true, force: true })
    rmSync(parent, { recursive: true, force: true })
  }
})

test('a contributed webview renders real local resources, exchanges messages and is isolated', async () => {
  test.setTimeout(300_000)
  const project = workspace('webview-host', 'webview-readme')
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ext-j-webview-'))
  const vsix = buildFixtureVsixFrom(fixture('vsix-webview'), join(parent, 'sxclaw.fixture-webview-1.0.0.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: vsix } })
  const { app, page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, project)
    await trust(page)
    const card = await installNext(page, 'SXCLAW Interactive Webview')
    await expect(card.locator('.code-ext-permission-row')).toHaveCount(4)
    await approveAll(card)

    const activity = page.locator('.code-activity-button[data-container-id="sxclawWebview"]')
    await expect(activity).toBeVisible({ timeout: 20_000 })
    await activity.click()
    const view = page.locator('.code-ext-views[data-container-id="sxclawWebview"]')
    await expect(view).toBeVisible({ timeout: 30_000 })
    const iframe = page.locator('iframe.code-ext-webview-frame')
    await expect(iframe).toBeVisible({ timeout: 30_000 })
    await expect(iframe).toHaveAttribute('sandbox', 'allow-scripts')
    const frame = page.frameLocator('iframe.code-ext-webview-frame')
    await expect(frame.locator('h1')).toHaveText('SXCLAW Interactive Webview', { timeout: 30_000 })
    // The real stylesheet loaded through asWebviewUri.
    await expect(frame.locator('#ping')).toHaveCSS('background-color', 'rgb(158, 206, 106)')
    // E4: two-way messaging updates the actual DOM.
    await frame.locator('#ping').click()
    await expect(frame.locator('#status')).toHaveText('host pong for click 1', { timeout: 20_000 })
    await page.getByRole('tab', { name: 'Output', exact: true }).click()
    await expect(page.locator('.code-output-body')).toContainText('webview ping 1', { timeout: 20_000 })
    await captureEvidence(page, '04-interactive-webview.png')
    await stabilize(page)
    await captureView(app, page, '16-extension-webview.png', { view: 'Contributed sidebar webview', theme: 'dark', fixture: 'vsix-webview', expected: ['activity icon', 'sandboxed iframe', 'real extension output'] })

    // E5: no Node, preload, IDE API or ambient authority is visible to the document.
    const exposure = await frame.locator('body').evaluate(() => ({
      require: typeof (window as unknown as { require?: unknown }).require,
      process: typeof (window as unknown as { process?: unknown }).process,
      desktopApi: typeof (window as unknown as { desktopApi?: unknown }).desktopApi,
      acquire: typeof (window as unknown as { acquireVsCodeApi?: unknown }).acquireVsCodeApi
    }))
    expect(exposure).toEqual({ require: 'undefined', process: 'undefined', desktopApi: 'undefined', acquire: 'function' })

    // An external link is intercepted; a direct location change is blocked by main.
    await frame.locator('#external').click()
    await expect(view.locator('.code-ext-view-notice')).toContainText('External link blocked', { timeout: 10_000 })
    await frame.locator('body').evaluate(() => {
      try { window.location.href = 'https://example.com/escape' } catch { /* blocked */ }
    }).catch(() => undefined)
    await page.waitForTimeout(800)
    expect(page.frames().some((entry) => entry.url().includes('example.com'))).toBe(false)
    await expect(iframe).toBeVisible()

    // The extension's asWebviewUri refuses a resource outside its package.
    await page.locator('.code-output-body').click()
    await runPaletteCommand(page, 'Try Invalid Resource')
    await expect(page.locator('.code-output-body')).toContainText('invalidResource -> refused:', { timeout: 20_000 })

    // Hide the view: the provider receives disposal; a post-close message is refused truthfully.
    await page.getByRole('button', { name: 'Explorer', exact: true }).click()
    await expect(iframe).toHaveCount(0)
    await runPaletteCommand(page, 'Post After Close')
    await expect(page.locator('.code-output-body')).toContainText('postAfterClose -> no-webview', { timeout: 20_000 })
  } finally {
    await closeApp(running)
    rmSync(project, { recursive: true, force: true })
    rmSync(parent, { recursive: true, force: true })
  }
})

test('two windows keep independent extension output; denied permissions and a killed host stay isolated', async () => {
  test.setTimeout(420_000)
  const projectA = workspace('isolation-alpha', 'alpha-output')
  const projectB = workspace('isolation-beta', 'beta-output')
  const parent = mkdtempSync(join(tmpdir(), 'sxclaw-ext-j-isolation-'))
  const toolsVsix = buildFixtureVsixFrom(fixture('vsix-developer-tools'), join(parent, 'tools.vsix'))
  const failureVsix = buildFixtureVsixFrom(fixture('vsix-failure'), join(parent, 'failure.vsix'))
  const running = await launchApp({ env: { OPENASSIST_E2E_PICK_VSIX: `${toolsVsix};${failureVsix}` } })
  const { page } = running
  try {
    await enterApp(page)
    await enterCode(page)
    await openFolder(page, projectA)
    await trust(page)

    const tools = await installNext(page, 'SXCLAW Developer Tools')
    await approveAll(tools)
    const failure = await installNext(page, 'SXCLAW Failure Fixture')
    // Denied permission: declared workspace-read is not approved, so no code may run.
    await expect(failure.getByRole('button', { name: 'Run extension', exact: true })).toBeDisabled()
    await expect(failure.locator('.code-ext-permission-row[data-permission="workspace-read"]')).toHaveAttribute('data-approved', 'false')
    await approveAll(failure)
    await failure.getByRole('button', { name: 'Run extension', exact: true }).click()
    await expect(failure.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 30_000 })

    // A and C run in independent hosts at the same time.
    const toolsActivity = page.locator('.code-activity-button[data-container-id="sxclawTools"]')
    await toolsActivity.click()
    await expect(page.locator('li[data-node-id="readme"] > .code-ext-tree-row')).toBeVisible({ timeout: 30_000 })
    await openExtensions(page)
    await expect(tools.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 30_000 })
    const unsupportedCommand = failure.locator('.code-ext-command', { hasText: 'sxclawFailure.unsupported' })
    await unsupportedCommand.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(failure.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 30_000 })
    const unsupported = unsupportedCommand.locator('.code-ext-command-result')
    await expect(unsupported).toContainText('"createWebviewPanel":"undefined"', { timeout: 20_000 })
    await expect(unsupported).toContainText('workspace.fs.writeFile is not supported')
    await failure.locator('details.code-ext-capabilities').click()
    await expect(failure.locator('.code-ext-capabilities')).toContainText('window.createWebviewPanel')

    // Window A output comes from A's README.
    const readme = tools.locator('.code-ext-command', { hasText: 'sxclawTools.readFile' })
    await readme.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(page.locator('.code-output-body')).toContainText('alpha-output', { timeout: 20_000 })
    const stateA = tools.locator('.code-ext-command[data-command="sxclawTools.state"]')
    await stateA.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(stateA.locator('.code-ext-command-result')).toContainText('"global":1', { timeout: 20_000 })
    await expect(stateA.locator('.code-ext-command-result')).toContainText('"workspace":"isolation-alpha"')

    // E7: the same installed extension in a second project window is a separate host/output.
    const second = await openSecondWindow(running.app, page, projectB)
    await trust(second)
    const activityB = second.locator('.code-activity-button[data-container-id="sxclawTools"]')
    await expect(activityB).toBeVisible({ timeout: 30_000 })
    await activityB.click()
    await expect(second.locator('li[data-node-id="readme"] > .code-ext-tree-row')).toBeVisible({ timeout: 30_000 })
    await openExtensions(second)
    const cardB = second.locator('.code-ext-card', { hasText: 'SXCLAW Developer Tools' }).first()
    await cardB.locator('.code-ext-command', { hasText: 'sxclawTools.readFile' }).getByRole('button', { name: 'Run', exact: true }).click()
    await expect(second.locator('.code-output-body')).toContainText('beta-output', { timeout: 20_000 })
    await expect(second.locator('.code-output-body')).not.toContainText('alpha-output')
    const stateB = cardB.locator('.code-ext-command[data-command="sxclawTools.state"]')
    await stateB.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(stateB.locator('.code-ext-command-result')).toContainText('"workspace":"isolation-beta"', { timeout: 20_000 })
    // Global state is shared across windows; workspace state is not.
    await expect(stateB.locator('.code-ext-command-result')).toContainText('"global":2')
    await expect(page.locator('.code-output-body')).not.toContainText('beta-output')
    await captureEvidence(second, '05-second-window-output.png')

    // E8: a hanging command kills only C's host; the IDE and A's host stay running.
    const hang = failure.locator('.code-ext-command', { hasText: 'sxclawFailure.hang' })
    await hang.getByRole('button', { name: 'Run', exact: true }).click()
    await expect(hang.locator('.code-ext-command-result')).toContainText('10 seconds', { timeout: 30_000 })
    await expect(failure.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'failed', { timeout: 20_000 })
    await expect(tools.locator('.code-ext-tier1')).toHaveAttribute('data-host-state', 'running', { timeout: 20_000 })
    await expect(page.locator('.app-shell')).toBeVisible()
    await captureEvidence(page, '06-host-failure-isolation.png')
  } finally {
    await closeApp(running)
    rmSync(projectA, { recursive: true, force: true })
    rmSync(projectB, { recursive: true, force: true })
    rmSync(parent, { recursive: true, force: true })
  }
})

