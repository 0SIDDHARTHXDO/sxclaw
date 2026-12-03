import { defineConfig } from 'playwright/test'

if (!process.env.SXCLAW_PACKAGED_EXECUTABLE) throw new Error('Actual packaged executable is required.')
export default defineConfig({
  testDir: '../../../tests/e2e',
  testMatch: ['agent-response.spec.ts', 'preview.spec.ts', 'preview-multi-window.spec.ts'],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['line'], ['json', { outputFile: 'docs/implementation/session-ab-evidence/packaged-supplemental.json' }]],
  outputDir: 'packaged-supplemental-results',
  use: { screenshot: 'only-on-failure', trace: 'retain-on-failure' }
})
