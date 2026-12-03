/**
 * Generate a real, branded app icon with no image libraries — just node:zlib.
 *
 * WHY THIS EXISTS. electron-builder needs build/icon.ico, and a testing build
 * should not ship the stock Electron diamond. This draws a 256x256 SXCLAW mark
 * (dark gradient field + a bright "SX" glyph block) directly as pixels, encodes
 * it as PNG, and wraps that PNG in an ICO container (Vista+ PNG-in-ICO, which
 * electron-builder accepts). It also emits build/icon.png for Linux.
 *
 * It is deliberately plain and legible rather than fancy — a solid, on-brand
 * placeholder you can later replace with a designed .ico of the same name.
 */

import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = resolve(here, '..', 'build')
mkdirSync(buildDir, { recursive: true })

const SIZE = 256

// 5x7 pixel font for the two letters we need. 1 = ink.
const GLYPHS = {
  S: [
    '01110',
    '10001',
    '10000',
    '01110',
    '00001',
    '10001',
    '01110'
  ],
  X: [
    '10001',
    '10001',
    '01010',
    '00100',
    '01010',
    '10001',
    '10001'
  ]
}

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t)
}

/** RGBA for the background: a diagonal gradient from deep navy to violet. */
function background(x, y) {
  const t = (x + y) / (2 * (SIZE - 1))
  return [lerp(11, 76, t), lerp(15, 40, t), lerp(26, 120, t), 255]
}

// Render the two letters centered, scaled up from the 5x7 cells.
const scale = 22
const gap = 6
const letters = ['S', 'X']
const glyphWidth = 5 * scale
const totalWidth = letters.length * glyphWidth + (letters.length - 1) * gap * scale / scale
const startX = Math.round((SIZE - (letters.length * glyphWidth + (letters.length - 1) * gap)) / 2)
const startY = Math.round((SIZE - 7 * scale) / 2)

function inkAt(px, py) {
  let cursorX = startX
  for (const letter of letters) {
    const rows = GLYPHS[letter]
    const relX = px - cursorX
    const relY = py - startY
    if (relX >= 0 && relX < glyphWidth && relY >= 0 && relY < 7 * scale) {
      const cellX = Math.floor(relX / scale)
      const cellY = Math.floor(relY / scale)
      if (rows[cellY] && rows[cellY][cellX] === '1') return true
    }
    cursorX += glyphWidth + gap
  }
  return false
}

// Build the raw RGBA raster with a PNG filter byte (0) per row.
const raw = Buffer.alloc(SIZE * (1 + SIZE * 4))
for (let y = 0; y < SIZE; y += 1) {
  const rowStart = y * (1 + SIZE * 4)
  raw[rowStart] = 0 // filter: none
  for (let x = 0; x < SIZE; x += 1) {
    const off = rowStart + 1 + x * 4
    if (inkAt(x, y)) {
      // Bright glyph with a faint inner variation so it does not look flat.
      raw[off] = 236
      raw[off + 1] = 240
      raw[off + 2] = 255
      raw[off + 3] = 255
    } else {
      const [r, g, b, a] = background(x, y)
      raw[off] = r
      raw[off + 1] = g
      raw[off + 2] = b
      raw[off + 3] = a
    }
  }
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body) >>> 0, 0)
  return Buffer.concat([len, body, crc])
}

// CRC-32 (PNG polynomial), table built once.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8 // bit depth
ihdr[9] = 6 // color type RGBA
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0
const idat = deflateSync(raw)
const png = Buffer.concat([
  signature,
  chunk('IHDR', ihdr),
  chunk('IDAT', idat),
  chunk('IEND', Buffer.alloc(0))
])

writeFileSync(resolve(buildDir, 'icon.png'), png)

// Wrap the PNG in an ICO container (single 256x256 PNG entry).
const icoHeader = Buffer.alloc(6)
icoHeader.writeUInt16LE(0, 0) // reserved
icoHeader.writeUInt16LE(1, 2) // type: icon
icoHeader.writeUInt16LE(1, 4) // count
const entry = Buffer.alloc(16)
entry[0] = 0 // width 256 -> 0
entry[1] = 0 // height 256 -> 0
entry[2] = 0 // palette
entry[3] = 0 // reserved
entry.writeUInt16LE(1, 4) // planes
entry.writeUInt16LE(32, 6) // bpp
entry.writeUInt32LE(png.length, 8) // size
entry.writeUInt32LE(6 + 16, 12) // offset
const ico = Buffer.concat([icoHeader, entry, png])
writeFileSync(resolve(buildDir, 'icon.ico'), ico)

console.log(`Wrote build/icon.ico (${ico.length} bytes) and build/icon.png (${png.length} bytes) — 256x256 SXCLAW mark.`)
