const { createHash } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

// Both hashes describe the same pinned Windows x64 VSCodium release.
const version = '1.143.17232'
const archiveSha256 = '391348e8fcecce9a6a14907d9663d5d0a67726abb2a001a71aaabe2616613489'
const nodeSha256 = 'd702daa815eabbff763c7d3808e235cf031cf2ca70211b56847bc72f51e240e5'

function verifyNode(directory) {
  const actual = createHash('sha256').update(readFileSync(join(directory, 'node.exe'))).digest('hex')
  if (actual !== nodeSha256) throw new Error('The extracted extension host differs from the pinned distribution.')
}

// Bind the pinned web client's standard storage provider to the local
// Electron embedder. Fail the package build if the upstream bootstrap changes.
function wireStorage(directory) {
  const file = join(directory, 'out/vs/code/browser/workbench/workbench.js')
  const source = readFileSync(file, 'utf8')
  const slot = 'secretStorageProvider:e.remoteAuthority&&!t?void 0:new PWo(i)'
  const bound = 'secretStorageProvider:globalThis.sxclawExtensionStorage??(e.remoteAuthority&&!t?void 0:new PWo(i))'
  const original = source.replace(bound,slot)
  const hash = createHash('sha256').update(original).digest('hex')
  if (hash !== '511529e9fab1aa90497bbe40642b651155d9cc0b09b97138260b826e0897dc90' || original.split(slot).length !== 2) {
    throw Error('Review the storage provider binding for this extension host release.')
  }
  if (source === original) require('node:fs').writeFileSync(file,original.replace(slot,bound))
}

module.exports = { version, archiveSha256, verifyNode, wireStorage }
