import { _electron as electron } from 'playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const executable = 'C:/Users/SIDHU/AppData/Local/Programs/SXCLAW/SXCLAW.exe'
const profile = await mkdtemp(join(tmpdir(), 'sxclaw-measure-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !k.startsWith('OPENASSIST_') && !k.startsWith('MAIN_VITE_') && !k.startsWith('ELECTRON_') && !k.startsWith('SXCLAW_')))
const app = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`], cwd: profile, env, timeout: 45000 })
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
    const panelStyle = panel === null ? null : getComputedStyle(panel)
    return {
      innerWidth: window.innerWidth,
      rightPanel: q('.right-panel'),
      panelVarWidth: panelStyle?.getPropertyValue('--panel-width') ?? null,
      providerActions: q('.provider-actions'),
      providerHead: q('.provider-head'),
      providerRow: q('.provider-row'),
      configuredProviders: q('.configured-providers'),
      scrollWidthVsClient: panel === null ? null : { scroll: panel.scrollWidth, client: panel.clientWidth },
      bodyScrollWidth: document.body.scrollWidth,
      bodyClientWidth: document.body.clientWidth
    }
  })
  console.log(JSON.stringify(metrics, null, 2))
} finally {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy() }).catch(() => undefined)
  await app.close().catch(() => undefined)
}
