import { defineConfig } from 'playwright/test'
import base from '../../../playwright.packaged.config'
import { resolve } from 'node:path'

export default defineConfig({
  ...base,
  testDir: resolve('tests/e2e'),
  testMatch: [...new Set([...(base.testMatch as string[]), 'renderer-security.spec.ts', 'voice-lifecycle.spec.ts', 'approval-ownership.spec.ts', 'schedule-runtime.spec.ts', 'schedule-ui.spec.ts', 'computer-use-surface.spec.ts', 'app-surfaces.spec.ts'])]
})
