/**
 * Layout overflow guard (rc41): every primary surface must fit its viewport —
 * the user reads Hindi and English at various window sizes, and "text spilling
 * out of the UI" was reported as a real defect. The check is honest: it measures
 * the live DOM for elements that extend beyond the viewport's right edge, and
 * names the offenders. Body scrollbars from intentional vertical content are not
 * violations; horizontal document overflow is.
 */
import { expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

interface OverflowRow { readonly surface: string; readonly tag: string; readonly cls: string; readonly text: string; readonly overflowPx: number }

async function measure(page: import('playwright').Page, surface: string): Promise<OverflowRow[]> {
  return await page.evaluate((surfaceName) => {
    const viewportRight = document.documentElement.clientWidth
    const offenders: { tag: string; cls: string; text: string; overflowPx: number }[] = []
    const seen = new Set<Element>()
    for (const element of document.querySelectorAll('body *')) {
      if (seen.has(element)) continue
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      // Fixed/absolute overlays (portals, menus) legitimately size to content and
      // clamp themselves; measuring only in-flow content keeps this honest.
      if (style.position === 'fixed' || style.position === 'absolute') continue
      const rect = element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const overflow = Math.round(rect.right - viewportRight)
      if (overflow <= 2) continue
      // Only leaf-ish elements: a container offending usually means a child does,
      // and naming the deepest offender is the actionable report.
      const hasOffendingChild = [...element.children].some((child) => {
        const childRect = child.getBoundingClientRect()
        return childRect.right - viewportRight > 2
      })
      if (hasOffendingChild) continue
      seen.add(element)
      offenders.push({
        tag: element.tagName.toLowerCase(),
        cls: typeof element.className === 'string' ? element.className.slice(0, 90) : '',
        text: (element.textContent ?? '').trim().slice(0, 60),
        overflowPx: overflow
      })
      if (offenders.length >= 8) break
    }
    return offenders.map((row) => ({ surface: surfaceName, ...row }))
  }, surface)
}

test('primary surfaces have no horizontal overflow in both languages', async () => {
  test.setTimeout(240_000)
  const running = await launchApp()
  const { page } = running
  const offenders: OverflowRow[] = []
  try {
    await enterApp(page)

    // Agent (chat) surface.
    await expect(page.locator('.chat-pane')).toBeVisible()
    offenders.push(...await measure(page, 'agent'))

    // Computer workspace and a couple of its tabs.
    await page.getByRole('button', { name: 'Computer', exact: true }).click()
    await expect(page.locator('.computer-workspace')).toBeVisible()
    offenders.push(...await measure(page, 'computer'))
    for (const tab of ['Schedules', 'Skills']) {
      await page.locator('.computer-nav-item', { hasText: tab }).click()
      await page.waitForTimeout(400)
      offenders.push(...await measure(page, `computer:${tab}`))
    }

    // Right panel tabs (Settings/Runtimes host dense forms).
    for (const tab of ['Home', 'Settings']) {
      const panelTab = page.locator('.right-panel [role="tab"]', { hasText: tab })
      if (await panelTab.isVisible().catch(() => false)) {
        await panelTab.click()
        await page.waitForTimeout(350)
        offenders.push(...await measure(page, `panel:${tab}`))
      }
    }

    // Hindi pass: the longer script is the classic overflow source. Switch the
    // persisted shell preference directly (the real IPC the rail toggle uses),
    // reload, and cross the auth gate in Hindi — enterApp's matcher is English.
    const switchLanguage = async (language: 'en' | 'hi'): Promise<void> => {
      await page.evaluate(async (target) => { await window.desktopApi.preferences.updateShell({ language: target }) }, language)
      await page.reload()
      const offline = page.getByRole('button', { name: language === 'hi' ? /ऑफ़लाइन जारी रखें/u : /continue offline/i })
      await offline.click({ timeout: 45_000 })
      await expect(page.locator('.app-shell')).toBeVisible({ timeout: 45_000 })
      await page.waitForTimeout(500)
    }
    await switchLanguage('hi')
    // The persisted primary section is restored on reload — it may be the Agent
    // stage (#stage-main) or the Computer workspace from the English pass above.
    const hiStage = page.locator('#stage-main').or(page.locator('.computer-workspace'))
    await expect(hiStage).toBeVisible({ timeout: 20_000 })
    offenders.push(...await measure(page, 'agent:hi'))
    await page.getByRole('button', { name: 'कंप्यूटर', exact: true }).click().catch(() => undefined)
    await page.waitForTimeout(300)
    offenders.push(...await measure(page, 'computer:hi'))
    await switchLanguage('en')

    const report = offenders.map((row) => `${row.surface} <${row.tag} class="${row.cls}"> "${row.text}" +${row.overflowPx}px`)
    expect(report, `Horizontal overflow found:\n${report.join('\n')}`).toEqual([])
  } finally {
    await closeApp(running)
  }
})
