import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'

// AH rc5 verification: prove the user deliverable (64-bit installer + unpacked
// app with the SX icon and every bundled dependency) without ever executing the
// installer. Stages: freeze, unit, redaction, full packaged suite on the rc5
// exe, deliverable inventory, artifact manifest (hashes the installer), exe icon
// extraction, and a final freeze-verify.

const root = process.cwd()
const out = path.join(root, 'docs/implementation/session-ah-titan-evidence/rc6-verify')
if (fs.existsSync(out)) throw new Error('rc6-verify exists; use a new immutable attempt.')
fs.mkdirSync(out)
const cli = 'node_modules/playwright/cli.js'
const commands = [
  ['freeze', ['scripts/release-source-manifest.mjs', path.join(out, 'source.json')], {}],
  ['unit', ['node_modules/vitest/vitest.mjs', 'run', '--reporter=json', `--outputFile=${path.join(out, 'unit.json')}`], {}],
  ['redaction', ['scripts/redaction-gate.mjs'], {}],
  ['offline-build', ['docs/implementation/session-ah-titan-evidence/package-ah-06.mjs'], { MAIN_VITE_SUPABASE_URL: '', MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: '', MAIN_VITE_AUTH_SITE_URL: '' }],
  ['packaged', [cli, 'test', '--config=docs/implementation/session-ah-titan-evidence/playwright.ah-packaged.config.ts'], {
    SXCLAW_PACKAGED_EXECUTABLE: path.join(root, 'release/session-ah-rc6/win-unpacked/SXCLAW.exe'),
    SXCLAW_PACKAGED_REPORT: path.join(out, 'packaged.json'),
    SXCLAW_PACKAGED_RESULTS: path.join(out, 'packaged-results'),
    SXCLAW_PACKAGED_LAUNCH_RECEIPTS: path.join(out, 'package-launches.jsonl')
  }],
  ['deliverables', ['docs/implementation/session-ah-titan-evidence/rc6-deliverables.mjs'], {}],
  ['artifact', ['scripts/release-artifact-manifest.mjs', 'release/session-ah-rc6/win-unpacked', path.join(out, 'artifacts.json'), path.join(out, 'source.json')], {}],
  ['freeze-verify', ['scripts/release-source-manifest.mjs', '--verify', path.join(out, 'source.json')], {}]
]
const receipts = []
for (const [name, args, extraEnv] of commands) {
  const log = fs.openSync(path.join(out, `${name}.log`), 'wx')
  const startedAt = new Date().toISOString()
  const result = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, ...extraEnv }, windowsHide: true, stdio: ['ignore', log, log], timeout: 3_600_000 })
  fs.closeSync(log)
  const receipt = { name, args, startedAt, finishedAt: new Date().toISOString(), exit: result.status, signal: result.signal, error: result.error?.message ?? null }
  receipts.push(receipt)
  fs.writeFileSync(path.join(out, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(JSON.stringify(receipt))
  if (result.status !== 0) break
}
process.exitCode = receipts.length === commands.length && receipts.every(r => r.exit === 0) ? 0 : 1
