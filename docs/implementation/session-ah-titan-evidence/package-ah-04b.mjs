import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

// AH attempt-3 packaging step: the rc4 candidate already exists from the prior
// attempt (built from the same frozen source). Instead of repackaging, PROVE the
// existing candidate matches the current build byte-for-byte via the artifact
// manifest; only package when no candidate exists.

const root = process.cwd()
const candidate = path.join(root, 'release/session-ah-rc4/win-unpacked')
const receiptPath = path.join(root, 'docs/implementation/session-ah-titan-evidence/package-04/receipt.json')

if (!fs.existsSync(candidate)) {
  const result = spawnSync(process.execPath, ['docs/implementation/session-ah-titan-evidence/package-ah-04.mjs'], { stdio: 'inherit', windowsHide: true })
  process.exit(result.status ?? 1)
}

const prior = JSON.parse(fs.readFileSync(receiptPath, 'utf8'))
if (prior.exit !== 0) throw new Error('Existing rc4 candidate was not built successfully.')
const sourceManifest = path.join(root, 'docs/implementation/session-ah-titan-evidence/ah-final/source.json')
const verify = spawnSync(process.execPath, [
  'scripts/release-artifact-manifest.mjs', 'release/session-ah-rc4/win-unpacked',
  'docs/implementation/session-ah-titan-evidence/package-04/verify-existing.json', sourceManifest
], { stdio: 'inherit', windowsHide: true })
if (verify.status !== 0) throw new Error('Existing rc4 candidate does NOT match the current build; refusing to reuse it.')
console.log('Existing rc4 candidate verified byte-identical to the current build; reusing it.')
