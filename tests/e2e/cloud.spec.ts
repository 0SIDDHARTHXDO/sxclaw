/**
 * Cloud computers & secure pairing (Milestones 39–43, M1).
 *
 * This journey drives the REAL renderer against the REAL main-process service: the
 * device identity is created in the OS-backed secret store, the pairing code is minted
 * by the app, a wrong code is refused with the service's own message, and Connect
 * reports the missing relay. Nothing here pretends a remote computer was reached.
 */
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('pairs this device, refuses a wrong code, and never fakes a connection', async () => {
  test.setTimeout(180_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    const computer = page.locator('.computer-workspace')
    await expect(computer).toBeVisible({ timeout: 20_000 })

    await computer.locator('.computer-nav-item', { hasText: 'Cloud computers' }).click()
    const panel = page.locator('.cloud-panel')
    await expect(panel).toBeVisible({ timeout: 20_000 })

    // --- Identity: real Ed25519 fingerprint, not a placeholder ---------------
    await expect(panel).toContainText('Device identity')
    const identityCard = panel.locator('.cloud-card').filter({ hasText: 'Device identity' })
    const fingerprint = identityCard.locator('.cloud-mono').last()
    await expect(fingerprint).toHaveText(/^[0-9A-F]{16}$/u, { timeout: 15_000 })
    // The public key is available on hover for out-of-band verification, never a secret.
    await expect(fingerprint).toHaveAttribute('title', /BEGIN PUBLIC KEY/u)

    // --- Pairing: the app mints a six-digit code -----------------------------
    const pairingCard = panel.locator('.cloud-card').filter({ hasText: 'Pairing' })
    await pairingCard.getByRole('button', { name: 'Show pairing code', exact: true }).click()
    const codeView = pairingCard.locator('.cloud-code')
    await expect(codeView).toBeVisible({ timeout: 15_000 })
    const code = (await codeView.innerText()).trim()
    expect(code).toMatch(/^\d{6}$/u)
    await expect(pairingCard.locator('.cloud-state')).toHaveAttribute('data-state', 'awaiting-peer')

    // --- A wrong code is refused by the service itself -----------------------
    const codeInput = pairingCard.locator('.code-inline-input').nth(0)
    const peerInput = pairingCard.locator('.code-inline-input').nth(1)
    const wrong = code === '000000' ? '111111' : '000000'
    await codeInput.fill(wrong)
    await peerInput.fill('Studio PC')
    await pairingCard.getByRole('button', { name: 'Confirm pair', exact: true }).click()
    const failure = panel.locator('.cloud-error')
    await expect(failure).toBeVisible({ timeout: 15_000 })
    await expect(failure).toContainText(/pairing code is not correct/iu)
    await expect(pairingCard.locator('.cloud-state')).toHaveAttribute('data-state', 'awaiting-peer')

    // --- The real code pairs the device --------------------------------------
    await codeInput.fill(code)
    await pairingCard.getByRole('button', { name: 'Confirm pair', exact: true }).click()
    await expect(pairingCard.locator('.cloud-state')).toHaveAttribute('data-state', 'paired', { timeout: 15_000 })
    await expect(pairingCard).toContainText('Studio PC')
    await expect(codeView).toHaveCount(0)

    // --- Connect names the missing relay; it never reports connected --------
    const connectionCard = panel.locator('.cloud-card').filter({ hasText: 'Connection' })
    await connectionCard.getByRole('button', { name: 'Connect', exact: true }).click()
    const connectFailure = panel.locator('.cloud-error')
    await expect(connectFailure).toBeVisible({ timeout: 15_000 })
    await expect(connectFailure).toContainText(/No cloud relay is configured/u)
    await expect(connectionCard.locator('.cloud-state')).toHaveAttribute('data-state', 'error')
    await expect(connectionCard.locator('.cloud-state')).not.toHaveText('connected')

    // --- Revocation returns the device to a safe, unpaired state ------------
    await connectionCard.getByRole('button', { name: 'Revoke pair', exact: true }).click()
    await expect(pairingCard.locator('.cloud-state')).toHaveAttribute('data-state', 'revoked', { timeout: 15_000 })
    await expect(connectionCard.getByRole('button', { name: 'Connect', exact: true })).toBeDisabled()
    // A revoked device can start a fresh pairing.
    await expect(pairingCard.getByRole('button', { name: 'Show pairing code', exact: true })).toBeEnabled()
  } finally {
    await closeApp(running)
  }
})

test('the identity survives a restart and keeps its fingerprint', async () => {
  test.setTimeout(180_000)
  const first = await launchApp()
  let fingerprint: string
  try {
    await enterApp(first.page)
    await first.page.getByRole('button', { name: 'Computer', exact: true }).click()
    await first.page.locator('.computer-workspace').locator('.computer-nav-item', { hasText: 'Cloud computers' }).click()
    const card = first.page.locator('.cloud-panel .cloud-card').filter({ hasText: 'Device identity' })
    const value = card.locator('.cloud-mono').last()
    await expect(value).toHaveText(/^[0-9A-F]{16}$/u, { timeout: 15_000 })
    fingerprint = (await value.innerText()).trim()
  } finally {
    // Keep the profile: this is what a restart actually reuses.
    await closeApp(first, false)
  }
  const second = await launchApp({ profile: first.profile })
  try {
    await enterApp(second.page)
    await second.page.getByRole('button', { name: 'Computer', exact: true }).click()
    await second.page.locator('.computer-workspace').locator('.computer-nav-item', { hasText: 'Cloud computers' }).click()
    const card = second.page.locator('.cloud-panel .cloud-card').filter({ hasText: 'Device identity' })
    await expect(card.locator('.cloud-mono').last()).toHaveText(fingerprint, { timeout: 15_000 })
  } finally {
    await closeApp(second)
  }
})
