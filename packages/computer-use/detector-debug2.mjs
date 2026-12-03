import { PNG } from 'pngjs'
import { IconDetector } from './src/detector.ts'

const png = new PNG({ width: 800, height: 600 })
for (let y = 0; y < 600; y++) for (let x = 0; x < 800; x++) { const i=(600*y+x)<<2; png.data[i]=30; png.data[i+1]=32; png.data[i+2]=40; png.data[i+3]=255 }
const buttons = [[40,40,160,48],[40,120,160,48],[40,200,160,48],[600,500,160,60]]
for (const [bx,by,bw,bh] of buttons) for (let y=by;y<by+bh;y++) for (let x=bx;x<bx+bw;x++){ const i=(600*y+x)<<2; png.data[i]=220; png.data[i+1]=225; png.data[i+2]=235; png.data[i+3]=255 }
const buffer = PNG.sync.write(png)

const detector = new IconDetector({ scoreThreshold: 0.1 })
const result = await detector.detect(buffer, 800, 600)
console.log('ok:', result.ok)
if (result.ok) {
  console.log('count:', result.detections.length)
  for (const d of result.detections.slice(0,6)) console.log(' ', JSON.stringify(d.rect), d.score)
} else console.log(result.code, result.message)
