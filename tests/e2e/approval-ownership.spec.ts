import { test, expect } from 'playwright/test'
import { rm } from 'node:fs/promises'
import { launchApp, enterApp, closeApp, makeFixtureRepo } from './harness'

test('AH-SEC-04: approval reaches its originating window and another window cannot answer it', async () => {
  const running = await launchApp()
  const project = await makeFixtureRepo()
  try {
    await enterApp(running.page)
    const next = running.app.waitForEvent('window')
    await running.page.evaluate(path => window.desktopApi.window.openNew({ path }), project)
    const second = await next
    await second.waitForLoadState('domcontentloaded')
    if (await second.getByRole('button', { name: /continue offline/i }).isVisible()) await enterApp(second)
    await expect(second.locator('.app-shell')).toBeVisible()
    for (const page of [running.page, second]) {
      await page.evaluate(() => {
        Object.assign(window, { ahApprovalIds: [] as string[] })
        window.desktopApi.approvals.onRequest(request => {
          (window as unknown as { ahApprovalIds: string[] }).ahApprovalIds.push(request.id)
        })
      })
    }
    await second.evaluate(async () => {
      const enabled = await window.desktopApi.computerUse.updateSettings({ enabled: true })
      if (!enabled.ok) throw new Error(enabled.error.message)
      Object.assign(window, { ahStartResult: null })
      void window.desktopApi.computerUse.start({ task: 'Consent-only fixture. Deny this request; do not act.' }).then(result => {
        Object.assign(window, { ahStartResult: result })
      })
    })
    await expect.poll(() => second.evaluate(() => (window as unknown as { ahApprovalIds: string[] }).ahApprovalIds.length)).toBe(1)
    expect(await running.page.evaluate(() => (window as unknown as { ahApprovalIds: string[] }).ahApprovalIds)).toEqual([])
    const requestId = await second.evaluate(() => (window as unknown as { ahApprovalIds: string[] }).ahApprovalIds[0]!)
    // Even possession of the request id must not authorize a different native sender.
    const foreign = await running.page.evaluate(requestId => window.desktopApi.approvals.respond({ requestId, response: 'deny' }), requestId)
    expect(foreign).toMatchObject({ ok: false, error: { code: 'E-APPROVAL-OWNER' } })
    const denied = await second.evaluate(requestId => window.desktopApi.approvals.respond({ requestId, response: 'deny' }), requestId)
    expect(denied.ok).toBe(true)
    await expect.poll(() => second.evaluate(() => (window as unknown as { ahStartResult: unknown }).ahStartResult)).toMatchObject({ ok: false, error: { code: 'E-CU-DENIED' } })
    const view = await second.evaluate(() => window.desktopApi.computerUse.getView())
    expect(view.ok && view.data.pngBase64).toBeNull()
    expect((await second.evaluate(() => window.desktopApi.computerUse.getStatus()))).toMatchObject({ ok: true, data: { state: 'idle' } })
  } finally {
    await closeApp(running)
    await rm(project, { recursive: true, force: true })
  }
})
