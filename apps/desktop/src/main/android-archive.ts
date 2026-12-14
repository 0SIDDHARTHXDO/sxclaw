import type { FileHandle } from 'node:fs/promises'
import type { AndroidArchive } from '@openassist/shared-contracts'

type Row = Extract<AndroidArchive, { ok: true }>['groups'][number]

function category(path: string): string {
  if (/(^|\/)AndroidManifest\.xml$/u.test(path)) return 'Manifests'
  if (/\.dex$/u.test(path)) return 'DEX bytecode'
  if (/\.so$/u.test(path)) return 'Native libraries'
  if (/(^|\/)assets\//u.test(path)) return 'Assets'
  if (/(^|\/)(res\/|resources\.(pb|arsc)$)/u.test(path)) return 'Resources'
  if (/^(META-INF|BUNDLE-METADATA)\//u.test(path)) return 'Metadata'
  return 'Other'
}

async function readRange(file: FileHandle, start: number, length: number) {
  const bytes = Buffer.alloc(length)
  for (let pos = 0; pos < length;) {
    const { bytesRead } = await file.read(bytes, pos, length - pos, start + pos)
    if (!bytesRead) throw new Error('Unexpected end of archive')
    pos += bytesRead
  }
  return bytes
}

// Read ZIP directory metadata only. Never inflate entries, follow paths or run the app.
export async function inspectAndroidArchive(file: FileHandle, size: number): Promise<AndroidArchive> {
  const invalid = { ok: false, reason: 'Incomplete or invalid package directory. Rebuild the archive and reopen it.' } as const
  const unsupported = { ok: false, reason: 'Split archives, ZIP64 and directories over 16 MiB require an external analyzer.' } as const
  try {
    const start = Math.max(0, size - 65535 - 22)
    const tail = await readRange(file, start, size - start)
    let end = tail.length - 22
    while (end >= 0 && (tail.readUInt32LE(end) !== 0x06054b50 || end + 22 + tail.readUInt16LE(end + 20) !== tail.length)) end--
    if (end < 0) return invalid
    const count = tail.readUInt16LE(end + 10)
    const length = tail.readUInt32LE(end + 12)
    const offset = tail.readUInt32LE(end + 16)
    if (tail.readUInt32LE(end + 4) || count !== tail.readUInt16LE(end + 8) ||
        count === 65535 || length > 16 * 1024 * 1024 || offset === 0xffffffff) return unsupported
    if (offset + length !== start + end || count * 46 > length) return invalid
    const dir = await readRange(file, offset, length)
    const groups = new Map<string, Row>()
    const largest: Row[] = []
    let pos = 0
    let entries = 0
    for (let i = 0; i < count; i++) {
      if (pos + 46 > dir.length || dir.readUInt32LE(pos) !== 0x02014b50) return invalid
      const n = dir.readUInt16LE(pos + 28)
      const next = pos + 46 + n + dir.readUInt16LE(pos + 30) + dir.readUInt16LE(pos + 32)
      if (next > dir.length || !n) return invalid
      const compressed = dir.readUInt32LE(pos + 20)
      const expanded = dir.readUInt32LE(pos + 24)
      const local = dir.readUInt32LE(pos + 42)
      if (compressed === 0xffffffff || expanded === 0xffffffff || local === 0xffffffff || dir.readUInt16LE(pos + 34)) return unsupported
      if (local + 30 + compressed > offset) return invalid
      const path = dir.toString('utf8', pos + 46, pos + 46 + n)
      pos = next
      if (path.endsWith('/')) continue
      entries++
      const label = category(path)
      const row = groups.get(label) ?? { label, count: 0, compressed: 0, expanded: 0 }
      row.count++
      row.compressed += compressed
      row.expanded += expanded
      groups.set(label, row)
      if (largest.length < 20 || compressed > largest[19]!.compressed) {
        const clean = path.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '�')
        largest.push({ label: clean.length > 320 ? clean.slice(0, 140) + '…' + clean.slice(-179) : clean, count: 1, compressed, expanded })
        largest.sort((a, b) => b.compressed - a.compressed)
        largest.length = Math.min(largest.length, 20)
      }
    }
    if (pos !== length) return invalid
    return { ok: true, entries, groups: [...groups.values()].sort((a, b) => b.compressed - a.compressed), largest }
  } catch {
    return invalid
  }
}
