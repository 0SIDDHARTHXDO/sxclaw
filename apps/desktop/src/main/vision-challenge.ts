import { randomInt } from 'node:crypto'
import { nativeImage } from 'electron'

// A synthetic test card contains no desktop pixels or user data.
const digits = [
  '111101101101111', '010110010010111', '111001111100111', '111001111001111',
  '101101111001001', '111100111001111', '111100111101111', '111001001001001',
  '111101111101111', '111101111001111'
]

export function makeVisionChallenge(): { png: string; answer: string } {
  const answer = String(randomInt(1000, 10000))
  const scale = 12, width = 18 * scale, height = 7 * scale
  const bitmap = Buffer.alloc(width * height * 4, 255)
  for (let y = scale; y < height - scale; y++) {
    for (let x = scale; x < width - scale; x++) {
      const column = Math.floor(x / scale) - 1
      const index = Math.floor(column / 4)
      if (column % 4 >= 3 || index >= answer.length) continue
      const glyph = digits[Number(answer[index])]!
      if (glyph[(Math.floor(y / scale) - 1) * 3 + column % 4] === '1') bitmap.fill(24, (y * width + x) * 4, (y * width + x) * 4 + 3)
    }
  }
  return { answer, png: nativeImage.createFromBitmap(bitmap, {width,height}).toPNG().toString('base64') }
}
