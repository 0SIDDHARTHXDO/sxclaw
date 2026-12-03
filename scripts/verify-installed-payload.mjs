import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, realpath, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'

const [buildDirectory, installDirectory, reportPath] = process.argv.slice(2)
if (!buildDirectory || !installDirectory || !reportPath) {
  throw new Error('Expected the packaged directory, installed directory and JSON report path.')
}
const build = await realpath(buildDirectory)
const installed = await realpath(installDirectory)
if (relative(build, installed) === '') throw new Error('The build and installation must be different directories.')

async function sha256(file) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(file)) hash.update(bytes)
  return hash.digest('hex')
}

let files = 0
let bytes = 0
async function compareDirectory(folder) {
  const destination = join(installed, relative(build, folder))
  if (!(await lstat(destination)).isDirectory()) throw new Error(`Expected installed directory at ${destination}`)
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const source = join(folder, entry.name)
    if (entry.isDirectory()) {
      await compareDirectory(source)
      continue
    }
    if (!entry.isFile()) throw new Error(`Unexpected non-file in packaged payload: ${source}`)
    const name = relative(build, source)
    const target = join(installed, name)
    const [before, after] = await Promise.all([lstat(source), lstat(target)])
    if (!after.isFile() || before.size !== after.size || await sha256(source) !== await sha256(target)) {
      throw new Error(`Installed file differs from packaged payload: ${name}`)
    }
    files++
    bytes += before.size
  }
}
await compareDirectory(build)
if (files === 0) throw new Error('The packaged payload was empty.')
await writeFile(reportPath, JSON.stringify({ comparedPayloadFiles: files, comparedBytes: bytes }, null, 2) + '\n')
console.log(`Verified ${files} payload files (${bytes} bytes).`)
