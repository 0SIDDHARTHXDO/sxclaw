import {describe,it,expect} from 'vitest'
import {compareRGBA} from './PixelDiff'

describe('Compose pixel comparisons',()=>{
  it('measures visible color, alpha, bounds and threshold without modifying the input',()=>{
    const a=new Uint8ClampedArray([10,0,0,255, 0,0,42,0, 0,0,0,255, 0,0,0,255])
    const b=new Uint8ClampedArray([11,0,0,255, 42,0,0,0, 0,0,0,255, 0,0,0,205])
    const before=a.slice()
    expect(compareRGBA(a,b,2,2,0)).toMatchObject({count:2,peak:50,bounds:{left:0,top:0,right:1,bottom:1}})
    expect(compareRGBA(a,b,2,2,1)).toMatchObject({count:1,bounds:{left:1,top:1,right:1,bottom:1}})
    expect(compareRGBA(a,b,2,2,50)).toMatchObject({count:0,bounds:null})
    expect(a).toEqual(before)
  })
  it('rejects invalid sizes and thresholds',()=>{
    const pixels=new Uint8ClampedArray(4)
    for(const value of [NaN,-1,256,0.5])expect(()=>compareRGBA(pixels,pixels,1,1,value)).toThrow()
    expect(()=>compareRGBA(pixels,pixels,1,2,0)).toThrow()
    expect(()=>compareRGBA(pixels,pixels,4096,4096,0)).toThrow()
  })
})
