import { mkdtemp, open, readFile, rm, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readCapture } from './renderdoc-capture'

export function exportDriver(xml:string) {
  if(!/^(?:\uFEFF)?\s*(?:<\?xml[^>]*>\s*)?<rdc>\s*<header>/u.test(xml) ||
     /<!DOCTYPE|<!ENTITY|[\u0000]/iu.test(xml)) throw Error('Choose a RenderDoc XML export with its companion ZIP.')
  const driver=/<driver id="\d+">(D3D11|D3D12|Vulkan|OpenGL|OpenGLES)<\/driver>/u.exec(xml.slice(0,4096))
  if(!driver) throw Error('Unsupported RenderDoc export driver.')
  return driver[1]!
}

// Work only with a private copy. The workspace never receives generated files.
export async function replayExport(tool:string,source:string,verify:()=>Promise<void>,
  replay:(path:string)=>Promise<void>, signal:AbortSignal) {
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-rdc-'))
  try {
    const xml=join(dir,'frame.zip.xml'),rdc=join(dir,'frame.rdc')
    await copyFile(source,xml)
    await copyFile(source.slice(0,-4),join(dir,'frame.zip'))
    await verify()
    const driver=exportDriver(await readFile(xml,'utf8'))
    await promisify(execFile)(tool,['convert','-f',xml,'-o',rdc,'-i','zip.xml','-c','rdc'],
      {cwd:dirname(tool),timeout:60000,windowsHide:true,signal,maxBuffer:128*1024})
    const handle=await open(rdc,'r')
    try {
      const capture=await readCapture(handle,(await handle.stat()).size)
      if(capture?.api!==driver)throw Error('Converted frame did not match the RenderDoc export.')
    }finally{await handle.close()}
    await verify()
    await replay(rdc)
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}
