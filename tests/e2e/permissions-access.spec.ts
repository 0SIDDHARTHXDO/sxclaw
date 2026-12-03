import { rm } from 'node:fs/promises'
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp, type RunningApp } from './harness'

/**
 * Access panel reachability + real IPC round-trip (arreui §§34–35).
 *
 * This drives the REAL built app through the genuine production path — "Continue
 * offline" → the Settings right-tab that App.tsx mounts → the PermissionsPanel
 * rendered inside it — proving the grant-management surface is reachable in the
 * shipped tree, not an unmounted fixture. The list/revoke calls go through the
 * real preload bridge, IPC validation, PermissionService and SQLite store.
 *
 * What is NOT exercised here: creating a grant. A grant is only ever minted when
 * the user approves a model-driven action with a remembered scope, which needs a
 * live provider run — and this suite is deliberately offline (OPENASSIST_E2E=1),
 * so no run exists to approve. The authorize→grant path is covered exhaustively
 * by permission-service.test.ts against the same real DB. Here we assert the
 * honest empty state and that the real round-trip returns it without error.
 */
test('Permissions: reachable from the mounted Settings tab, list/revoke round-trip through real IPC', async () => {
  let running: RunningApp | undefined
  try {
    running = await launchApp()
    const { page } = running
    await enterApp(page)

    // The Settings right-tab is part of the production RightPanel tablist.
    await page.getByRole('tab', { name: 'Settings', exact: true }).click()
    const panel = page.getByRole('region', { name: 'Permissions', exact: true })
    await expect(panel.getByRole('heading', { name: 'Permissions', exact: true })).toBeVisible()
    // The load resolves against a fresh profile with no grants: the honest empty
    // state, not a spinner left spinning.
    await expect(panel.getByText('No remembered permissions. Every action asks for approval.', { exact: true })).toBeVisible()

    // The real preload → IPC → service → SQLite path returns the acknowledged set.
    const listed = await page.evaluate(() =>
      (window as unknown as { desktopApi: { permissions: { listGrants: () => Promise<unknown> } } })
        .desktopApi.permissions.listGrants()
    )
    expect(listed).toEqual({ ok: true, data: { grants: [] } })

    // Revoking an unknown id is idempotent and still returns the true active set
    // (never a fabricated success with invented rows).
    const revoked = await page.evaluate(() =>
      (window as unknown as { desktopApi: { permissions: { revokeGrant: (input: { id: string }) => Promise<unknown> } } })
        .desktopApi.permissions.revokeGrant({ id: 'does-not-exist' })
    )
    expect(revoked).toEqual({ ok: true, data: { grants: [] } })

    // Refresh re-queries live; the empty state stands and no error surfaces.
    await panel.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(panel.getByText('No remembered permissions. Every action asks for approval.', { exact: true })).toBeVisible()
    await expect(panel.getByRole('alert')).toHaveCount(0)
  } finally {
    if (running !== undefined) await closeApp(running)
  }
})
