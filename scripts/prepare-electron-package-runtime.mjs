import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { unzipSync } from 'fflate'

// Package from the checksum-verified archive, never an already executed or
// locally modified node_modules/electron/dist binary.
const require = createRequire(import.meta.url)
const { downloadArtifact } = require('@electron/get')
const { extract } = require('@electron-internal/extract-zip')
const { version } = require('electron/package.json')
const checksums = require('electron/checksums.json')
const file = `electron-v${version}-win32-x64.zip`
const archive = await downloadArtifact({ version, artifactName: 'electron', platform: 'win32', arch: 'x64', checksums })
const archiveBytes = await readFile(archive)
const sha256 = createHash('sha256').update(archiveBytes).digest('hex')
if (checksums[file]?.toLowerCase() !== sha256) throw new Error(`Electron archive checksum mismatch: ${file}`)
const destination = resolve('build/electron-package-runtime')
await mkdir(destination, { recursive: true })
await extract(archive, { dir: destination })
// An archive checksum alone does not prove that an existing extracted executable
// still matches it. Compare the bytes again before handing them to the packager.
const originalExecutable = unzipSync(archiveBytes, { filter: entry => entry.name === 'electron.exe' })['electron.exe']
if (!originalExecutable) throw new Error('Verified Electron archive has no electron.exe')
const executableSha256 = createHash('sha256').update(originalExecutable).digest('hex')
const extractedSha256 = createHash('sha256').update(await readFile(resolve(destination, 'electron.exe'))).digest('hex')
if (extractedSha256 !== executableSha256) throw new Error('Extracted Electron executable differs from the verified archive')
await writeFile('build/electron-package-runtime.json', JSON.stringify({ version, file, sha256, executableSha256, source: `https://github.com/electron/electron/releases/tag/v${version}` }, null, 2) + '\n')
console.log(`Prepared checksum-verified Electron ${version} for Windows x64 packaging.`)
