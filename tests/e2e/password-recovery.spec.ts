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

test('signup offers a link or code, rejects a wrong code and opens the profile after verification', async () => {
  const running = await launchApp()
  const { app, page } = running
  try {
    await app.evaluate(({ ipcMain }) => {
      const signedOut = () => ({ ok: true, data: { state: 'signed-out' } })
      for (const channel of ['auth:get-status', 'auth:sign-up-password']) {
        ipcMain.removeHandler(channel)
        ipcMain.handle(channel, signedOut)
      }
    })
    await page.reload()
    await page.getByRole('tab', { name: 'Sign up' }).click()
    await page.getByLabel('Username', {exact: true}).fill('Casey Example')
    await page.locator('input[type=email]').fill('profile.fixture@outlook.com')
    await page.locator('input[type=password]').fill('synthetic-fixture-passphrase')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
    await expect(page.getByText(/confirmation link we sent to profile.fixture@outlook.com/)).toBeVisible()
    await expect(page.locator('input[autocomplete=one-time-code]')).toHaveCount(0)
    await app.evaluate(({ ipcMain }) => {
      ipcMain.removeHandler('auth:verify-email-otp')
      ipcMain.handle('auth:verify-email-otp', (event, input) => {
        if (input.token !== '234567' || input.email !== 'profile.fixture@outlook.com') {
          return { ok: false, error: { code: 'invalid-otp', message: 'Invalid code' } }
        }
        const signedIn = {
          ok: true, data: { state: 'signed-in', user: { id: 'fixture', name: 'A long profile display name', email: input.email, avatarUrl: null } }
        }
        ipcMain.removeHandler('auth:get-status')
        ipcMain.handle('auth:get-status', () => signedIn)
        // This fixture replaces Auth IPC, so the real main process has no signed-in user.
        // Bind its simulated profile to the same synthetic account as the OTP response.
        let profile = { displayName: 'Casey Example', dateOfBirth: null, headline: null,
          interests: [], accent: 'volt', onboardingComplete: false }
        ipcMain.removeHandler('profile:get')
        ipcMain.removeHandler('profile:update')
        ipcMain.handle('profile:get', () => ({ ok: true, ownerId: 'fixture', offerSetup: !profile.onboardingComplete, data: profile }))
        ipcMain.handle('profile:update', (_event, patch) => {
          if (patch.expectedUserId !== 'fixture') throw new Error('Wrong profile owner')
          profile = { ...profile, ...patch }
          return { ok: true, ownerId: 'fixture', offerSetup: false, data: profile }
        })
        event.sender.send('auth:event', signedIn)
        return signedIn
      })
    })
    await page.getByRole('button', {name:'Back to sign in'}).click()
    await page.getByRole('tab', { name: 'Sign up' }).click()
    await page.getByRole('radio', {name:'One-time code'}).check()
    await page.locator('input[type=password]').fill('synthetic-fixture-passphrase')
    await page.getByRole('button', { name: 'Create account' }).click()
    const code = page.getByLabel('Confirmation code')
    const verify = page.getByRole('button', { name: 'Confirm email', exact: true })
    await code.fill('123')
    await expect(verify).toBeDisabled()
    await code.fill('123456')
    await verify.click()
    await expect(page.getByRole('alert')).toBeVisible()
    await code.fill('234567')
    await verify.click()
    const finish = page.locator('.onboarding-continue')
    await page.locator('.onboarding-field input').first().fill('Casey Updated')
    await finish.click()
    const setup = page.locator('.setup-progress-card')
    if (process.env.SXCLAW_PACKAGED_EXECUTABLE) await setup.getByRole('button', { name: 'Continue', exact: true }).click({timeout: 40000})
    await page.locator('.avatar-button').click()
    const identity = page.locator('.account-identity')
    await expect(identity.getByText('profile.fixture@outlook.com')).toBeVisible()
    await expect(identity.locator('strong')).toHaveText('Casey Updated')
    await expect(page.locator('.avatar-button .account-initial')).toHaveText('C')
    const rows = await identity.locator(':scope > *').evaluateAll(elements => elements.map(element => {
      const rect = element.getBoundingClientRect()
      return [rect.top, rect.bottom]
    }))
    expect(rows).toHaveLength(3)
    expect(rows[1][0]).toBeGreaterThanOrEqual(rows[0][1])
    expect(rows[2][0]).toBeGreaterThanOrEqual(rows[1][1])
  } finally {
    await closeApp(running)
  }
})
