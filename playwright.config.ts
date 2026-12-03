import { chromium } from 'playwright'
import { existsSync } from 'node:fs'
import { defineConfig } from 'playwright/test'

/**
 * The browser-based specs (auth site, mounted screens, visual baseline) use the
 * Playwright-managed Chromium. On a machine where that download cannot be
 * extracted (antivirus or a blocked CDN leaves a partial install), falling back
 * to the installed Chrome keeps the suite runnable instead of failing every
 * browser spec with "Executable doesn't exist". CI downloads the browser, so it
 * keeps the default project unchanged there.
 */
const managedChromiumAvailable = ((): boolean => {
  try {
    return existsSync(chromium.executablePath())
  } catch {
    return false
  }
})()

export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  // A mounted Electron app can take a few seconds to paint the Runs detail after a click when the
  // whole suite has run a while; 5s (the default) intermittently timed out on checkpoint-review.
  // 10s still fails on a real bug, it just tolerates a slow machine.
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  webServer: {
    command: 'npx vite --host 127.0.0.1 --port 4173',
    url: 'http://127.0.0.1:4173/tests/ui/screens.html',
    reuseExistingServer: true,
    timeout: 30_000,
  },
  use: {
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    ...(managedChromiumAvailable ? {} : { channel: 'chrome' })
  }
})
