import fs from 'node:fs'
import path from 'node:path'
import { test } from 'playwright/test'
import { _electron as electron } from 'playwright/test'
import { executablePath } from '../../../tests/e2e/harness'

// AH diagnostic — replicate packaged-startup's exact launch (dev vars stripped)
// against the rc5 exe, then capture renderer console, page state and the app's
// own startup logs WITHOUT deleting the profile. Evidence only.
test('diagnose rc5 normal startup', async () => {
  test.setTimeout(180_000)
  const out = path.join(process.cwd(), 'docs/implementation/session-ah-titan-evidence/rc5-verify')
  const profile = path.join(process.env.TEMP ?? 'C:/Windows/Temp', `sxclaw-diag-${Date.now()}`)
  fs.mkdirSync(profile, { recursive: true })
  const env = Object.fromEntries(Object.entries(process.env).filter(([key, value]) =>
    value !== undefined && !key.startsWith('OPENASSIST_') && !key.startsWith('MAIN_VITE_') &&
    !key.startsWith('ELECTRON_') && !key.startsWith('SXCLAW_')
  )) as Record<string, string>
  const app = await electron.launch({ executablePath, args: [`--user-data-dir=${profile}`], cwd: profile, env, timeout: 45_000 })
  const page = await app.firstWindow({ timeout: 45_000 })
  const consoleLines: string[] = []
  page.on('console', message => consoleLines.push(`${message.type()}: ${message.text().slice(0, 400)}`))
  page.on('pageerror', error => consoleLines.push(`pageerror: ${String(error).slice(0, 600)}`))
  await page.waitForLoadState('domcontentloaded')
  await page.waitForTimeout(15_000)
  const state = await page.evaluate(() => ({
    url: location.href,
    bodyText: document.body.innerText.slice(0, 500),
    hasOffline: /continue offline|ऑफ़लाइन जारी/i.test(document.body.innerText),
    buttons: [...document.querySelectorAll('button')].map(b => b.textContent?.trim()).filter(Boolean).slice(0, 14)
  }))
  fs.writeFileSync(path.join(out, 'diag-startup.json'), JSON.stringify({ state, consoleLines, profile }, null, 2) + '\n')
  await page.screenshot({ path: path.join(out, 'diag-startup.png'), fullPage: true })
  const logDir = path.join(profile, 'logs')
  for (const name of ['startup.jsonl', 'main.jsonl']) {
    const file = path.join(logDir, name)
    if (fs.existsSync(file)) fs.copyFileSync(file, path.join(out, `diag-${name}`))
  }
  await app.close().catch(() => undefined)
})
