import {it,expect} from 'vitest'
import type {FileHandle} from 'node:fs/promises'
import {readCapture} from './renderdoc-capture'
import {codeFileInspectionSchema} from '@openassist/shared-contracts'

function sample(){
  const b=Buffer.alloc(180)
  b.write('RDOC');b.writeUInt32LE(258,8);b.writeUInt32LE(76,12);b.write('v1.40',16)
  b[52]=7;b.write('Vulkan',53)
  b.writeUInt32LE(1,80);b.writeBigUInt64LE(64n,84);b.writeBigUInt64LE(128n,92)
  return b
}
const inspect=(src:Buffer)=>readCapture({read:async(dst:Buffer,start:number,length:number,pos:number)=>(
  {bytesRead:src.copy(dst,start,pos,pos+length)}
)} as unknown as FileHandle,src.length)

it('reads the frame header and carries metadata through binary previews',async()=>{
  const gpuCapture=await inspect(sample())
  expect(gpuCapture).toMatchObject({api:'Vulkan',build:'v1.40',packed:'64',original:'128'})
  expect(codeFileInspectionSchema.safeParse({gpuCapture,format:'binary',sample:'',size:180,modifiedAt:1}).success).toBe(true)
})
it('handles truncated and oversized capture fields without executing or decompressing them',async()=>{
  for(const n of [0,39,52,59,113,179])expect(await inspect(sample().subarray(0,n))).toBeUndefined()
  for(const offset of [0,8,12,36,52,59,76,80,84,112]){
    const b=sample()
    b.writeUInt32LE(0xffffffff,offset)
    expect(await inspect(b)).toBeUndefined()
  }
})