import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })

const table = (() => {
  const values = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    values[n] = c >>> 0
  }
  return values
})()
const crc = (buffer: Buffer): number => {
  let c = 0xffffffff
  for (const byte of buffer) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const chunk = (type: string, data: Buffer): Buffer => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const head = Buffer.from(type, 'ascii')
  const sum = Buffer.alloc(4)
  sum.writeUInt32BE(crc(Buffer.concat([head, data])))
  return Buffer.concat([length, head, data, sum])
}
const png = (width: number, height: number, color: readonly [number, number, number]): Buffer => {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const rows: Buffer[] = []
  for (let y = 0; y < height; y += 1) {
    rows.push(Buffer.from([0]))
    for (let x = 0; x < width; x += 1) rows.push(Buffer.from([color[0], color[1], color[2], 255]))
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))
  ])
}
const fixture = (baseline: Buffer | null, current: Buffer | null) => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-visual-compare-'))
  directories.push(root)
  const base = join(root, 'baseline')
  const cur = join(root, 'current')
  mkdirSync(base); mkdirSync(cur)
  if (baseline !== null) writeFileSync(join(base, 'view.png'), baseline)
  if (current !== null) writeFileSync(join(cur, 'view.png'), current)
  return { base, cur, out: join(root, 'diff') }
}
const run = (args: string[]) => spawnSync(process.execPath, [resolve(process.cwd(), 'scripts/visual-compare.mjs'), ...args], { encoding: 'utf8' })

describe('visual-compare CLI', () => {
  it('passes identical images and reports zero changed pixels', () => {
    const paths = fixture(png(4, 4, [20, 20, 20]), png(4, 4, [20, 20, 20]))
    const result = run(['--baseline', paths.base, '--current', paths.cur, '--out', paths.out])
    expect(result.status).toBe(0)
    const report = JSON.parse(readFileSync(join(paths.out, 'report.json'), 'utf8'))
    expect(report.results[0].changedPixels).toBe(0)
  })

  it('fails a real pixel change, writes a diff image and keeps the baseline', () => {
    const paths = fixture(png(4, 4, [20, 20, 20]), png(4, 4, [220, 20, 20]))
    const before = readFileSync(join(paths.base, 'view.png'))
    const result = run(['--baseline', paths.base, '--current', paths.cur, '--out', paths.out])
    expect(result.status).toBe(1)
    expect(result.stdout).toContain('0/1 passed')
    expect(existsSync(join(paths.out, 'view.diff.png'))).toBe(true)
    expect(readFileSync(join(paths.base, 'view.png')).equals(before)).toBe(true)
  })

  it('fails dimension changes and missing/corrupt inputs', () => {
    const dims = fixture(png(4, 4, [20, 20, 20]), png(5, 4, [20, 20, 20]))
    expect(run(['--baseline', dims.base, '--current', dims.cur, '--out', dims.out]).status).toBe(1)
    const missing = fixture(png(4, 4, [20, 20, 20]), null)
    expect(run(['--baseline', missing.base, '--current', missing.cur, '--out', missing.out]).status).toBe(1)
    const corrupt = fixture(png(4, 4, [20, 20, 20]), Buffer.from('not a png'))
    expect(run(['--baseline', corrupt.base, '--current', corrupt.cur, '--out', corrupt.out]).status).toBe(1)
  })

  it('requires a reason for approval and copies only with one', () => {
    const paths = fixture(png(4, 4, [20, 20, 20]), png(4, 4, [30, 30, 30]))
    const refused = run(['--baseline', paths.base, '--current', paths.cur, '--out', paths.out, '--approve'])
    expect(refused.status).toBe(2)
    const approved = run(['--baseline', paths.base, '--current', paths.cur, '--out', paths.out, '--approve', '--reason', 'intentional test approval'])
    expect(approved.status).toBe(0)
    expect(existsSync(join(paths.base, 'approval.json'))).toBe(true)
    expect(run(['--baseline', paths.base, '--current', paths.cur, '--out', paths.out]).status).toBe(0)
  })
})
