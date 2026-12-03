import { _electron as electron } from 'playwright/test'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const executable = 'C:/Users/SIDHU/AppData/Local/Programs/SXCLAW/SXCLAW.exe'
const profile = await mkdtemp(join(tmpdir(), 'sxclaw-tb4-'))
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  !k.startsWith('OPENASSIST_') && !k.startsWith('MAIN_VITE_') && !k.startsWith('ELECTRON_') && !k.startsWith('SXCLAW_')))
const app = await electron.launch({ executablePath: executable, args: [`--user-data-dir=${profile}`], cwd: profile, env, timeout: 45000 })
// NON-LETHAL state + auto-restore before every click (a Playwright-launched
// window can self-minimize; a minimized window swallows synthetic clicks).
const state = () => app.evaluate(({ BrowserWindow }) => {
  const w = BrowserWindow.getAllWindows()[0]
  if (w === undefined) return { exists: false, minimized: false, maximized: false, windows: 0 }
  if (w.isMinimized()) w.restore()
  return { exists: true, minimized: false, maximized: w.isMaximized(), windows: BrowserWindow.getAllWindows().length }
})
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
try {
  const page = await app.firstWindow()
  await page.waitForSelector('.title-bar', { timeout: 30000 })
  await state()
  await wait(500)
  await page.click('.title-bar-controls .tb-btn:nth-child(2)') // maximize
  await wait(1000)
  const afterMax = await state()
  await page.click('.title-bar-controls .tb-btn:nth-child(2)') // restore
  await wait(1000)
  const afterRestore = await state()
  await page.click('.title-bar-controls .tb-btn:nth-child(1)') // minimize
  await wait(1000)
  const afterMin = await state()
  await state() // auto-restores for the click
  await page.click('.title-bar-controls .tb-close') // close (fresh profile: nothing unsaved)
  await wait(2000)
  const afterClose = await state()
  console.log(JSON.stringify({
    afterMax, afterRestore, afterMin, afterClose,
    pass: afterMax.maximized === true && afterRestore.maximized === false && afterMin.minimized === true && afterClose.windows === 0
  }, null, 2))
} finally {
  await app.evaluate(({ BrowserWindow }) => { for (const w of BrowserWindow.getAllWindows()) w.destroy() }).catch(() => undefined)
  await app.close().catch(() => undefined)
}
