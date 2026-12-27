import { defineConfig } from 'playwright/test'

// These Electron tests load the desktop build and use their own loopback
// fixtures. They can run without starting the web UI's Vite development server.
export default defineConfig({
  testDir: './tests/e2e',
  testMatch: ['agent-response.spec.ts', 'live-ai-qualification.spec.ts', 'new-project.spec.ts', 'provider-models.spec.ts'],
  outputDir: '.local/ide-tests',
  timeout: 75_000,
  expect: { timeout: 12_000 },
  retries: 0,
  workers: 1,
  use: { screenshot: 'only-on-failure', trace: 'off' }
})
