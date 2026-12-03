import { defineConfig } from 'playwright/test'
import { resolve } from 'node:path'

export default defineConfig({
  testDir: resolve(process.cwd(), 'docs/implementation/session-ah-titan-evidence'),
  testMatch: 'startup-diag.spec.ts',
  timeout: 900_000,
  expect: { timeout: 10_000 },
  workers: 1,
  retries: 0,
  outputDir: resolve(process.cwd(), 'docs/implementation/session-ah-titan-evidence/lnk1168-diagnostic/results'),
  reporter: [['line'], ['json', { outputFile: resolve(process.cwd(), 'docs/implementation/session-ah-titan-evidence/startup-diag/report.json') }]],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' }
})
