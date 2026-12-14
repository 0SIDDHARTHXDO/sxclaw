import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFile,lstat,mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile,open} from 'node:fs/promises'
import {homedir,tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'

const pinned='c41bdb9ffd3c5f6e17d2382c1012d73703e035e3f1100245fdd4e08c8dc6eb5b'
export async function cecilLibrary(shipped?:string){
  const file=join(process.env.NUGET_PACKAGES||join(homedir(),'.nuget','packages'),'mono.cecil','0.11.6','lib','net40','Mono.Cecil.dll')
  const data=shipped?Buffer.from(shipped,'base64'):await readFile(file).catch(()=>null)
  if(!data || createHash('sha256').update(data).digest('hex')!==pinned)
    throw Error('Restore Mono.Cecil 0.11.6 from NuGet in a separate tools project. The LLDB JIT debugger requires its verified .NET Framework assembly.')
  return data
}

// Use runtime assets of project references only. Do not rewrite arbitrary
// DLLs found on disk, NuGet packages, runtime assets or native binaries.
export function projectModules(manifest:unknown,app:string){
  const data=manifest as {runtimeTarget?:{name?:string};targets?:Record<string,Record<string,{runtime?:Record<string,unknown>}>>;libraries?:Record<string,{type?:string}>}
  const target=data?.runtimeTarget?.name
  const entries=target && data.targets?.[target]
  const names=new Set<string>()
  if(entries)for(const [id,lib] of Object.entries(entries)){
    if(data.libraries?.[id]?.type!=='project')continue
    for(const file of Object.keys(lib?.runtime??{})){
      if(/^[A-Za-z0-9_][A-Za-z0-9. _-]{0,180}\.dll$/iu.test(file)&&file.toLowerCase()!==app.toLowerCase())names.add(file)
    }
  }
  return [...names].slice(0,64)
}

type ManagedFrame={id:number;name:string;sourcePath:string;line:number;column:number}
type Point={line:number;condition?:string|null;logMessage?:string|null}
type Group={path:string;items:readonly Point[]}
const key=(path:string,line:number)=>resolve(path).toLowerCase()+'|'+line
export async function prepareJit(program:string,groups:Group[],assertOwned:()=>void,workspace=dirname(program)){
  if(process.platform!=='win32'||process.arch!=='x64'||!program.toLowerCase().endsWith('.dll'))
    throw Error('LLDB JIT mode requires a Windows x64 .NET application.')
  const bundle=fileURLToPath(new URL('./mixed-debug/reader.json',import.meta.url))
  const assets:Record<string,string>=JSON.parse(await readFile(bundle,'utf8').catch(()=>'{}'))
  const library=await cecilLibrary(assets['Mono.Cecil.dll'])
  const points=new Map<string,{sourcePath:string;line:number;filter:string}>()
  for(const g of groups.filter(g=>/\.cs$/i.test(g.path))){
    if(/[\r\n|]/.test(g.path))throw Error('Invalid managed source path.')
    for(const item of g.items){
      if(item.logMessage)throw Error('C# logpoints require a different debugger. Choose a line or comparison breakpoint.')
      let filter=''
      if(item.condition){
        const match=/^([A-Za-z_]\w{0,119})\s*(==|!=|<=|>=|<|>)\s*(-?\d{1,19})$/u.exec(item.condition.trim())
        if(!match||BigInt(match[3]!)<-(1n<<63n)||BigInt(match[3]!)>=(1n<<63n))
          throw Error('Choose a plain line breakpoint or compare a signed integer local with a number, e.g. count >= 20.')
        filter=match.slice(1).join('|')
      }
      points.set(key(g.path,item.line),{sourcePath:g.path,line:item.line,filter})
    }
  }
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-jit-'))
  // Stop, disconnect and adapter-close can race during a fast app shutdown.
  let removing:Promise<void>|undefined
  const cleanup=()=>removing??=rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:200})
    .catch(()=>{removing=undefined})
  try{
    const reader=join(dir,'reader')
    if(assets['StackReader.dll']){
      await mkdir(reader)
      for(const [file,bytes] of Object.entries(assets)){
        if(!/^(?:Microsoft\.[A-Za-z.]+\.dll|StackReader\.(?:dll|runtimeconfig\.json|deps\.json))$/u.test(file))continue
        await writeFile(join(reader,file),Buffer.from(bytes,'base64'),{flag:'wx'})
      }
    }
    const target=join(dir,'app')
    const exe=join(target,basename(program).replace(/\.dll$/i,'.exe'))
    const source=dirname(program)
    if((await realpath(source)).toLowerCase()!==resolve(source).toLowerCase())throw Error('Choose local build output without links.')
    let count=0,size=0
    async function copy(from:string,to:string,depth:number){
      assertOwned()
      if(depth>20)throw Error('Build output has too many nested directories.')
      await mkdir(to)
      for(const name of await readdir(from)){
        const path=join(from,name), dest=join(to,name)
        const stat=await lstat(path)
        if(stat.isSymbolicLink() || ++count>20000 || (size+=stat.size)>2*1024**3)
          throw Error('Use a local build folder without links, up to 2 GiB and 20,000 entries.')
        if(stat.isDirectory())await copy(path,dest,depth+1)
        else if(stat.isFile() && path.toLowerCase()!==program.toLowerCase() &&
          path.toLowerCase()!==program.replace(/\.dll$/i,'.pdb').toLowerCase())await copyFile(path,dest)
      }
    }
    await copy(source,target,0)
    if(!(await lstat(exe).catch(()=>null))?.isFile())throw Error('Build with UseAppHost enabled for Windows x64.')
    const deps=join(target,basename(program).replace(/\.dll$/i,'.deps.json'))
    const candidates:string[]=[]
    if(points.size && (await lstat(deps).catch(()=>null))?.isFile()){
      if((await lstat(deps)).size>16*1024*1024)throw Error('Dependency manifest exceeds 16 MiB.')
      const manifest=JSON.parse((await readFile(deps,'utf8')).replace(/^\uFEFF/u,''))
      for(const name of projectModules(manifest,basename(program))){
        if((await lstat(join(target,name)).catch(()=>null))?.isFile() &&
           (await lstat(join(target,name.replace(/\.dll$/i,'.pdb'))).catch(()=>null))?.isFile())candidates.push(name)
      }
    }
    await writeFile(join(dir,'modules'),candidates.join('\n'),{flag:'wx'})
    const helper=fileURLToPath(new URL('./mixed-debug/SourceMap.cs',import.meta.url))
    await writeFile(join(dir,'SourceMap.cs'),await readFile(helper))
    await writeFile(join(dir,'Mono.Cecil.dll'),library)
    await writeFile(join(dir,'points'),[...points].map(([key,p])=>key+'|'+p.filter).join('\n'))
    const csc=join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    const run=promisify(execFile)
    const opts={cwd:dir,windowsHide:true,timeout:30000,maxBuffer:100000}
    await run(csc,['/nologo','/r:Mono.Cecil.dll','SourceMap.cs'],opts)
    assertOwned()
    const marker=join(dir,'stop-')
    await run(join(dir,'SourceMap.exe'),[program,join(target,basename(program)),join(dir,'points'),marker,join(dir,'map'),workspace,join(dir,'modules')],{...opts,timeout:60000})
      .catch(error=>{throw Error('Use an unsigned .NET build with matching portable PDBs. '+String(error.stderr??'').slice(0,250))})
    const rows=(await readFile(join(dir,'map'),'utf8')).split(/\r?\n/).filter(Boolean).map(row=>{
      const [path,line,name,active,...fields]=row.split('|')
      if(!path || !line || !name || !/^\d+$/.test(line))return undefined
      const binding=points.get(key(path,Number(line)))
      const sourcePath=binding?.sourcePath??groups.find(g=>resolve(g.path).toLowerCase()===resolve(path).toLowerCase())?.path
      if(!sourcePath && !resolve(path).toLowerCase().startsWith(resolve(workspace).toLowerCase()+'\\'))return undefined
      return {sourcePath:sourcePath??resolve(path),line:Number(line),name,active:active==='1',fields:fields.filter(Boolean)}
    })
    assertOwned()
    const bound=new Set(rows.flatMap(p=>p?.active?[key(p.sourcePath,p.line)]:[]))
    // Both launch settling and the asynchronous stopped event can request
    // the same frame. Keep the read until the next true DAP stop.
    const symbols=new Map<string,ManagedFrame|null>()
    for(const row of rows){
      if(!row)continue
      const id=key(row.sourcePath,row.line)
      if(!symbols.has(id))symbols.set(id,{id:-2000,name:row.name,sourcePath:row.sourcePath,line:row.line,column:1})
      else if(symbols.get(id)?.name!==row.name)symbols.set(id,null)
    }
    const pending=new Map<number,ReturnType<typeof readMarker>>()
    async function readMarker(thread:number){
      if(!Number.isSafeInteger(thread)||thread<1)return
      const file=marker+thread
      if((await lstat(file).catch(()=>null))?.isFile()!==true)return
      const f=await open(file,'r')
      try{
        const data=Buffer.alloc(40960)
        const {bytesRead}=await f.read(data)
        const [index,...values]=data.toString('utf8',0,bytesRead).split('|')
        const row=index && /^\d{1,6}$/.test(index)?rows[Number(index)]:undefined
        if(!row)return
        const asyncCallers:ManagedFrame[]=[]
        if(values.length===row.fields.length+3){
          for(const slot of (values.pop()??'').split(',',8)){
            const parent=/^[1-9]\d{0,5}$/u.test(slot)?rows[Number(slot)-1]:undefined
            if(!parent)break
            asyncCallers.push({id:-2001-asyncCallers.length,name:parent.name,sourcePath:parent.sourcePath,line:parent.line,column:1})
          }
        }
        let caller=asyncCallers[0] as ManagedFrame|undefined
        if(values.length===row.fields.length+2){
          const [path,line]=values.splice(row.fields.length)
          if(!caller && path && line && /^\d{1,8}$/u.test(line))caller=symbols.get(key(path,Number(line)))??undefined
        }
        if(row.fields.length!==values.length)return
        const variables=row.fields.flatMap((name,i)=>values[i]===''?[]:[{name,value:values[i]!,variablesReference:0}])
        return {sourcePath:row.sourcePath,line:row.line,name:row.name,variables,caller,asyncCallers}
      }finally{await f.close();await rm(file,{force:true})}
    }
    let processId=0
    const cache=new Map<number,Promise<ManagedFrame[]>>()
    async function managedFrames(thread:number,dotnet:string,env:NodeJS.ProcessEnv):Promise<ManagedFrame[]>{
      if(!processId || !Number.isSafeInteger(thread) || thread<1 || !assets['StackReader.dll'])return []
      // The helper verifies that the process image is our unique debug copy.
      const {stdout}=await run(dotnet,[join(reader,'StackReader.dll'),String(processId),String(thread),exe,...candidates],{
        ...opts,cwd:reader,timeout:9500,env
      })
      const frames:unknown=JSON.parse(stdout)
      if(!Array.isArray(frames))return []
      return frames.slice(0,48).flatMap((f,i)=>{
        if(!f || typeof f.name!=='string'||!f.name || typeof f.path!=='string'||!Number.isSafeInteger(f.line)||f.line<1)return []
        return [{id:-1000-i,name:f.name.slice(0,300),sourcePath:f.path,line:f.line,column:1}]
      })
    }
    return {exe,cleanup,resetStop:()=>{pending.clear();cache.clear()},
      process(pid:unknown){if(!processId && typeof pid==='number' && Number.isSafeInteger(pid) && pid>0)processId=pid},
      stack(thread:number,dotnet:string,env:NodeJS.ProcessEnv){
        const result=cache.get(thread)??managedFrames(thread,dotnet,env).catch(()=>[])
        cache.set(thread,result)
        return result
      },
      bind(path:string,items:readonly Point[]){
        return items.map(item=>{
          const verified=bound.has(key(path,item.line))
          return {line:item.line,id:null,verified,message:verified?null:'Choose an executable C# line, rebuild and restart debugging.'}
        })
      },
      async resume(thread:number,step:boolean|'step-in'|'step-out'|'step-over'){
        if(!Number.isSafeInteger(thread)||thread<1)throw Error('Invalid thread.')
        const prefix=step==='step-in'?'into-':step==='step-out'?'out-':'step-'
        if(step)await writeFile(marker+prefix+thread,'1',{flag:'wx'})
        else await Promise.all(['into-','out-','step-'].map(p=>rm(marker+p+thread,{force:true})))
      },
      stopped(thread:number){
        const result=pending.get(thread)??readMarker(thread)
        pending.set(thread,result)
        return result
      }
    }
  }catch(error){await cleanup();throw error}
}
export type PortableJit=Awaited<ReturnType<typeof prepareJit>>
