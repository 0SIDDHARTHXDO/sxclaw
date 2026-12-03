import { PNG } from 'pngjs'
import { IconDetector } from './src/detector.ts'

// Synthetic 800x600 screenshot: dark background, light "buttons"
const png = new PNG({ width: 800, height: 600 })
for (let y = 0; y < 600; y++) {
  for (let x = 0; x < 800; x++) {
    const idx = (600 * y + x) << 2
    png.data[idx] = 30; png.data[idx+1] = 32; png.data[idx+2] = 40; png.data[idx+3] = 255
  }
}
const buttons = [[40, 40, 160, 48], [40, 120, 160, 48], [40, 200, 160, 48], [600, 500, 160, 60]]
for (const [bx, by, bw, bh] of buttons) {
  for (let y = by; y < by + bh; y++) {
    for (let x = bx; x < bx + bw; x++) {
      const idx = (600 * y + x) << 2
      png.data[idx] = 220; png.data[idx+1] = 225; png.data[idx+2] = 235; png.data[idx+3] = 255
    }
  }
}
const buffer = PNG.sync.write(png)
const detector = new IconDetector()
const started = Date.now()
const result = await detector.detect(buffer, 800, 600)
console.log('total ms:', Date.now() - started)
if (result.ok) {
  console.log('detections:', result.detections.length, 'inference ms:', result.inferenceMs)
  for (const d of result.detections.slice(0, 8)) console.log(' rect', JSON.stringify(d.rect), 'score', d.score)
} else {
  console.log('DETECT FAILED:', result.code, result.message)
  process.exit(1)
}
