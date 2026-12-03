import { defineConfig } from 'playwright/test'
export default defineConfig({
  testDir:'./tests/e2e',
  testMatch:['live-extension-registry.spec.ts','real-extensions.spec.ts','chat-history-layout.spec.ts','motion-preference.spec.ts','extension-ui.spec.ts','extension-runtime.spec.ts','adaptive-ide.spec.ts','agent-response.spec.ts'],
  timeout:60000,expect:{timeout:10000},workers:1,retries:0,
  reporter:[['line'],['json',{outputFile:process.env.SXCLAW_PACKAGED_REPORT ?? '.local/rc81-tests.json'}]],
  outputDir:process.env.SXCLAW_PACKAGED_RESULTS ?? '.local/rc81-test-results',
  use:{screenshot:'only-on-failure',trace:'retain-on-failure'}
})
