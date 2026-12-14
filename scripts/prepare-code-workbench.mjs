import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import distribution from './workbench-distribution.cjs'

if (process.platform === 'win32') {
  const { version, archiveSha256: checksum } = distribution
  const cache = resolve('.local', 'vscodium-reh-web-' + version + '.tar.gz')
  const valid = bytes => createHash('sha256').update(bytes).digest('hex') === checksum
  await mkdir(resolve('.local'), { recursive: true })
  if (!await readFile(cache).then(valid, () => false)) {
    const name = 'vscodium-reh-web-win32-x64-' + version + '.tar.gz'
    const response = await fetch('https://github.com/VSCodium/vscodium/releases/download/' + version + '/' + name)
    if (!response.ok) throw new Error('Extension workbench download failed: ' + response.status)
    const bytes = Buffer.from(await response.arrayBuffer())
    if (!valid(bytes)) throw new Error('Extension workbench checksum mismatch')
    await writeFile(cache, bytes)
  }
  await mkdir(resolve('build'), {recursive: true})
  const stage = await mkdtemp(resolve('build', 'workbench-stage-'))
  try {
    execFileSync(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', cache, '-C', stage])
    distribution.verifyNode(stage)
    distribution.wireStorage(stage)
    const output = resolve('build', 'code-workbench')
    await rm(output, {recursive: true, force: true})
    await rename(stage, output)
    const { cp } = await import('node:fs/promises')
    await cp(resolve('scripts/workspace-bridge'), join(output, 'extensions', 'sxclaw-workspace-bridge'), {recursive: true})
  } finally { await rm(stage, {recursive: true, force: true}) }
}
