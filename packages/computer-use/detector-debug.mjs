import { PNG } from 'pngjs'
import ort from 'onnxruntime-node'

const png = new PNG({ width: 800, height: 600 })
for (let y = 0; y < 600; y++) for (let x = 0; x < 800; x++) { const i=(600*y+x)<<2; png.data[i]=30; png.data[i+1]=32; png.data[i+2]=40; png.data[i+3]=255 }
const buttons = [[40,40,160,48],[40,120,160,48],[40,200,160,48],[600,500,160,60]]
for (const [bx,by,bw,bh] of buttons) for (let y=by;y<by+bh;y++) for (let x=bx;x<bx+bw;x++){ const i=(600*y+x)<<2; png.data[i]=220; png.data[i+1]=225; png.data[i+2]=235; png.data[i+3]=255 }

// letterbox 800x600 -> 640x640: scale = min(640/800, 640/600)=0.8; resized 640x480, padY=(640-480)/2=80
const S = 640, scale = 0.8, pw = 640, ph = 480, padX = 0, padY = 80
const data = new Float32Array(3*S*S)
for (let y=0;y<ph;y++) for (let x=0;x<pw;x++) {
  const srcX = Math.min(799, Math.floor(x/scale)), srcY = Math.min(599, Math.floor(y/scale))
  const si = (600*srcY+srcX)<<2
  const di = (y+padY)*S + x
  data[di]=png.data[si]/255; data[S*S+di]=png.data[si+1]/255; data[2*S*S+di]=png.data[si+2]/255
}
const session = await ort.InferenceSession.create('./assets/icon-detect/model.onnx', { executionProviders: ['cpu'] })
console.log('inputs:', session.inputNames, 'outputs:', session.outputNames)
const t = new ort.Tensor('float32', data, [1,3,S,S])
const out = await session.run({ [session.inputNames[0]]: t })
const o = out[session.outputNames[0]]
console.log('dims:', o.dims)
const d = o.data
// find top scores whatever the layout
const [d0,d1,d2] = o.dims
const top = []
for (let i=0;i<d2;i++){
  let best=0
  for (let c=4;c<d1;c++) best=Math.max(best, d[c*d2+i])
  top.push([best,i])
}
top.sort((a,b)=>b[0]-a[0])
console.log('top scores:', top.slice(0,8).map(t=>t[0].toFixed(4)))
