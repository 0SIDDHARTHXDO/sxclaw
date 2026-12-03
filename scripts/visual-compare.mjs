#!/usr/bin/env node
/**
 * Dependency-free perceptual visual comparison for SXCLAW's deterministic
 * screenshots. It decodes the 8-bit RGB/RGBA PNGs captured by Electron,
 * compares pixels with a channel tolerance, writes inspectable diff images and
 * refuses dimension changes. A baseline is only replaced with explicit
 * `--approve --reason "..."`; a plain run never overwrites it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(name)
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback
}
const baseline = option('--baseline', 'docs/visual-baseline/session-q/baseline')
const current = option('--current', 'docs/visual-baseline/session-q/current')
const output = option('--out', 'docs/visual-baseline/session-q/diff')
const tolerance = Number(option('--tolerance', '0.01'))
const channelTolerance = Number(option('--channel-tolerance', '12'))
const approve = args.includes('--approve')
const reason = option('--reason', '')

if (!existsSync(baseline) || !existsSync(current)) {
  console.error(`visual-compare: missing baseline (${baseline}) or current (${current})`)
  process.exit(2)
}

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()
const crc32 = (buffer) => {
  let c = 0xffffffff
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const decodePng = (path) => {
  const buffer = readFileSync(path)
  if (buffer.length > 64 * 1024 * 1024) throw new Error(`PNG exceeds 64 MB: ${path}`)
  if (!buffer.subarray(0, 8).equals(signature)) throw new Error(`not a PNG: ${path}`)
  let offset = 8
  let width = 0
  let height = 0
  let colorType = 0
  let bitDepth = 0
  let interlace = 0
  const idat = []
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.toString('ascii', offset + 4, offset + 8)
    const data = buffer.subarray(offset + 8, offset + 8 + length)
    offset += 12 + length
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      bitDepth = data[8]
      colorType = data[9]
      if (data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw new Error(`unsupported PNG: ${path}`)
      interlace = data[12]
    } else if (type === 'IDAT') {
      idat.push(data)
    } else if (type === 'IEND') break
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6) || interlace !== 0 || width === 0 || height === 0) {
    throw new Error(`unsupported PNG (bit=${bitDepth}, color=${colorType}, interlace=${interlace}): ${path}`)
  }
  if (width * height > 40_000_000) throw new Error(`PNG exceeds the 40 MP pixel bound: ${path}`)
  const channels = colorType === 6 ? 4 : 3
  const bytesPerRow = width * channels
  const raw = inflateSync(Buffer.concat(idat))
  const rgba = new Uint8Array(width * height * 4)
  let previous = new Uint8Array(bytesPerRow)
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (bytesPerRow + 1)
    const filter = raw[rowStart]
    const source = raw.subarray(rowStart + 1, rowStart + 1 + bytesPerRow)
    const row = new Uint8Array(bytesPerRow)
    for (let x = 0; x < bytesPerRow; x += 1) {
      const a = x >= channels ? row[x - channels] : 0
      const b = previous[x]
      const c = x >= channels ? previous[x - channels] : 0
      let predictor = 0
      if (filter === 1) predictor = a
      else if (filter === 2) predictor = b
      else if (filter === 3) predictor = Math.floor((a + b) / 2)
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        predictor = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      } else if (filter !== 0) throw new Error(`unsupported PNG filter ${filter}: ${path}`)
      row[x] = (source[x] + predictor) & 0xff
    }
    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4
      rgba[target] = row[x * channels]
      rgba[target + 1] = row[x * channels + 1]
      rgba[target + 2] = row[x * channels + 2]
      rgba[target + 3] = channels === 4 ? row[x * channels + 3] : 255
    }
    previous = row
  }
  return { width, height, rgba }
}

const chunk = (type, data) => {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const typeBuffer = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0)
  return Buffer.concat([length, typeBuffer, data, crc])
}
const encodePng = (width, height, rgba) => {
  const rows = []
  for (let y = 0; y < height; y += 1) {
    rows.push(Buffer.from([0]), Buffer.from(rgba.subarray(y * width * 4, (y + 1) * width * 4)))
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

mkdirSync(output, { recursive: true })
const pngNames = (directory) => readdirSync(directory).filter((name) => name.endsWith('.png') && !name.endsWith('.diff.png')).sort()
const readManifest = (directory) => {
  const path = join(directory, 'manifest.json')
  if (!existsSync(path)) return { captured: [] }
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return { captured: [] } }
}
const baselineManifest = readManifest(baseline)
const currentManifest = readManifest(current)
const baselineByName = new Map((baselineManifest.captured ?? []).map((entry) => [entry.file, entry]))
const currentByName = new Map((currentManifest.captured ?? []).map((entry) => [entry.file, entry]))
const names = [...new Set([...pngNames(baseline), ...pngNames(current)])].sort()
const results = []
let failed = 0
for (const name of names) {
  const baseEntry = baselineByName.get(name)
  const currentEntry = currentByName.get(name)
  if (baseEntry === undefined || currentEntry === undefined) {
    const baseExists = existsSync(join(baseline, name))
    const currentExists = existsSync(join(current, name))
    if (!baseExists || !currentExists) {
      results.push({ file: name, status: baseExists ? 'missing-current' : 'new-view', baseline: baseExists, current: currentExists })
      failed += 1
      continue
    }
  }
  try {
    const base = decodePng(join(baseline, name))
    const next = decodePng(join(current, name))
    if (base.width !== next.width || base.height !== next.height) {
      results.push({ file: name, status: 'dimension-mismatch', baseline: [base.width, base.height], current: [next.width, next.height] })
      failed += 1
      continue
    }
    let changed = 0
    let totalDelta = 0
    let maxDelta = 0
    let minX = base.width
    let minY = base.height
    let maxX = -1
    let maxY = -1
    const diff = new Uint8Array(base.width * base.height * 4)
    for (let index = 0; index < base.rgba.length; index += 4) {
      const dr = Math.abs(base.rgba[index] - next.rgba[index])
      const dg = Math.abs(base.rgba[index + 1] - next.rgba[index + 1])
      const db = Math.abs(base.rgba[index + 2] - next.rgba[index + 2])
      const da = Math.abs(base.rgba[index + 3] - next.rgba[index + 3])
      const delta = Math.max(dr, dg, db, da)
      totalDelta += dr + dg + db
      maxDelta = Math.max(maxDelta, delta)
      const pixel = index / 4
      const x = pixel % base.width
      const y = Math.floor(pixel / base.width)
      if (delta > channelTolerance) {
        changed += 1
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
        diff[index] = 255
        diff[index + 1] = 32
        diff[index + 2] = 32
        diff[index + 3] = 255
      } else {
        const grey = Math.round((base.rgba[index] * 0.299 + base.rgba[index + 1] * 0.587 + base.rgba[index + 2] * 0.114) * 0.35)
        diff[index] = grey
        diff[index + 1] = grey
        diff[index + 2] = grey
        diff[index + 3] = 255
      }
    }
    const ratio = changed / (base.width * base.height)
    const pass = ratio <= tolerance
    if (!pass) failed += 1
    const diffName = name.replace(/\.png$/u, '.diff.png')
    writeFileSync(join(output, diffName), encodePng(base.width, base.height, diff))
    results.push({
      file: name,
      status: pass ? 'pass' : 'fail',
      width: base.width,
      height: base.height,
      changedPixels: changed,
      changedRatio: Number(ratio.toFixed(6)),
      maxChannelDelta: maxDelta,
      meanChannelDelta: Number((totalDelta / (base.width * base.height * 3)).toFixed(3)),
      bounds: changed === 0 ? null : { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 },
      diff: diffName,
      baselineSha256: baseEntry?.sha256 ?? null,
      currentSha256: currentEntry?.sha256 ?? null
    })
  } catch (error) {
    results.push({ file: name, status: 'error', error: error instanceof Error ? error.message : String(error) })
    failed += 1
  }
}
const report = {
  tool: 'scripts/visual-compare.mjs',
  baseline,
  current,
  tolerance,
  channelTolerance,
  approved: approve,
  reason: reason.length > 0 ? reason : null,
  failed,
  total: results.length,
  results
}
writeFileSync(join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8')

if (approve) {
  if (reason.trim().length === 0) {
    console.error('visual-compare: --approve requires --reason "why the baseline changed"')
    process.exit(2)
  }
  for (const name of pngNames(current)) {
    copyFileSync(join(current, name), join(baseline, name))
  }
  const currentManifestPath = join(current, 'manifest.json')
  if (existsSync(currentManifestPath)) copyFileSync(currentManifestPath, join(baseline, 'manifest.json'))
  writeFileSync(join(baseline, 'approval.json'), `${JSON.stringify({
    approvedAt: new Date().toISOString(),
    reason,
    previousBaseline: baseline,
    approvedFrom: current,
    results
  }, null, 2)}\n`, 'utf8')
  console.log(`visual-compare: approved ${pngNames(current).length} image(s) into ${baseline}`)
  process.exit(0)
}

console.log(`visual-compare: ${results.length - failed}/${results.length} passed (tolerance ${tolerance})`)
for (const result of results.filter((entry) => entry.status !== 'pass')) {
  console.log(`  ${result.status}: ${result.file}${result.changedRatio === undefined ? '' : ` (${(result.changedRatio * 100).toFixed(3)}%)`}`)
}
process.exit(failed === 0 ? 0 : 1)
