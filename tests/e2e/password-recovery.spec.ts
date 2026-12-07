import { expect, test } from 'playwright/test'
import { closeApp, launchApp } from './harness'

test('password recovery directs the user to an email link', async () => {
  const running = await launchApp()
  const { app, page } = running
  try {
    // Exercise the packaged UI without sending account email from an automated test.
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('auth:get-status')
      ipcMain.handle('auth:get-status', () => ({ ok: true, data: { state: 'signed-out' } }))
      ipcMain.removeHandler('auth:start-password-reset')
      ipcMain.handle('auth:start-password-reset', (_event, input) => ({ ok: input.email === 'fixture@example.com' }))
    })
    await page.reload()
    const forgotPassword = page.getByRole('button', { name: 'Forgot password?' })
    await forgotPassword.click()
    await page.locator('input[type="email"]').fill('fixture@example.com')
    await page.getByRole('button', { name: 'Send reset link' }).click()
    await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible()
    await expect(page.locator('input[autocomplete="one-time-code"]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Back to sign in' }).click()
    await expect(forgotPassword).toBeVisible()
  } finally {
    await closeApp(running)
  }
})
