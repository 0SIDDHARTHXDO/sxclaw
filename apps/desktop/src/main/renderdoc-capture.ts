import type {FileHandle} from 'node:fs/promises'

// RenderDoc FileHeader, BinaryThumbnail, CaptureMetaData and first BinarySectionHeader.
// https://github.com/baldurk/renderdoc/blob/v1.x/renderdoc/serialise/rdcfile.cpp
// Read bounded headers at fixed offsets. No GPU commands or plugins execute here.
export async function readCapture(handle:FileHandle, size:number){
  async function read(at:number,count:number){
    if(at<0 || count<1 || at+count>size)throw Error('Truncated capture')
    const b=Buffer.alloc(count)
    if((await handle.read(b,0,count,at)).bytesRead!==count)throw Error('Short read')
    return b
  }
  try{
    const header=await read(0,40)
    const version=header.readUInt32LE(8)
    if(header.readBigUInt64LE(0)!==0x434f4452n || version<256 || version>258)return
    const offset=header.readUInt32LE(12)
    const width=header.readUInt16LE(32),height=header.readUInt16LE(34),length=header.readUInt32LE(36)
    if(length>10*1024*1024 || offset<54+length || offset>12*1024*1024)return
    const meta=await read(40+length,13)
    const n=meta[12]!
    if(n<2 || 53+length+n+(version>=258?16:0)>offset)return
    const driver=await read(53+length,n)
    if(driver[n-1]!==0)return
    const api=driver.toString('latin1',0,n-1)
    if(!/^[\x20-\x7e]+$/.test(api))return
    const build=header.toString('latin1',16,32).split('\0')[0]!.replace(/[^\x20-\x7e]/g,'')
    const section=await read(offset,40)
    const packed=section.readBigUInt64LE(8)
    const original=section.readBigUInt64LE(16)
    const nameBytes=section.readUInt32LE(36)
    if(section.readUInt32LE(0)!==0 || section.readUInt32LE(4)!==1 ||
       nameBytes>4096 || packed===0n || original===0n ||
       packed+BigInt(offset+40+nameBytes)>BigInt(size))return
    return {api,build,version,width,height,packed:String(packed),original:String(original)}
  }catch{return}
}
