import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { listPackage, extractFile, statFile } from '@electron/asar'
import { unzipSync } from 'fflate'

const root = process.cwd()
const candidate = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
if (fs.existsSync(output)) throw new Error('Evidence directory already exists; choose a new one.')
fs.mkdirSync(output, { recursive: true })
const archive = path.join(candidate, 'resources/app.asar')
const files = listPackage(archive).map(p => p.replaceAll('\\', '/').slice(1))
const hash = value => crypto.createHash('sha256').update(value).digest('hex')
const read = p => extractFile(archive, path.normalize(p))
const app = JSON.parse(read('package.json').toString())
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'))
const packageFiles = files.filter(p => p.endsWith('/package.json') || p === 'package.json')
const inventory = []
const notices = []
// Some packages omit their MIT texts from npm. Only credit the pinned version
// when the separately packaged notice is actually present in the installer.
const externalNotices = new Map([
  ['lazy-val@1.0.5', 'lazy-val-MIT.txt'],
  ['onnxruntime-node@1.29.0', 'onnxruntime-node-and-common-MIT.txt'],
  ['onnxruntime-common@1.29.0', 'onnxruntime-node-and-common-MIT.txt']
])
for (const p of packageFiles) {
  const manifest = JSON.parse(read(p).toString())
  if (!manifest.name || !manifest.version) continue
  const directory = path.posix.dirname(p)
  const noticeFiles = files.filter(f => path.posix.dirname(f) === directory && /^(?:LICEN[CS]E|COPYING|NOTICE|ThirdPartyNotices)(?:[.-]|$)/i.test(path.posix.basename(f)))
  const licenses = []
  for (const file of noticeFiles) {
    try {
      const bytes = read(file)
      licenses.push({ path: file, sha256: hash(bytes) })
      notices.push(`\n${'='.repeat(80)}\n${manifest.name}@${manifest.version} — ${file}\n${'='.repeat(80)}\n${bytes.toString('utf8')}\n`)
    } catch (error) { licenses.push({ path: file, error: String(error) }) }
  }
  const notice = externalNotices.get(manifest.name + '@' + manifest.version)
  if (!licenses.length && notice) {
    const file = 'resources/ThirdPartyNotices/' + notice
    const source = path.join(candidate, file)
    if (fs.existsSync(source)) {
      const bytes = fs.readFileSync(source)
      if (bytes.includes('MIT License') && bytes.includes('Permission is hereby granted')) {
        licenses.push({ path: file, sha256: hash(bytes) })
        notices.push(`\n${manifest.name}@${manifest.version} — ${file}\n${bytes.toString('utf8')}\n`)
      }
    }
  }
  const location = directory === '.' ? '' : directory
  inventory.push({ name: manifest.name, version: manifest.version, location, license: manifest.license ?? null, internal: manifest.name.startsWith('@openassist/') || manifest.name === app.name, noticeFiles: licenses, lockVersion: lock.packages[location]?.version ?? null, manifestSha256: hash(read(p)) })
}
const buildInventory = Object.entries(lock.packages).filter(([p, item]) => p.includes('node_modules/') && !item.link).map(([p, item]) => ({ path: p, name: item.name ?? p.slice(p.lastIndexOf('node_modules/') + 13), version: item.version, license: item.license ?? null, role: item.dev ? 'build-only-or-bundled-build-input' : 'runtime', integrity: item.integrity ?? null }))
const bundledManifest = JSON.parse(fs.readFileSync(path.join(candidate, 'resources/bundled/bundled-runtimes.json'), 'utf8'))
const bundled = []
for (const runtime of bundledManifest.runtimes) {
  const artifact = fs.readFileSync(path.join(candidate, 'resources/bundled', runtime.artifact))
  if (hash(artifact) !== runtime.sha256) throw new Error('Bundled runtime hash mismatch')
  const licenseFiles = []
  const entries = unzipSync(artifact, { filter: entry => /(?:^|\/)(?:LICENSE|COPYING|NOTICE)(?:[.-]|$)/i.test(entry.name) })
  for (const [name, bytes] of Object.entries(entries)) {
    licenseFiles.push({ path: name, sha256: hash(bytes) })
    notices.push(`\n${'='.repeat(80)}\nBundled ${runtime.tool}@${runtime.version} — ${name}\n${'='.repeat(80)}\n${Buffer.from(bytes).toString('utf8')}\n`)
  }
  bundled.push({ ...runtime, verifiedSha256: hash(artifact), licenseFiles })
}
const valuePatterns = [
  /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-proj-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|AIza[A-Za-z0-9_-]{20,})\b/,
  /\bbearer\s+[A-Za-z0-9\-._~+/=]{16,}/i,
  /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/
]
const canaries = ['sk-ant-api03-' + 'A'.repeat(32), 'ghp_' + 'B'.repeat(24), 'AKIAIOSFODNN7EXAMPLE', 'Authorization: Bearer ' + 'c'.repeat(20), '-----BEGIN PRIVATE KEY-----']
if (!canaries.every(value => valuePatterns.some(pattern => pattern.test(value)))) throw new Error('Secret detector self-test failed')
let scannedBytes = 0
let scannedFiles = 0
const matches = [], absolutePaths = [], readErrors = []
const unwanted = files.filter(p => p.split('/').some(part => ['.git', '.env', '.env.local', '.utim_tmp', 'test-results', 'playwright-report'].includes(part)) || p.endsWith('.map'))
for (const file of files) {
  if (!/\.(?:[cm]?js|json|html|css|txt|md|ts|ya?ml|pem|key)$/i.test(file)) continue
  if ('files' in statFile(archive, path.normalize(file))) continue
  try {
    const bytes = read(file)
    scannedBytes += bytes.length
    scannedFiles++
    const text = bytes.toString('utf8')
    for (let i = 0; i < valuePatterns.length; i++) if (valuePatterns[i].test(text)) matches.push({ file, detector: i, sha256: hash(bytes) })
    if (/C:[\\/]+Users[\\/]+SIDHU/i.test(text)) absolutePaths.push({ file })
  } catch (error) { readErrors.push({ file, error: String(error) }) }
}
const outputFile = (name, value) => fs.writeFileSync(path.join(output, name), JSON.stringify(value, null, 2) + '\n', { flag: 'wx' })
const identity = { product: app.name, version: app.version, archiveSha256: hash(fs.readFileSync(archive)), recordedAt: new Date().toISOString() }
outputFile('dependency-inventory.json', { ...identity, shipped: inventory, lockfileBuildInputs: buildInventory, bundled, limitations: ['Manifest/notice inventory is not legal clearance or vulnerability scanning.', 'Bundled JS can incorporate dependencies not represented by a separate shipped manifest; lockfile inputs are listed separately.', 'No remote advisory database queried or dependency updated.'] })
outputFile('sbom.cdx.json', { bomFormat: 'CycloneDX', specVersion: '1.5', version: 1, metadata: { timestamp: identity.recordedAt, component: { type: 'application', name: app.name, version: app.version } }, components: inventory.filter(p => !p.internal).map(p => ({ type: 'library', 'bom-ref': `${p.name}@${p.version}:${p.location}`, name: p.name, version: p.version, hashes: [{ alg: 'SHA-256', content: p.manifestSha256 }], ...(typeof p.license === 'string' ? { licenses: [{ expression: p.license }] } : {}), properties: [{ name: 'sxclaw:shipped-location', value: p.location }] })) })
outputFile('package-scan.json', { ...identity, scannedFiles, scannedBytes, canaries: canaries.length, matches, absolutePaths, readErrors, unwanted, status: matches.length || absolutePaths.length || readErrors.length || unwanted.length ? 'REVIEW_REQUIRED' : 'PASS', limitations: 'Value-shaped static scan; no claim of exhaustive secret detection or security certification. Matches contain only paths and detector IDs, never values.' })
fs.writeFileSync(path.join(output, 'THIRD_PARTY_NOTICES.txt'), `SXCLAW local candidate — collected upstream notices\nNot a legal opinion. Application ownership/license remains the project owner decision.\n${notices.join('\n')}`, { flag: 'wx' })
console.log(JSON.stringify({ ...identity, shippedPackages: inventory.length, missingNotices: inventory.filter(p => !p.internal && !p.noticeFiles.length).map(p => p.name), bundledLicenseFiles: bundled.map(p => p.licenseFiles.length), scannedFiles, scannedBytes, matches, absolutePaths, readErrors, unwanted }, null, 2))
