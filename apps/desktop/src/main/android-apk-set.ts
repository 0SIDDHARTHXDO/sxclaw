import {createReadStream} from 'node:fs'
import {appendFile,mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Unzip,UnzipInflate} from 'fflate'

const limit=1024*1024*1024

/** Expand a single-device set only. Archive names never become filesystem paths.
 * The caller owns the confirmation and the selected, trusted emulator. */
export async function withAndroidPackages<T>(paths:string[],check:()=>void,install:(files:string[])=>Promise<T>):Promise<T> {
  check()
  if(paths.every(p=>/\.apk$/iu.test(p))) return install(paths)
  if(paths.length!==1 || !/\.(?:apks|xapk)$/iu.test(paths[0]!)) throw Error('Choose one archive or a set of individual APKs.')
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-apks-'))
  try {
    let bytes=0, input=0, entries=0,complete=0
    const files:string[]=[]
    const seen=new Set<string>()
    const pending:{file:string;chunk:Buffer}[]=[]
    const unzip=new Unzip(entry=>{
      if(++entries>1024) throw Error('Too many archive entries. Select an APK instead.')
      if(/\.obb$/iu.test(entry.name)) throw Error('Expansion files require a store installation. Open the Play Store on this phone.')
      if(!/\.apk$/iu.test(entry.name)) return
      const name=entry.name.toLowerCase()
      if(files.length>=64 || seen.has(name) || name.split('/').some(part=>part==='.'||part==='..'||!/^[a-z0-9_+. -]+$/u.test(part)))
        throw Error('Unsafe, duplicate or excessive APK entries. Select the original APKs instead.')
      if(/^standalones\/|^instant\/|^system\//u.test(name)) throw Error('Multiple installation variants. Export a universal or device-specific APK set with bundletool.')
      seen.add(name)
      const file=join(dir,'part-'+files.length+'.apk')
      files.push(file)
      let size=0
      entry.ondata=(err,data,final)=>{
        if(err) throw err
        bytes+=data.length
        size+=data.length
        if(bytes>limit) throw Error('Unpacked APKs exceed 1 GiB. Select the individual files instead.')
        if(data.length) pending.push({file,chunk:Buffer.from(data)})
        if(final){
          if(!size) throw Error('The archive contains an empty APK.')
          complete++
        }
      }
      entry.start()
    })
    unzip.register(UnzipInflate)
    async function flush(){
      for(const item of pending) await appendFile(item.file,item.chunk,{mode:0o600})
      pending.length=0
    }
    for await(const chunk of createReadStream(paths[0]!,{highWaterMark:32768})){
      check()
      input+=chunk.length
      if(input>limit) throw Error('Archive exceeds 1 GiB. Select individual APKs.')
      unzip.push(chunk)
      await flush()
    }
    unzip.push(new Uint8Array(),true)
    await flush()
    if(!complete || complete!==files.length) throw Error('No complete APK set found. Choose a universal APK or a matching split set.')
    check()
    return await install(files)
  } finally {
    await rm(dir,{recursive:true,force:true,maxRetries:3})
  }
}
