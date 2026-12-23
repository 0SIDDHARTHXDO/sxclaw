import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'

// Only update the local feed after proving that it names the packaged artifact.
// The EXE and its block map are immutable after electron-builder finishes.
export async function finalizeWindowsFeed(directory, version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a numeric version')
  const path = join(directory, 'latest.yml')
  const feed = parse(await readFile(path, 'utf8'))
  const name = 'SXCLAW-Setup-' + version + '-x64.exe'
  const [entry] = feed.files ?? []
  if (feed.version !== version || feed.path !== name || entry?.url !== name || feed.files.length !== 1)
    throw new Error('Windows feed identity mismatch')
  const file = join(directory, name)
  const sha256 = createHash('sha256')
  const sha512 = createHash('sha512')
  for await (const chunk of createReadStream(file)) {
    sha256.update(chunk)
    sha512.update(chunk)
  }
  if (sha512.digest('base64') !== entry.sha512 || feed.sha512 !== entry.sha512 || (await stat(file)).size !== entry.size)
    throw new Error('Windows feed checksum or size mismatch')
  const notes = new URL('./windows-release-notes/' + version + '.txt', import.meta.url)
  const releaseNotes = (await readFile(notes, 'utf8')).trim().replace(/\r\n/g, '\n')
  const [header, ...changes] = releaseNotes.split('\n').filter(Boolean)
  if (header !== 'SXCLAW ' + version + ' for Windows' || !changes.length || changes.some(s => !/^- \S/.test(s)))
    throw new Error('Expected the exact Windows release title followed by bullet points')
  await writeFile(path, stringify({ ...feed, releaseNotes }))
  await writeFile(join(directory, 'SHA256SUMS.txt'), sha256.digest('hex') + '  ' + name + '\n')
}
