import { opendir, open } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { canonicalAndroidPath } from './android-gradle'

const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')

// Read only bounded PNGs from the selected module's Gradle screenshot output.
// A failed compile must never make a previous render look current.
export async function composeFrames(root: string, module: string, variant: string, started: number, cached: boolean) {
  const frames: Array<{name: string; png: string; reference?: string}> = []
  if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(variant) || !canonicalAndroidPath(module, 'directory', root)) return frames
  const base = join(module, 'build/outputs/screenshotTest-results/preview', variant, 'rendered')
  const references = join(module, 'src/screenshotTest' + variant[0]!.toUpperCase() + variant.slice(1), 'reference')
  let bytes = 6_000_000
  let remaining = 1000
  async function png(file: string, minimum: number) {
    const path = canonicalAndroidPath(file, 'file', root)
    if (!path) return
    const handle = await open(path, 'r')
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.nlink !== 1 || stat.size < 33 || stat.size > Math.min(bytes, 2_000_000) || stat.mtimeMs < minimum) return
      const data = Buffer.alloc(stat.size)
      if ((await handle.read(data)).bytesRead !== stat.size || !data.subarray(0, 8).equals(pngSignature)) return
      if (data.readUInt32BE(16) * data.readUInt32BE(20) > 12_000_000) return
      bytes -= data.length
      return data.toString('base64')
    } finally { await handle.close() }
  }
  async function visit(folder: string, depth: number): Promise<void> {
    if (depth > 18 || !canonicalAndroidPath(folder, 'directory', root)) return
    for await (const entry of await opendir(folder)) {
      if (--remaining < 0 || bytes <= 0 || frames.length >= 24) return
      if (entry.isSymbolicLink()) continue
      const path = join(folder, entry.name)
      if (entry.isDirectory()) await visit(path, depth + 1)
      else if (entry.isFile() && entry.name.endsWith('.png')) {
        const name = relative(base, path).replace(/\\/gu, '/')
        const rendered = await png(path, cached ? 0 : started)
        if (!rendered || name.length > 1024) continue
        const reference = await png(join(references, name), 0)
        frames.push({name, png: rendered, ...(reference ? {reference} : {})})
      }
    }
  }
  await visit(base, 0)
  return frames.sort((a,b) => a.name.localeCompare(b.name))
}
