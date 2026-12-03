import { _electron as electron } from 'playwright/test'

// Launches the INSTALLED app with the user's REAL profile (no --user-data-dir
// override) so their persisted panel width and providers are exactly reproduced.
const executable = 'C:/Users/SIDHU/AppData/Local/Programs/SXCLAW/SXCLAW.exe'
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !k.startsWith('OPENASSIST_') && !k.startsWith('MAIN_VITE_') && !k.startsWith('ELECTRON_') && !k.startsWith('SXCLAW_')))
const app = await electron.launch({ executablePath: executable, args: [], env, timeout: 45000 })
try {
  const page = await app.firstWindow()
  await page.waitForTimeout(3000)
  const offline = page.getByRole('button', { name: /continue offline/i })
  if (await offline.count() > 0) {
    await offline.click({ timeout: 15000 })
    await page.waitForSelector('.app-shell', { timeout: 30000 })
  }
  await page.waitForTimeout(2500)
  const metrics = await page.evaluate(() => {
    const q = (sel) => {
      const el = document.querySelector(sel)
      if (el === null) return null
      const r = el.getBoundingClientRect()
      return { left: Math.round(r.left), width: Math.round(r.width), right: Math.round(r.right) }
    }
    const panel = document.querySelector('.right-panel')
    const style = panel === null ? null : getComputedStyle(panel)
    return {
      innerWidth: window.innerWidth,
      rightPanel: q('.right-panel'),
      panelVar: style?.getPropertyValue('--panel-width') ?? null,
      panelColVar: getComputedStyle(document.documentElement).getPropertyValue('--panel-col') ?? null,
      providerActions: q('.provider-actions'),
      providerHead: q('.provider-head'),
      providerTest: q('.provider-actions .provider-test'),
      panelScroll: panel === null ? null : { scroll: panel.scrollWidth, client: panel.clientWidth },
      docScroll: { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }
    }
  })
  console.log(JSON.stringify(metrics, null, 2))
} finally {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy() }).catch(() => undefined)
  await app.close().catch(() => undefined)
}
