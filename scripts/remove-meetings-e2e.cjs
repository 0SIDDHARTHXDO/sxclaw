// One-shot removal of the Meetings journeys from the e2e specs.
const fs = require('fs')
const editsFor = (path, edits) => {
  let s = fs.readFileSync(path, 'utf8')
  for (const [from, to] of edits) {
    if (!s.includes(from)) { console.error(`MISSING in ${path}: ` + JSON.stringify(from.slice(0, 90))); process.exit(1) }
    s = s.replace(from, to)
  }
  fs.writeFileSync(path, s)
}

editsFor('tests/e2e/renderer-security.spec.ts', [
  ["import { test, expect } from 'playwright/test'\nimport { join } from 'node:path'\nimport { readFile } from 'node:fs/promises'\nimport { launchApp, closeApp, enterApp } from './harness'",
    "import { test, expect } from 'playwright/test'\nimport { join } from 'node:path'\nimport { launchApp, closeApp, enterApp } from './harness'"],
  [`test('AH-VOICE-01: bounded recording bytes persist through real IPC', async () => {
  const running = await launchApp()
  try {
    await enterApp(running.page)
    // Valid silent PCM WAV fixture, not a recording of the user's microphone.
    const bytes = Buffer.alloc(46)
    bytes.write('RIFF', 0)
    bytes.writeUInt32LE(38, 4)
    bytes.write('WAVEfmt ', 8)
    bytes.writeUInt32LE(16, 16)
    bytes.writeUInt16LE(1, 20)
    bytes.writeUInt16LE(1, 22)
    bytes.writeUInt32LE(8000, 24)
    bytes.writeUInt32LE(16000, 28)
    bytes.writeUInt16LE(2, 32)
    bytes.writeUInt16LE(16, 34)
    bytes.write('data', 36)
    bytes.writeUInt32LE(2, 40)
    const result = await running.page.evaluate(data => window.desktopApi.meetings.saveRecording({
      bytes: new Uint8Array(data), mimeType: 'audio/wav', durationSec: 0
    }), [...bytes])
    expect(result.ok).toBe(true)
    if (!result.ok || result.data.audioPath === null) throw new Error('Recording did not persist')
    expect(await readFile(result.data.audioPath)).toEqual(bytes)
    expect(result.data.status).toBe('awaiting_transcript')
  } finally {
    await closeApp(running)
  }
})

`, '']
])

editsFor('tests/e2e/app-surfaces.spec.ts', [
  [`/**
 * Settings and Meetings surfaces (audit Phases 3.D–3.F).
 *
 * These are the two workspaces the earlier journeys did not touch: the settings panel
 * (model/provider configuration, dialogs, Escape) and Meeting Notes. Both are driven
 * through the real UI; the assertions are about ownership and real controls, not copy.
 */`,
    `/**
 * Settings surface (audit Phase 3.D).
 *
 * The settings panel (model/provider configuration, dialogs, Escape) is driven
 * through the real UI; the assertions are about ownership and real controls, not copy.
 */`],
  [`test('Meeting Notes is its own workspace and navigation returns without losing state', async () => {
  test.setTimeout(120_000)
  const running = await launchApp()
  const { page } = running
  try {
    await enterApp(page)
    const before = await page.locator('.agent-rail').isVisible()
    await page.getByRole('button', { name: 'Meeting Notes', exact: true }).click()
    // The agent rail belongs to the Agent workspace; Meetings brings its own layout.
    await expect(page.locator('.agent-rail')).toHaveCount(0)
    await expect(page.locator('#stage-main.meetings-workspace')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.status-strip')).toContainText('Meeting Notes')

    await page.getByRole('button', { name: /^AI Agent$/ }).click()
    await expect(page.locator('.agent-rail')).toBeVisible()
    expect(before).toBe(true)
  } finally {
    await closeApp(running)
  }
})
`, '']
])

editsFor('tests/e2e/schedule-ui.spec.ts', [
  ["test('AH UI: scheduler exact-provider control and voice privacy remain reachable', async ({}, testInfo) => {",
    "test('AH UI: scheduler exact-provider control remains reachable', async ({}, testInfo) => {"],
  [`    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await page.getByRole('button', { name: 'Meeting Notes', exact: true }).click()
    await expect(page.getByText(/Browser dictation may send audio to its speech service/)).toBeVisible()
    const voiceShot = testInfo.outputPath('meeting-privacy.png')
    await page.screenshot({ path: voiceShot })
    await testInfo.attach('Meeting recording privacy', { path: voiceShot, contentType: 'image/png' })
  } finally {`,
    `    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  } finally {`]
])

console.log('e2e meeting journeys removed')
