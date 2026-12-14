import { Unzip, UnzipInflate } from 'fflate'
import { spawnToolBinary } from './android-process'

// The legacy framework runner scans the target APK on Android's main thread.
// Read class definitions from the *test* package only. Never execute DEX on
// the host, extract paths to disk or fall back to a partial class list.
const bases = new Set(['junit.framework.TestCase', 'android.test.AndroidTestCase',
  'android.test.InstrumentationTestCase', 'android.test.ActivityInstrumentationTestCase',
  'android.test.ActivityInstrumentationTestCase2','android.test.ActivityUnitTestCase',
  'android.test.ApplicationTestCase','android.test.ProviderTestCase2','android.test.ServiceTestCase'])
type Definition = { parent:string, flags:number }

function definitions(dex:Buffer, all:Map<string,Definition>) {
  if (!/^dex\n0(?:3[5-9]|40)\x00$/.test(dex.toString('latin1',0,8)) ||
      dex.readUInt32LE(32)!==dex.length || dex.readUInt32LE(36)!==112 ||
      dex.readUInt32LE(40)!==0x12345678) throw Error('Unsupported DEX')
  const table=(header:number,stride:number)=>{
    const count=dex.readUInt32LE(header), start=dex.readUInt32LE(header+4)
    if (start+count*stride>dex.length) throw Error('Invalid DEX table')
    return (index:number)=>{
      if(index>=count) throw Error('Invalid DEX index')
      return start+index*stride
    }
  }
  const strings=table(56,4),types=table(64,4),classes=table(96,32)
  function name(type:number){
    let offset=dex.readUInt32LE(strings(dex.readUInt32LE(types(type))))
    const start=offset
    while(dex.readUInt8(offset++)&128) if(offset-start>=5) throw Error('Invalid DEX length')
    const end=dex.subarray(offset,offset+258).indexOf(0)
    if(end<0) throw Error('Long DEX descriptor')
    const descriptor=dex.toString('latin1',offset,offset+end)
    if(!/^L[^;]+;$/.test(descriptor)) throw Error('Invalid DEX descriptor')
    return descriptor.slice(1,-1).replaceAll('/','.')
  }
  const count=dex.readUInt32LE(96)
  if(count+all.size>25000) throw Error('Too many classes')
  for(let i=0;i<count;i++){
    const at=classes(i),key=name(dex.readUInt32LE(at)),parent=dex.readUInt32LE(at+8)
    if(all.has(key))throw Error('Duplicate class')
    all.set(key,{parent:parent===0xffffffff?'':name(parent),flags:dex.readUInt32LE(at+4)})
  }
}

export function legacyClasses(apk:Buffer):string[] {
  try {
    const all=new Map<string,Definition>()
    let left=32*1024*1024,entries=0,expected=0,complete=0
    const reader=new Unzip(file=>{
      if(++entries>15000)throw Error('Too many entries')
      if(!/^classes(?:[2-9]|[1-9]\d+)?\.dex$/.test(file.name))return
      if(++expected>16)throw Error('Too many dex files')
      const parts:Uint8Array[]=[]
      file.ondata=(error,chunk,final)=>{
        if(error || (left-=chunk.length)<0)throw Error('Invalid or oversized DEX')
        parts.push(chunk)
        if(final){definitions(Buffer.concat(parts),all);complete++}
      }
      file.start()
    })
    reader.register(UnzipInflate)
    for(let i=0;i<apk.length;i+=16384)reader.push(apk.subarray(i,i+16384),i+16384>=apk.length)
    if(!complete || expected!==complete)return []
    const tests:string[]=[]
    for(const [key,info] of all){
      if(!(info.flags&1) || (info.flags&0x600))continue
      let next=info.parent
      for(let d=0;next && !bases.has(next) && all.has(next);d++){
        if(d>64)return []
        next=all.get(next)!.parent
      }
      if(!bases.has(next)){
        if(/Test(?:Case|Suite)?$/.test(key) && !bases.has(key))return []
        continue
      }
      if(!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$/.test(key) || key.length>255)return []
      tests.push(key)
    }
    return tests.join(',').length<=3500 ? tests.sort() : []
  }catch{return []}
}

export async function discoverLegacyTests(adb:string,serial:string,pkg:string,listing:string){
  const match=/^package:(\/data\/app\/[a-zA-Z0-9_~=+.-]+(?:\/[a-zA-Z0-9_~=+.-]+)?\/base\.apk)$/.exec(listing.trim())
  const path=match?.[1]
  if(!path || !path.split('/').at(-2)?.startsWith(pkg+'.test-'))return []
  const capture=await spawnToolBinary(adb,['-s',serial,'exec-out','cat',path],20000,24*1024*1024)
  return capture.exitCode===0 && !capture.truncated ? legacyClasses(capture.bytes) : []
}
