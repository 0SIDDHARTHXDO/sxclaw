/**
 * AH — build the SXCLAW Windows application icon from the user-supplied logo.
 *
 * build/icon-source.png (user's "SX monogram with violet swoosh") is squared,
 * resampled to every standard Windows icon size and written as a single
 * multi-image build/icon.ico: BMP entries for 16–64 px (maximum shell
 * compatibility) and PNG entries for 128/256 px. build/icon.png is regenerated
 * at 512 px for tooling that wants a raster PNG. Everything is verified by
 * re-parsing the .ico, and a receipt with hashes is written to the AH evidence
 * directory. No network, no new dependencies — pngjs is already in the tree.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { PNG } from 'pngjs'

const root = process.cwd()
const sourcePath = path.join(root, 'build/icon-source.png')
const icoPath = path.join(root, 'build/icon.ico')
const pngPath = path.join(root, 'build/icon.png')
const receiptPath = path.join(root, 'docs/implementation/session-ah-titan-evidence/icon-receipt.json')
const evidenceDir = path.dirname(receiptPath)
fs.mkdirSync(evidenceDir, { recursive: true })

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex')
const source = PNG.sync.read(fs.readFileSync(sourcePath))

// Center-square crop, then box-filter resample (area average) — smooth results
// at every icon size without adding a dependency.
const squareSize = Math.min(source.width, source.height)
const cropX = Math.floor((source.width - squareSize) / 2)
const cropY = Math.floor((source.height - squareSize) / 2)
const square = new PNG({ width: squareSize, height: squareSize })
for (let y = 0; y < squareSize; y += 1) {
  const from = ((cropY + y) * source.width + cropX) * 4
  square.data.set(source.data.subarray(from, from + squareSize * 4), y * squareSize * 4)
}

function resize(target) {
  const out = new PNG({ width: target, height: target })
  const scale = squareSize / target
  for (let y = 0; y < target; y += 1) {
    const y0 = Math.floor(y * scale)
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * scale))
    for (let x = 0; x < target; x += 1) {
      const x0 = Math.floor(x * scale)
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * scale))
      let r = 0; let g = 0; let b = 0; let aSum = 0; let pixels = 0
      for (let sy = y0; sy < y1 && sy < squareSize; sy += 1) {
        for (let sx = x0; sx < x1 && sx < squareSize; sx += 1) {
          const i = (sy * squareSize + sx) * 4
          const alpha = square.data[i + 3]
          r += square.data[i] * alpha
          g += square.data[i + 1] * alpha
          b += square.data[i + 2] * alpha
          aSum += alpha
          pixels += 1
        }
      }
      const o = (y * target + x) * 4
      if (pixels === 0 || aSum === 0) {
        out.data[o + 3] = 0
      } else {
        out.data[o] = Math.min(255, Math.round(r / aSum))
        out.data[o + 1] = Math.min(255, Math.round(g / aSum))
        out.data[o + 2] = Math.min(255, Math.round(b / aSum))
        out.data[o + 3] = Math.round(aSum / pixels)
      }
    }
  }
  return out
}

// BMP icon entry: 40-byte BITMAPINFOHEADER (height doubled), 32bpp bottom-up
// BGRA XOR data, then the AND mask (fully transparent — alpha carries opacity).
function bmpEntry(png) {
  const size = png.width
  const rowMask = Math.ceil(size / 32) * 4
  const header = Buffer.alloc(40)
  header.writeUInt32LE(40, 0)
  header.writeInt32LE(size, 4)
  header.writeInt32LE(size * 2, 8)
  header.writeUInt16LE(1, 12)
  header.writeUInt16LE(32, 14)
  header.writeUInt32LE(0, 16)
  header.writeUInt32LE(size * 4 * size + rowMask * size, 20)
  const pixels = Buffer.alloc(size * size * 4)
  for (let y = 0; y < size; y += 1) {
    const src = ((size - 1 - y) * size) * 4
    for (let x = 0; x < size; x += 1) {
      const i = src + x * 4
      const o = (y * size + x) * 4
      pixels[o] = png.data[i + 2]
      pixels[o + 1] = png.data[i + 1]
      pixels[o + 2] = png.data[i]
      pixels[o + 3] = png.data[i + 3]
    }
  }
  return Buffer.concat([header, pixels, Buffer.alloc(rowMask * size)])
}

const pngEntry = png => PNG.sync.write(png)

const sizes = [256, 128, 64, 48, 32, 24, 16]
const rendered = new Map(sizes.map(size => [size, resize(size)]))

const entries = sizes.map(size => ({
  size,
  data: size >= 128 ? pngEntry(rendered.get(size)) : bmpEntry(rendered.get(size)),
  png: size >= 128
}))
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(entries.length, 4)
const directory = Buffer.alloc(16 * entries.length)
let offset = header.length + directory.length
entries.forEach((entry, index) => {
  const base = index * 16
  directory.writeUInt8(entry.size === 256 ? 0 : entry.size, base)
  directory.writeUInt8(entry.size === 256 ? 0 : entry.size, base + 1)
  directory.writeUInt8(0, base + 2)
  directory.writeUInt8(0, base + 3)
  directory.writeUInt16LE(1, base + 4)
  directory.writeUInt16LE(32, base + 6)
  directory.writeUInt32LE(entry.data.length, base + 8)
  directory.writeUInt32LE(offset, base + 12)
  offset += entry.data.length
})
const ico = Buffer.concat([header, directory, ...entries.map(e => e.data)])
fs.writeFileSync(icoPath, ico)

const appPng = PNG.sync.write(rendered.get(512) ?? resize(512))
fs.writeFileSync(pngPath, appPng)

// Verify by re-parsing the written .ico.
const verify = (() => {
  const buffer = fs.readFileSync(icoPath)
  if (buffer.readUInt16LE(0) !== 0 || buffer.readUInt16LE(2) !== 1) throw new Error('ICO signature invalid')
  const count = buffer.readUInt16LE(4)
  const found = []
  for (let index = 0; index < count; index += 1) {
    const base = 6 + index * 16
    const width = buffer.readUInt8(base) || 256
    const height = buffer.readUInt8(base + 1) || 256
    const length = buffer.readUInt32LE(base + 8)
    const start = buffer.readUInt32LE(base + 12)
    const data = buffer.subarray(start, start + length)
    if (data.readUInt32LE(0) === 0x20505447 || data.readUInt32LE(0) === 0x474e5089) {
      PNG.sync.read(Buffer.from(data))
    } else {
      if (data.readUInt32LE(0) !== 40) throw new Error(`Bad BMP header for ${width}`)
      if (data.readInt32LE(4) !== width || data.readInt32LE(8) !== height * 2) throw new Error(`Bad BMP size for ${width}`)
      if (data.readUInt16LE(14) !== 32) throw new Error(`Bad BMP depth for ${width}`)
    }
    found.push({ width, height, bytes: length })
  }
  return { count, found }
})()

if (verify.count !== sizes.length || verify.found.map(f => f.width).join(',') !== sizes.join(',')) {
  throw new Error('ICO verification failed: ' + JSON.stringify(verify))
}

const receipt = {
  recordedAt: new Date().toISOString(),
  source: { path: 'build/icon-source.png', width: source.width, height: source.height, sha256: sha256(fs.readFileSync(sourcePath)) },
  outputs: {
    'build/icon.ico': { bytes: ico.length, sha256: sha256(ico), entries: verify.found },
    'build/icon.png': { bytes: appPng.length, sha256: sha256(appPng), size: 512 }
  },
  method: 'pngjs box-filter resample; BMP entries 16-64, PNG entries 128/256; re-parsed and verified'
}
fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx' })
console.log(JSON.stringify(receipt.outputs, null, 2))
