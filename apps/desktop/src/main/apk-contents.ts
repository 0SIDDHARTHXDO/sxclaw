import type { FileHandle } from 'node:fs/promises'
import type { AndroidBuildData } from '@openassist/shared-contracts'

type Contents = NonNullable<AndroidBuildData['apk']>['contents']

// Read only the ZIP directory. Never inflate, execute, or extract APK entries.
export async function apkContents(file: FileHandle, size: number, format: 'apk' | 'aab' = 'apk'): Promise<Contents> {
  const read = async (offset: number, bytes: number) => {
    const data = Buffer.alloc(bytes)
    let done = 0
    while (done < bytes) {
      const chunk = await file.read(data, done, bytes - done, offset + done)
      if (chunk.bytesRead === 0) throw new Error('Truncated APK directory')
      done += chunk.bytesRead
    }
    return data
  }
  if (size < 22) return
  const start = Math.max(0, size - 65557)
  const tail = await read(start, size - start)
  let end = tail.length - 22
  while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 || end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--
  if (end < 0 || tail.readUInt32LE(end + 4) !== 0) return
  const count = tail.readUInt16LE(end + 10)
  const length = tail.readUInt32LE(end + 12)
  const offset = tail.readUInt32LE(end + 16)
  if (!count || count === 65535 || count !== tail.readUInt16LE(end + 8) ||
      length > 16 * 1024 * 1024 || offset + length !== start + end) return
  const directory = await read(offset, length)
  const groups = new Map<string, number>()
  const largest: {name: string; bytes: number}[] = []
  const required = new Set(['BundleConfig.pb', 'base/manifest/AndroidManifest.xml'])
  let cursor = 0
  let total = 0
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > length || directory.readUInt32LE(cursor) !== 0x02014b50) return
    const bytes = directory.readUInt32LE(cursor + 20)
    const len = directory.readUInt16LE(cursor + 28)
    total += bytes
    if (total > offset || !len || len > 4096 || directory.readUInt32LE(cursor + 42) >= offset) return
    const next = cursor + 46 + len + directory.readUInt16LE(cursor + 30) + directory.readUInt16LE(cursor + 32)
    if (next > length) return
    const name = directory.toString('utf8',cursor + 46,cursor + 46 + len).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    if (format === 'aab' && (name === 'BundleConfig.pb' || name === 'base/manifest/AndroidManifest.xml')) {
      if (!bytes || !required.delete(name)) return
    }
    cursor = next
    const group = /^classes\d*\.dex$/u.test(name) ? 'DEX code' : name.startsWith('lib/') ? 'Native libraries'
      : name.startsWith('res/') || name === 'resources.arsc' ? 'Resources' : name.startsWith('assets/') ? 'Assets' : 'Other'
    groups.set(group,(groups.get(group) ?? 0) + bytes)
    if (bytes && (largest.length < 8 || largest[7]!.bytes < bytes)) {
      largest.push({name:name.slice(0,250),bytes})
      largest.sort((a,b) => b.bytes - a.bytes)
      if (largest.length > 8) largest.pop()
    }
  }
  if (cursor !== length || (format === 'aab' && required.size)) return
  return { count, largest, sections: Array.from(groups, ([name,bytes]) => ({name,bytes})).sort((a,b) => b.bytes - a.bytes) }
}
