// Prepare the two public update files without publishing anything.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { parse, stringify } from 'yaml'

const [source, destination, binaryUrl] = process.argv.slice(2)
if (!source || !destination) throw new Error('Usage: node scripts/prepare-windows-update.mjs <release directory> <new output directory> [HTTPS installer URL]')
const feed = parse(await readFile(join(source, 'latest.yml'), 'utf8'))
const entry = feed.files.find(file => typeof file.url === 'string' && file.url.endsWith('.exe'))
if (!entry || basename(entry.url) !== entry.url || !['SXCLAW-', 'SXCLAW-Setup-'].some(prefix => entry.url.startsWith(prefix + feed.version + '-'))) throw new Error('Expected one versioned SXCLAW Windows installer.')
const installer = join(source, entry.url)
const digest = createHash('sha512')
for await (const chunk of createReadStream(installer)) digest.update(chunk)
if (digest.digest('base64') !== entry.sha512 || (await stat(installer)).size !== entry.size) throw new Error('Installer does not match latest.yml.')
let url = entry.url
if (binaryUrl) {
  const remote = new URL(binaryUrl)
  if (remote.protocol !== 'https:' || remote.username || remote.password || remote.search || remote.hash || !remote.pathname.endsWith('/' + entry.url)) throw new Error('Use a public HTTPS URL ending in the installer filename.')
  url = remote.href
}
const output = resolve(destination)
await mkdir(dirname(output), { recursive: true })
await mkdir(output) // preserve earlier bundles
if (!binaryUrl) await copyFile(installer, join(output, entry.url))
await writeFile(join(output, 'latest.yml'), stringify({ ...feed, path: url, files: [{ ...entry, url }] }))
console.log('Prepared Windows update ' + feed.version + ' in ' + output)
