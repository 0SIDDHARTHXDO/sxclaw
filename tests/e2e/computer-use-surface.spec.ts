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
    await expect(page.getByRole('button', { name: /Preview my screen|Capturing…/ })).toBeVisible()
  } finally {
    await closeApp(running)
  }
})
