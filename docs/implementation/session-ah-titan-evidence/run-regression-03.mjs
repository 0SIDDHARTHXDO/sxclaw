import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const root = process.cwd()
const output = path.join(root, 'docs/implementation/session-ah-titan-evidence/regression-03')
fs.mkdirSync(output)
const npm = process.env.npm_execpath || 'C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js'
const commands = [
  ['freeze', ['scripts/release-source-manifest.mjs', path.join(output, 'source.json')]],
  ['unit', ['node_modules/vitest/vitest.mjs', 'run', '--reporter=json', `--outputFile=${path.join(output, 'unit.json')}`]],
  ['build', [npm, 'run', 'build']],
  ['redaction', ['scripts/redaction-gate.mjs']],
  ['focused-electron', ['node_modules/playwright/cli.js', 'test', 'tests/e2e/schedule-runtime.spec.ts', 'tests/e2e/approval-ownership.spec.ts', 'tests/e2e/renderer-security.spec.ts', 'tests/e2e/voice-lifecycle.spec.ts', 'tests/e2e/app-surfaces.spec.ts', 'tests/e2e/native-multi-window.spec.ts', 'tests/e2e/extension-runtime.spec.ts', 'tests/e2e/ai-build-integration.spec.ts', '--reporter=line,json', `--output=${path.join(output, 'electron-results')}`]],
  ['freeze-verify', ['scripts/release-source-manifest.mjs', '--verify', path.join(output, 'source.json')]]
]
const receipts = []
for (const [name, args] of commands) {
  const log = fs.openSync(path.join(output, `${name}.log`), 'wx')
  const startedAt = new Date().toISOString()
  const result = spawnSync(process.execPath, args, {
    cwd: root, stdio: ['ignore', log, log], windowsHide: true, timeout: 1_800_000,
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: path.join(output, 'electron.json'), MAIN_VITE_SUPABASE_URL: '', MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: '' }
  })
  fs.closeSync(log)
  const receipt = { name, command: process.execPath, args, startedAt, endedAt: new Date().toISOString(), exit: result.status, signal: result.signal, error: result.error?.message ?? null }
  receipts.push(receipt)
  fs.writeFileSync(path.join(output, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(JSON.stringify(receipt))
  if (result.status !== 0) break
}
process.exitCode = receipts.length === commands.length && receipts.every(r => r.exit === 0) ? 0 : 1
