import fs from 'node:fs'
import path from 'node:path'
import { listPackage, extractFile } from '@electron/asar'

const archive = process.argv[2]
const output = process.argv[3]
const files = listPackage(archive).map(p => p.replaceAll('\\', '/'))
const packages = files.filter(p => p.endsWith('/package.json')).map(p => {
  try {
    const pkg = JSON.parse(extractFile(archive, path.normalize(p.slice(1))).toString())
    return { path: p, name: pkg.name, version: pkg.version, license: pkg.license, private: pkg.private }
  } catch (error) { return { path: p, error: String(error) } }
})
const suspicious = files.filter(p => p.split('/').some(part => ['tests', 'test-results', '.git', '.env', '.utim_tmp'].includes(part)))
const native = files.filter(p => /\.node$|rg\.exe$|OpenConsole\.exe$|onnx.*\.dll$/i.test(p))
const result = { recordedAt: new Date().toISOString(), archive, bytes: fs.statSync(archive).size, fileCount: files.length, packages, suspicious, sourceMaps: files.filter(p => p.endsWith('.map')), native, files }
fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify({ archive, bytes: result.bytes, fileCount: files.length, packageCount: packages.length, suspicious: suspicious.slice(0, 20), sourceMapCount: result.sourceMaps.length, native, mainAssets: files.filter(p => p.startsWith('/out/main/')).slice(0, 12) }, null, 2))
console.log(extractFile(archive, 'package.json').toString())
