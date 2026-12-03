import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

// AH resume runner 2: attempt5 stages freeze/unit/build passed and the existing
// rc4 candidate was proven byte-identical to the current build (diag-artifacts
// receipt: mismatches [], task-job true/true). This reruns the remaining stages,
// re-verifying candidate reuse with a UNIQUE output file (the prior refusal was
// an EEXIST from the artifact script's flag:'wx' write, not a real mismatch).

const root = process.cwd()
const prior = path.join(root, 'docs/implementation/session-ah-titan-evidence/ah-final-attempt5')
const out = path.join(root, 'docs/implementation/session-ah-titan-evidence/ah-final-resume2')
if (!fs.existsSync(path.join(prior, 'source.json'))) throw new Error('Prior chain receipts missing.')
if (fs.existsSync(out)) throw new Error('ah-final-resume2 exists; use a new immutable attempt.')
fs.mkdirSync(out)
const cli = 'node_modules/playwright/cli.js'
const offlineEnv = {}
for (const key of Object.keys(process.env)) {
  if (/^(?:WIN_)?CSC_(?!IDENTITY_AUTO_DISCOVERY)|^(?:AZURE_|APPLE_|GH_TOKEN$|GITHUB_TOKEN$)|^ELECTRON_RUN_AS_NODE$|^ELECTRON_RENDERER_URL$/.test(key)) continue
  offlineEnv[key] = process.env[key]
}
Object.assign(offlineEnv, {
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  MAIN_VITE_SUPABASE_URL: '',
  MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: ''
})
const candidateReuse = ['scripts/release-artifact-manifest.mjs', 'release/session-ah-rc4/win-unpacked', path.join(out, 'candidate-reuse-verify.json'), path.join(prior, 'source.json')]
const commands = [
  ['redaction', ['scripts/redaction-gate.mjs'], {}],
  ['candidate-reuse-verify', candidateReuse, {}],
  ['source', [cli, 'test', '--reporter=line,json', `--output=${path.join(out, 'source-results')}`], { PLAYWRIGHT_JSON_OUTPUT_FILE: path.join(out, 'electron.json') }],
  ['source-visual', ['scripts/visual-compare.mjs', '--out', path.join(out, 'source-visual')], {}],
  ['package', [cli, 'test', '--config=docs/implementation/session-ah-titan-evidence/playwright.ah-packaged.config.ts'], {
    ...offlineEnv,
    SXCLAW_PACKAGED_EXECUTABLE: path.join(root, 'release/session-ah-rc4/win-unpacked/SXCLAW.exe'),
    SXCLAW_PACKAGED_REPORT: path.join(out, 'package.json'),
    SXCLAW_PACKAGED_RESULTS: path.join(out, 'package-results'),
    SXCLAW_PACKAGED_LAUNCH_RECEIPTS: path.join(out, 'package-launches.jsonl')
  }],
  ['package-visual', ['scripts/visual-compare.mjs', '--out', path.join(out, 'package-visual')], {}],
  ['calibration', ['scripts/run-calibration.mjs'], {}],
  ['prd', ['scripts/check-prd-coverage.mjs'], {}],
  ['artifact', ['scripts/release-artifact-manifest.mjs', 'release/session-ah-rc4/win-unpacked', path.join(out, 'artifacts.json'), path.join(prior, 'source.json')], {}],
  ['freeze-verify', ['scripts/release-source-manifest.mjs', '--verify', path.join(prior, 'source.json')], {}]
]
const receipts = []
for (const [name, args, env] of commands) {
  const log = fs.openSync(path.join(out, `${name}.log`), 'wx')
  const startedAt = new Date().toISOString()
  const result = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', log, log], timeout: 3_600_000 })
  fs.closeSync(log)
  const receipt = { name, args, startedAt, finishedAt: new Date().toISOString(), exit: result.status, signal: result.signal, error: result.error?.message ?? null }
  receipts.push(receipt)
  fs.writeFileSync(path.join(out, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(JSON.stringify(receipt))
  if (result.status !== 0) break
  if (name === 'source' || name === 'package') {
    const dest = path.join(out, `${name}-performance`)
    fs.mkdirSync(dest)
    for (const file of ['session-p-performance.json', 'session-p-typing.json', 'session-q-soak-100.json', 'session-q-ai-typing.json']) {
      fs.copyFileSync(path.join(root, 'docs/perf', file), path.join(dest, file))
    }
  }
}
process.exitCode = receipts.length === commands.length && receipts.every(r => r.exit === 0) ? 0 : 1
