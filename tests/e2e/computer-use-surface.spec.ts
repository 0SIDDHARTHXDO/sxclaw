import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

/**
 * AH — the Computer Use surface through the real app IPC: explicit user-initiated
 * screen preview (shown locally only), live guidance admission, and honest
 * refusal paths. No desktop actuation happens in this suite.
 */
test('AH-CU-01: preview, guidance and refusal paths through real IPC', async () => {
  test.setTimeout(180_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)

    // Disabled by default: preview is refused with the named code, no capture.
    const disabled = await page.evaluate(() => window.desktopApi.computerUse.previewScreen())
    expect(disabled).toMatchObject({ ok: false, error: { code: 'E-CU-001' } })

    // Guidance without a session is refused honestly.
    const orphan = await page.evaluate(() => window.desktopApi.computerUse.guide({ text: 'no session yet' }))
    expect(orphan).toMatchObject({ ok: false, error: { code: 'E-CU-INVALID' } })

    // The user enables Computer Use in Settings; preview then captures ONE local
    // frame (the test machine's own screen, displayed to the test only, never
    // written to disk) and view() reflects it.
    const enabled = await page.evaluate(() => window.desktopApi.computerUse.updateSettings({ enabled: true }))
    expect(enabled.ok).toBe(true)
    const preview = await page.evaluate(() => window.desktopApi.computerUse.previewScreen())
    expect(preview.ok).toBe(true)
    if (preview.ok) {
      expect(preview.data.pngBase64).not.toBeNull()
      expect(preview.data.width).toBeGreaterThan(0)
      expect(preview.data.height).toBeGreaterThan(0)
    }
    const view = await page.evaluate(() => window.desktopApi.computerUse.getView())
    expect(view.ok && view.data.width).toBe((preview as { ok: true; data: { width: number } }).data.width)

    // The UI exposes the preview control in the Computer settings panel.
    await page.locator('.right-panel [role="tab"]', { hasText: 'Settings' }).click()
    await page.locator('.settings-groups').getByRole('button',{name:'Computer Use',exact:true}).click()
    await expect(page.getByRole('button', { name: /Preview my screen|Capturing…/ })).toBeVisible()
  } finally {
    await closeApp(running)
  }
})

test('chat requests desktop consent and verifies a real Notepad window', async () => {
  test.setTimeout(300_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const draft = page.locator('.chat-pane textarea').last()
    await page.getByRole('button', {name:'Computer Use',exact:true}).click()
    await draft.fill('Open Notepad')
    await draft.press('Enter')
    await expect(page.getByRole('region', { name: 'Desktop task' })).toHaveCount(0)
    await page.locator('.approval-actions .secondary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('did not approve')
    await expect(draft).toHaveValue('Open Notepad')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('Notepad is open', { timeout: 40_000 })
    await expect(draft).toHaveValue('')
  } finally {
    await closeApp(running)
  }
})

test('opens installed PowerPoint through the approved native application path', async () => {
  test.skip(!process.env.SXCLAW_TEST_POWERPOINT, 'Requires an installed copy of Microsoft PowerPoint')
  test.setTimeout(90_000)
  const running = await launchApp()
  try {
    const { page } = running
    await enterApp(page)
    const draft = page.locator('.chat-pane textarea').last()
    await page.getByRole('button', {name:'Computer Use',exact:true}).click()
    await page.getByRole('button', {name:'Operator settings'}).click()
    const panel = page.getByRole('region', { name: 'Desktop task' })
    await panel.getByRole('checkbox', { name: 'PowerPoint', exact: true }).check()
    await panel.getByRole('button', {name:'Close',exact:true}).click()
    await draft.fill('Open PowerPoint')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText('PowerPoint is open', { timeout: 45_000 })
  } finally { await closeApp(running) }
})

test('desktop words keep Talk selected until the user clicks Computer Use', async () => {
  const running = await launchApp()
  try {
    const {page} = running
    await enterApp(page)
    const draft = page.locator('.chat-pane textarea').last()
    const task = 'open youtube in my browser in a new tab'
    await draft.fill(task)
    await draft.press('Enter')
    const toggle = page.getByRole('button',{name:'Computer Use',exact:true})
    await expect(toggle).toHaveAttribute('aria-pressed','false')
    await expect(page.getByRole('region', {name:'Desktop task'})).toHaveCount(0)
    const mode = page.locator('.composer-preferences .mode-chip').first().getByRole('button')
    await mode.click()
    await page.getByRole('option',{name:'Web Search',exact:true}).click()
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed','true')
    await draft.press('Enter')
    await expect(page.locator('.computer-chat-status')).toContainText(/operator model/i)
    await page.getByRole('button',{name:'Operator settings'}).click()
    const panel = page.getByRole('region', {name:'Desktop task'})
    await expect(panel).toBeVisible()
    await panel.getByRole('checkbox',{name:'Chrome',exact:true}).check()
    await panel.getByLabel('Action limit').selectOption('80')
    await expect(draft).toHaveValue(task)
    await expect(panel.getByLabel('Screen operator')).toBeVisible()
    await expect(page.locator('.composer-wrap')).toBeVisible()
    await panel.getByRole('button',{name:'Close',exact:true}).click()
    await toggle.click()
    await expect(mode).toContainText('Web Search')
    await toggle.click()
    await page.reload()
    await enterApp(page)
    await expect(toggle).toHaveAttribute('aria-pressed','false')
  } finally { await closeApp(running) }
})
