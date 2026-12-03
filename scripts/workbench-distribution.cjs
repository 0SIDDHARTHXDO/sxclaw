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

module.exports = { version, archiveSha256, verifyNode }
