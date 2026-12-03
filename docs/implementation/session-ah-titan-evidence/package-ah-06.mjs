import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { parse } from 'yaml'

// AH rc5 — the user-requested deliverable: 64-bit NSIS installer + win-unpacked
// carrying the new SX logo icon and every bundled dependency (Node runtime,
// task-job owner, ripgrep, node-pty, ONNX runtime, ONNX license text). The
// installer is BUILT and HASHED here; it is never executed on this machine —
// install/uninstall acceptance stays a separately authorized step.

const root = process.cwd()
const evidence = path.join(root, 'docs/implementation/session-ah-titan-evidence/package-06')
const output = path.join(root, 'release/session-ah-rc6')
if (fs.existsSync(output) || fs.existsSync(evidence)) throw new Error('Candidate/evidence already exists; use a new immutable attempt.')
const disk = fs.statfsSync(root)
if (disk.bavail * disk.bsize < 6 * 1024 ** 3) throw new Error('Less than 6 GiB free. No cleanup performed.')
fs.mkdirSync(evidence)
const base = parse(fs.readFileSync('electron-builder.yml', 'utf8'))
const rc = parse(fs.readFileSync('electron-builder.rc.yml', 'utf8'))
const { extends: _extends, ...overrides } = rc
const config = {
  ...base, ...overrides,
  directories: { ...base.directories, ...rc.directories, output },
  extraMetadata: { version: '0.1.0-rc.ah.6' },
  win: { ...base.win, ...rc.win },
  nsis: { ...base.nsis, ...rc.nsis },
  extraResources: [...base.extraResources, {
    from: 'docs/implementation/session-ag-evidence/onnxruntime-v1.29.0-LICENSE.txt',
    to: 'licenses/onnxruntime-v1.29.0-LICENSE.txt'
  }],
  publish: null
}

const configPath = path.join(evidence, 'electron-builder.ah.json')
fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { flag: 'wx' })
const license = fs.readFileSync('docs/implementation/session-ag-evidence/onnxruntime-v1.29.0-LICENSE.txt')
if (crypto.createHash('sha256').update(license).digest('hex') !== '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c') throw new Error('License receipt mismatch')
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(?:WIN_)?CSC_|^(?:AZURE_|APPLE_|GH_TOKEN$|GITHUB_TOKEN$)|^ELECTRON_RUN_AS_NODE$|^ELECTRON_RENDERER_URL$/.test(key)))
Object.assign(env, { CSC_IDENTITY_AUTO_DISCOVERY: 'false' })
// The renderer bundle must NEVER bake hosted-auth configuration silently.
// Vite auto-loads a root .env, so process env is force-cleared here (empty
// string beats .env precedence) and the built bundle is asserted below.
const buildEnv = { ...env, MAIN_VITE_SUPABASE_URL: '', MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: '', MAIN_VITE_AUTH_SITE_URL: '' }
const buildLog = fs.openSync(path.join(evidence, 'build.log'), 'wx')
const buildResult = spawnSync(process.execPath, ['C:/Program Files/nodejs/node_modules/npm/bin/npm-cli.js', 'run', 'build'], { cwd: root, env: buildEnv, windowsHide: true, stdio: ['ignore', buildLog, buildLog], timeout: 1_800_000 })
fs.closeSync(buildLog)
if (buildResult.status !== 0) throw new Error('Offline build failed; see package-06/build.log')

const assetsDir = path.join(root, 'out/renderer/assets')
const hostedHit = []
for (const name of fs.readdirSync(assetsDir)) {
  if (!/[.](?:js|css|html)$/i.test(name)) continue
  const text = fs.readFileSync(path.join(assetsDir, name), 'utf8')
  if (/supabase[.]co/i.test(text)) hostedHit.push(name)
}
if (hostedHit.length > 0) throw new Error('Renderer bundle contains hosted-auth endpoints: ' + hostedHit.join(', '))
const log = fs.openSync(path.join(evidence, 'package.log'), 'wx')
// No --dir: the base config's win.target [nsis] produces the installer alongside win-unpacked.
const args = ['node_modules/electron-builder/cli.js', '--config', configPath, '--win', '--x64', '--publish', 'never']
const startedAt = new Date().toISOString()
const result = spawnSync(process.execPath, args, { cwd: root, env: { ...env, MAIN_VITE_SUPABASE_URL: '', MAIN_VITE_SUPABASE_PUBLISHABLE_KEY: '', MAIN_VITE_AUTH_SITE_URL: '' }, windowsHide: true, stdio: ['ignore', log, log], timeout: 1_800_000 })
fs.closeSync(log)
fs.writeFileSync(path.join(evidence, 'receipt.json'), JSON.stringify({ startedAt, finishedAt: new Date().toISOString(), command: process.execPath, args, exit: result.status, signal: result.signal, error: result.error?.message ?? null, output, bundleOfflineChecked: true, scope: 'Installer BUILT and hashed only; never executed on this machine; no signing; no publication', iconSource: 'build/icon.ico (user SX monogram), receipt session-ah-titan-evidence/icon-receipt.json', configSha256: crypto.createHash('sha256').update(fs.readFileSync(configPath)).digest('hex') }, null, 2) + '\n')
console.log(JSON.stringify({ exit: result.status, output }))
process.exitCode = result.status ?? 1
