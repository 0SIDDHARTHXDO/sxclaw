import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { extractFile } from '@electron/asar'

const candidate = path.resolve(process.argv[2])
const output = path.resolve(process.argv[3])
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const archive = path.join(candidate, 'resources/app.asar')
const mismatches = []
const bundles = []
function verify(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) verify(file)
    else {
      const sourceHash = hash(fs.readFileSync(file))
      let packagedHash = null
      try { packagedHash = hash(extractFile(archive, path.normalize(file))) } catch {}
      bundles.push({ path: file.replaceAll('\\', '/'), sourceHash, packagedHash })
      if (sourceHash !== packagedHash) mismatches.push(file)
    }
  }
}
verify('out')
const taskJobReceipt = JSON.parse(fs.readFileSync(path.join(candidate, 'resources/task-job-build.json'), 'utf8'))
const taskJobSourceMatch = hash(fs.readFileSync(taskJobReceipt.source)) === taskJobReceipt.sourceSha256
const taskJobBinaryMatch = hash(fs.readFileSync(path.join(candidate, 'resources/task-job.exe'))) === taskJobReceipt.artifactSha256
if (!taskJobSourceMatch || !taskJobBinaryMatch) mismatches.push('resources/task-job.exe provenance')
const artifacts = []
function inventory(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name)
    if (entry.isSymbolicLink()) throw new Error(`Unexpected artifact link: ${file}`)
    if (entry.isDirectory()) inventory(file)
    else artifacts.push({ path: path.relative(path.dirname(candidate), file).replaceAll('\\', '/'), bytes: fs.statSync(file).size, sha256: hash(fs.readFileSync(file)) })
  }
}
inventory(candidate)
for (const name of fs.readdirSync(path.dirname(candidate))) {
  const file = path.join(path.dirname(candidate), name)
  if (fs.statSync(file).isFile() && /\.exe(?:\.blockmap)?$/.test(name)) artifacts.push({ path: name, bytes: fs.statSync(file).size, sha256: hash(fs.readFileSync(file)) })
}
const app = JSON.parse(extractFile(archive, 'package.json').toString())
const sourceManifest = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : null
const result = { recordedAt: new Date().toISOString(), product: 'SXCLAW', internalName: app.name, version: app.version, channel: 'unsigned-internal-candidate', platform: 'win32', architecture: 'x64', sourceIdentity: sourceManifest?.identity ?? null, configSha256: hash(fs.readFileSync('electron-builder.rc.yml')), signing: 'NotSigned; see independent Windows Authenticode receipts', packageContentsMatchFinalBuild: mismatches.length === 0, taskJob: { sourceMatch: taskJobSourceMatch, binaryMatch: taskJobBinaryMatch, receipt: taskJobReceipt }, mismatches, bundles, artifacts }
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ version: result.version, files: artifacts.length, bytes: artifacts.reduce((sum, file) => sum + file.bytes, 0), comparedBundles: bundles.length, mismatches, sourceIdentity: result.sourceIdentity }))
if (mismatches.length) process.exitCode = 1
