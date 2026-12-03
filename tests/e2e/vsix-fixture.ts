/**
 * Build the real fixture VSIX from tests/fixtures/vsix-extension.
 *
 * The `.vsix` is a plain STORED-method zip. This writer is intentionally the same
 * format the app's CRC-verified extractor accepts, so the install journey exercises
 * the production extraction path rather than a mocked installer.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { crc32 } from 'node:zlib'

const fixtureRoot = resolve(import.meta.dirname, '..', 'fixtures', 'vsix-extension')

const u16le = (value: number): Buffer => {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value & 0xffff, 0)
  return buffer
}
const u32le = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

const buildZip = (entries: readonly { name: string; data: Buffer }[]): Buffer => {
  const body: Buffer[] = []
  const central: Array<{ name: Buffer; crc: number; size: number; offset: number }> = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const crc = crc32(entry.data) >>> 0
    const local = Buffer.concat([
      u32le(0x04034b50), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
      u32le(crc), u32le(entry.data.length), u32le(entry.data.length),
      u16le(name.length), u16le(0), name
    ])
    central.push({ name, crc, size: entry.data.length, offset })
    body.push(local, entry.data)
    offset += local.length + entry.data.length
  }
  const records = central.map((item) => Buffer.concat([
    u32le(0x02014b50), u16le(0x031e), u16le(20), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(item.crc), u32le(item.size), u32le(item.size),
    u16le(item.name.length), u16le(0), u16le(0), u16le(0), u16le(0),
    u32le(0), u32le(item.offset), item.name
  ]))
  const centralSize = records.reduce((sum, record) => sum + record.length, 0)
  const eocd = Buffer.concat([
    u32le(0x06054b50), u16le(0), u16le(0), u16le(central.length), u16le(central.length),
    u32le(centralSize), u32le(offset), u16le(0)
  ])
  return Buffer.concat([...body, ...records, eocd])
}

const collect = (directory: string, prefix = ''): Array<{ name: string; data: Buffer }> => {
  const entries: Array<{ name: string; data: Buffer }> = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) entries.push(...collect(join(directory, entry.name), relative))
    else entries.push({ name: `extension/${relative}`, data: readFileSync(join(directory, entry.name)) })
  }
  return entries
}

export const buildFixtureVsixFrom = (root: string, targetPath: string): string => {
  mkdirSync(dirname(targetPath), { recursive: true })
  writeFileSync(targetPath, buildZip(collect(resolve(root))))
  return targetPath
}

export const buildFixtureVsix = (targetPath: string): string => buildFixtureVsixFrom(fixtureRoot, targetPath)

export { fixtureRoot }
