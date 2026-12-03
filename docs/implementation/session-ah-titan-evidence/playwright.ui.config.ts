import { defineConfig } from 'playwright/test'
import { resolve } from 'node:path'

export default defineConfig({
  testDir: resolve('docs/implementation/session-ah-titan-evidence'),
  testMatch: 'ui-acceptance.spec.ts',
  timeout: 60000,
  expect: { timeout: 10000 },
  workers: 1,
  retries: 0,
  outputDir: resolve('docs/implementation/session-ah-titan-evidence/ui-acceptance-02-results'),
  reporter: [['line'], ['json', { outputFile: resolve('docs/implementation/session-ah-titan-evidence/ui-acceptance-02.json') }]],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' }
})
