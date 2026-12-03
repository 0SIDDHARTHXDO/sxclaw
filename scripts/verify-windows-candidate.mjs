import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'

const root = process.cwd()
const evidence = path.resolve(process.argv[2])
const candidate = path.resolve(process.argv[3])
if (fs.existsSync(evidence)) throw new Error('Final gate evidence directory already exists.')
fs.mkdirSync(evidence, { recursive: true })
const manifest = path.join(evidence, 'source-hashes.json')
const npmCli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('SXCLAW_PACKAGED_') && !['ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL'].includes(key)))
Object.assign(env, { MAIN_VITE_SUPABASE_URL: '', MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: '' })
const receipts = []
async function run(name, args, extra = {}) {
  const log = path.join(evidence, `${name}.log`)
  const stream = fs.createWriteStream(log, { flags: 'wx' })
  const startedAt = new Date().toISOString(), start = performance.now()
  console.log(`Starting ${name}`)
  const exit = await new Promise((resolveExit, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.pipe(stream, { end: false }); child.stderr.pipe(stream, { end: false })
    child.once('error', reject); child.once('close', resolveExit)
  })
  await new Promise(resolveEnd => stream.end(resolveEnd))
  receipts.push({ name, command: [process.execPath, ...args], log, startedAt, finishedAt: new Date().toISOString(), durationMs: performance.now() - start, exit })
  fs.writeFileSync(path.join(evidence, 'commands.json'), JSON.stringify(receipts, null, 2) + '\n')
  console.log(`${name}: exit ${exit}`)
  return exit
}
await run('freeze', ['scripts/release-source-manifest.mjs', manifest])
for (const [name, script] of [['typecheck', 'typecheck'], ['unit', 'test'], ['build', 'build'], ['redaction', 'redaction-gate']]) {
  if (await run(name, [npmCli, 'run', script]) !== 0) process.exit(1)
}
await run('electron', ['node_modules/playwright/cli.js', 'test', '--reporter=line,json'], { PLAYWRIGHT_JSON_OUTPUT_FILE: path.join(evidence, 'electron.json') })
for (const [name, script] of [['visual', 'visual:compare'], ['calibration', 'calibration'], ['prd', 'prd:coverage']]) await run(name, [npmCli, 'run', script])
await run('packaged', ['node_modules/playwright/cli.js', 'test', '--config', 'playwright.packaged.config.ts'], {
  SXCLAW_PACKAGED_EXECUTABLE: path.join(candidate, 'SXCLAW.exe'),
  SXCLAW_PACKAGED_REPORT: path.join(evidence, 'packaged.json'),
  SXCLAW_PACKAGED_RESULTS: path.join(evidence, 'packaged-results'),
  SXCLAW_PACKAGED_LAUNCH_RECEIPTS: path.join(evidence, 'packaged-launches.jsonl'),
  SXCLAW_PACKAGED_LOGS: path.join(evidence, 'packaged-logs')
})
await run('artifact-manifest', ['scripts/release-artifact-manifest.mjs', candidate, path.join(evidence, 'artifact-manifest.json'), manifest])
await run('verify-freeze', ['scripts/release-source-manifest.mjs', '--verify', manifest])
const ok = receipts.every(receipt => receipt.exit === 0)
console.log(ok ? 'All command exits zero; inspect calibration, skip and acceptance outcomes separately.' : 'One or more gates failed; all evidence retained.')
process.exitCode = ok ? 0 : 1
