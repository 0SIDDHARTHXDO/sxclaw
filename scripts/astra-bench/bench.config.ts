import { defineConfig } from 'playwright/test'

// Electron-only measurements run sequentially, without a Vite dev server.
export default defineConfig({
  testDir: '../../tests/e2e',
  timeout: 300_000,
  expect: { timeout: 15_000 },
  workers: 1,
  retries: 0,
  reporter: 'list'
})
