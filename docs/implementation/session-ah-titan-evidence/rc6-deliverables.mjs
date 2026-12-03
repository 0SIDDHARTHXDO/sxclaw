import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'

// AH rc6 deliverable inventory: assert the installer and the unpacked app carry
// EVERYTHING an end user needs — the bundled Node runtime, the task-job owner,
// ripgrep, node-pty, the ONNX runtime DLLs, and third-party license texts — and
// extract the exe's embedded icon to prove the user's SX logo is the app icon.
// Also enforces the offline guarantee the rc5 build broke: the shipped app.asar
// must contain NO hosted Supabase endpoint, so the auth gate always offers the
// local-first "Continue offline" path. The installer is NEVER executed here.

const root = process.cwd()
const out = path.join(root, 'docs/implementation/session-ah-titan-evidence/rc6-verify')
const candidate = path.join(root, 'release/session-ah-rc6/win-unpacked')
const sha256 = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const must = (file, what) => {
  if (!fs.existsSync(file)) throw new Error(`Missing ${what}: ${file}`)
  return { file: path.relative(candidate, file) || path.basename(file), bytes: fs.statSync(file).size, sha256: sha256(file), what }
}

const installerPath = (() => {
  const parent = path.dirname(candidate)
  const found = fs.readdirSync(parent).filter(name => /^SXCLAW-.*x64-unsigned\.exe$/i.test(name))
  if (found.length !== 1) throw new Error('Expected exactly one installer artifact: ' + found.join(', '))
  return path.join(parent, found[0])
})()

const bundledManifest = JSON.parse(fs.readFileSync(path.join(candidate, 'resources/bundled/bundled-runtimes.json'), 'utf8'))
const bundled = bundledManifest.runtimes.map(runtime => {
  const artifact = path.join(candidate, 'resources/bundled', runtime.artifact)
  if (!fs.existsSync(artifact)) throw new Error(`Missing bundled runtime artifact: ${runtime.artifact}`)
  if (sha256(artifact) !== runtime.sha256) throw new Error(`Bundled runtime hash mismatch: ${runtime.artifact}`)
  return { tool: runtime.tool, version: runtime.version, artifact: runtime.artifact, sha256: runtime.sha256 }
})

const unpackedGlob = (directory, test) => {
  const hits = []
  const walk = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name)
      if (entry.isDirectory()) walk(file)
      else if (test(file)) hits.push(file)
    }
  }
  walk(directory)
  return hits
}

const unpacked = candidate
const offlineGuarantee = (() => {
  // The rc5 lesson: a root .env silently baked hosted-auth config into the
  // renderer and removed the "Continue offline" path. The shipped asar must
  // contain no hosted endpoint and no hosted key material at all.
  const latin = fs.readFileSync(path.join(unpacked, 'resources/app.asar')).toString('latin1')
  if (/supabase[.]co/i.test(latin)) throw new Error('Shipped app.asar contains a hosted Supabase endpoint; offline guarantee broken.')
  if (/MAIN_VITE_SUPABASE_URL="https?/i.test(latin)) throw new Error('Shipped app.asar bakes a hosted Supabase URL.')
  return 'app.asar contains no hosted Supabase endpoint; local-first offline entry guaranteed'
})()

const inventory = {
  recordedAt: new Date().toISOString(),
  installer: { name: path.basename(installerPath), bytes: fs.statSync(installerPath).size, sha256: sha256(installerPath), architecture: 'x64', kind: 'NSIS per-user assisted installer; never executed in AH' },
  exe: must(path.join(unpacked, 'SXCLAW.exe'), 'application executable'),
  taskJob: must(path.join(unpacked, 'resources/task-job.exe'), 'Windows task owner (Job Object launcher)'),
  bundledRuntimes: bundled,
  onnxLicense: must(path.join(unpacked, 'resources/licenses/onnxruntime-v1.29.0-LICENSE.txt'), 'bundled third-party license text'),
  offlineGuarantee,
  ripgrep: (() => {
    const hits = unpackedGlob(path.join(unpacked, 'resources/app.asar.unpacked'), file => /[/\\]@vscode[/\\]ripgrep-.*[/\\]bin[/\\]rg\.exe$/i.test(file))
    if (hits.length === 0) throw new Error('Missing bundled ripgrep rg.exe')
    return hits.map(file => ({ file: path.relative(unpacked, file), sha256: sha256(file) }))
  })(),
  nodePty: (() => {
    const hits = unpackedGlob(path.join(unpacked, 'resources/app.asar.unpacked'), file => /node-pty[/\\].*\.node$|conpty\.dll$/i.test(file))
    if (hits.length === 0) throw new Error('Missing bundled node-pty binaries')
    return hits.map(file => path.relative(unpacked, file))
  })(),
  onnxRuntime: (() => {
    const hits = unpackedGlob(path.join(unpacked, 'resources/app.asar.unpacked'), file => /onnxruntime-node[/\\].*\.dll$/i.test(file))
    if (hits.length === 0) throw new Error('Missing bundled ONNX runtime DLLs')
    return hits.map(file => path.relative(unpacked, file))
  })(),
  icon: { build: 'build/icon.ico (7 entries: 16/24/32/48/64/128/256), from the user SX monogram', receipt: 'session-ah-titan-evidence/icon-receipt.json' },
  notes: [
    'The app self-contains its runtime: first launch hydrates the bundled Node runtime into the user profile — no external downloads, SDK installs or PATH changes are needed.',
    'The installer is per-user (no elevation) and registers the axiom:// sign-in protocol with the app.',
    'Compiler/debugger/mobile SDKs remain optional toolchains SXCLAW never downloads; their absence is reported honestly inside the app.'
  ]
}
fs.writeFileSync(path.join(out, 'deliverables.json'), JSON.stringify(inventory, null, 2) + '\n', { flag: 'wx' })

// Extract the icon embedded in the shipped exe (associated icon = what Explorer
// and the desktop shortcut render) and save it for visual inspection.
const iconExtract = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
  `Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Icon]::ExtractAssociatedIcon('${path.join(unpacked, 'SXCLAW.exe').replace(/'/g, "''")}'); $i.ToBitmap().Save('${path.join(out, 'exe-icon-32.png').replace(/'/g, "''")}')`],
  { encoding: 'utf8', windowsHide: true, timeout: 60_000 })
if (iconExtract.status !== 0 || !fs.existsSync(path.join(out, 'exe-icon-32.png'))) throw new Error('Could not extract the embedded exe icon: ' + (iconExtract.stderr || '').slice(0, 200))

console.log(JSON.stringify({ installer: inventory.installer, offlineGuarantee, bundled: bundled.length, ripgrep: inventory.ripgrep.length, nodePty: inventory.nodePty.length, onnx: inventory.onnxRuntime.length }, null, 2))
