import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {join,dirname,relative,isAbsolute,sep} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {realpath,lstat,readdir,readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'

const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9_-]*(?:\.[a-zA-Z0-9_-]+)*$/u
export function parsePackages(payload:unknown){
  const entries=(payload as {data?:unknown})?.data
  if(!Array.isArray(entries))throw Error('NuGet returned an unexpected response.')
  return entries.slice(0,20).flatMap(item=>{
    const {id,version,description,authors}=item??{}
    if(typeof id!=='string'||id.length>100||!idPattern.test(id)||
      typeof version!=='string'||!/^\d{1,10}(?:\.\d{1,10}){1,3}$/u.test(version))return []
    return [{id,version,description:typeof description==='string'?description.slice(0,250):'',
      authors:Array.isArray(authors)?authors.filter(a=>typeof a==='string').join(', ').slice(0,120):''}]
  })
}
export function marketplaceUrl(query:string){
  const url=new URL('https://marketplace.visualstudio.com/search')
  url.searchParams.set('target','VS')
  url.searchParams.set('term',query.trim()||'designer')
  return url.toString()
}
export function extensionUrl(id:string) {
  if(!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,149}\.[A-Za-z0-9_-][A-Za-z0-9_.-]{0,149}$/u.test(id))throw Error('Invalid extension ID.')
  const url=new URL('https://marketplace.visualstudio.com/items')
  url.searchParams.set('itemName',id)
  return url.toString()
}

interface GalleryEntry {
  publisher?:{publisherName?:string;displayName?:string}
  extensionName?:string; displayName?:string; shortDescription?:string; flags?:string
  versions?:{version?:string}[]
  installationTargets?:{target?:string;targetVersion?:string}[]
}
export function parseGallery(data:unknown,page:number) {
  const result=(data as {results?:{extensions?:GalleryEntry[];resultMetadata?:{metadataType:string;metadataItems:{name:string;count:number}[]}[]}[]})?.results?.[0]
  if(!Array.isArray(result?.extensions))throw Error('Marketplace returned an unexpected response.')
  const total=result.resultMetadata?.find(m=>m.metadataType==='ResultCount')?.metadataItems.find(v=>v.name==='TotalCount')?.count
  const extensions=result.extensions.slice(0,20).flatMap(entry=>{
    const publisher=entry?.publisher?.publisherName
    if(!publisher||!entry.extensionName||!entry.installationTargets?.some(t=>t.target==='Microsoft.VisualStudio.Ide'))return []
    const id=publisher+'.'+entry.extensionName
    try{extensionUrl(id)}catch{return []}
    const targets=[...new Set(entry.installationTargets.filter(t=>t.target!=='Microsoft.VisualStudio.Ide'&&t.targetVersion)
      .map(t=>t.targetVersion))].slice(0,10).join(', ')
    return [{id,publisher:(entry.publisher?.displayName||publisher).slice(0,150),title:(entry.displayName||entry.extensionName).slice(0,200),
      description:(entry.shortDescription||'').slice(0,300),version:(entry.versions?.[0]?.version||'').slice(0,48),targets:targets.slice(0,300),
      trial:/\btrial\b/iu.test(entry.flags??'')}]
  })
  return {extensions,more:typeof total==='number'?total>(page+1)*20:result.extensions.length===20}
}

async function catalogRequest(url:URL,options:RequestInit) {
  const controller=new AbortController()
  const deadline=setTimeout(()=>controller.abort(),25000)
  try{
    const response=await fetch(url,{...options,redirect:'error',signal:controller.signal,credentials:'omit'})
    if(!response.ok||!response.body)throw Error(url.hostname+' search failed (HTTP '+response.status+').')
    const chunks:Buffer[]=[]
    let size=0
    const reader=response.body.getReader()
    for(;;){
      const {done,value}=await reader.read()
      if(done)break
      size+=value.length
      if(size>4*1024*1024){controller.abort();throw Error('Too many results. Use a more specific package name.')}
      chunks.push(Buffer.from(value))
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  }finally{clearTimeout(deadline)}
}

export async function searchVisualStudio(query:string,page:number) {
  const url=new URL('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery')
  const criteria=[{filterType:8,value:'Microsoft.VisualStudio.Ide'},{filterType:10,value:query}]
  const data=await catalogRequest(url,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json;api-version=7.1-preview.1'},
    body:JSON.stringify({filters:[{criteria,pageNumber:page+1,pageSize:20,sortBy:0,sortOrder:0}],flags:577})})
  return parseGallery(data,page)
}

export async function searchNuGet(query:string,page:number){
  const url=new URL('https://azuresearch-usnc.nuget.org/query')
  url.search=new URLSearchParams({q:query,take:'20',skip:String(page*20),prerelease:'false',semVerLevel:'2.0.0'}).toString()
  const data=await catalogRequest(url,{})
  return {items:parsePackages(data),more:Number(data.totalHits)>(page+1)*20}
}

export async function vsixInstaller(){
  if(process.platform!=='win32')throw Error('The Visual Studio extension installer requires Windows.')
  const path=join(process.env['ProgramFiles(x86)']||'C:\\Program Files (x86)','Microsoft Visual Studio','Installer','vswhere.exe')
  const {stdout}=await promisify(execFile)(path,['-latest','-requires','Microsoft.VisualStudio.Component.CoreEditor','-property','installationPath','-utf8'],
    {cwd:dirname(path),windowsHide:true,timeout:9000})
  const home=stdout.trim()
  if(!/^[a-z]:\\/iu.test(home))throw Error('Install Visual Studio to use its VSIX extensions.')
  const installer=join(home,'Common7','IDE','VSIXInstaller.exe')
  if((await realpath(installer)).toLowerCase()!==installer.toLowerCase()||!(await lstat(installer)).isFile())
    throw Error('Repair the Visual Studio extension installer first.')
  return installer
}
// Restrict the handoff to a native picker and a saved project in this workspace.
// Never pass a renderer-supplied command line or a .suo file to Visual Studio.
export async function validateDesignerProject(root:string,file:string){
  const inside=relative(root,file)
  if(!/^[a-z]:\\[^:]+$/iu.test(file) || !/\.(?:slnx?|csproj|vbproj|vcxproj)$/iu.test(file)
     || !inside || isAbsolute(inside) || inside.split(sep).includes('..')
     || (await realpath(root)).toLowerCase()!==root.toLowerCase()
     || (await realpath(file)).toLowerCase()!==file.toLowerCase()
     || !(await lstat(file)).isFile())throw Error('Choose a saved solution or project in this workspace.')
}
export async function validateDesignerForm(root:string,project:string,file:string){
  await validateDesignerProject(root,project)
  const language=/\.(cs|vb)proj$/iu.exec(project)?.[1]?.toLowerCase()
  const inside=relative(dirname(project),file)
  if(!language || !/^[a-z]:\\[^:]+$/iu.test(file) || !file.toLowerCase().endsWith('.'+language) ||
     /\.designer\.(cs|vb)$/iu.test(file) || isAbsolute(inside) || inside.split(sep).includes('..') ||
     (await realpath(file)).toLowerCase()!==file.toLowerCase() || !(await lstat(file)).isFile())
    throw Error('Choose the main form source inside the project folder, e.g. OrderForm.cs or OrderForm.vb.')
}

export async function openStudioDesigner(root:string,exe:string,project:string,file:string,owns:()=>boolean){
  const interop=join(dirname(exe),'PublicAssemblies','Microsoft.VisualStudio.Interop.dll')
  if(!(await lstat(interop).catch(()=>null))?.isFile() || (await realpath(interop)).toLowerCase()!==interop.toLowerCase())
    throw Error('Repair the Visual Studio automation components.')
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-form-'))
  const run=promisify(execFile)
  const options={cwd:dir,windowsHide:true,maxBuffer:65536}
  try{
    const source=fileURLToPath(new URL('./mixed-debug/FormDesigner.cs',import.meta.url))
    await writeFile(join(dir,'FormDesigner.cs'),await readFile(source),{flag:'wx'})
    const compiler=join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    await run(compiler,['/nologo','/noconfig','/reference:System.dll','/reference:'+interop,'FormDesigner.cs'],
      {...options,timeout:20000}).catch(e=>{throw Error('Unable to prepare the form designer. '+String(e.stdout||e.message).slice(0,300))})
    await validateDesignerForm(root,project,file)
    if(!owns() || await vendorDesignerHost()!==exe || !owns())throw Error('Workspace or Visual Studio installation changed.')
    const pid=await launchStudioFile(exe,project)
    await run(join(dir,'FormDesigner.exe'),[interop,String(pid),exe,project,file],{...options,timeout:100000})
      .catch(e=>{throw Error('Designer view could not be confirmed. '+String(e.stderr||'Check Visual Studio for prompts, then choose View Designer.').slice(0,350))})
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>undefined)}
}

// No package restore or modification of existing project files.
export async function addSxToolkit(root:string,project:string,owns:()=>boolean,confirm:(path:string)=>Promise<boolean>){
  if(!/\.csproj$/iu.test(project))throw Error('Select a C# Windows Forms project.')
  await validateDesignerProject(root,project)
  const destination=join(dirname(project),'SXCLAW.UI.cs')
  const source=await readFile(fileURLToPath(new URL('./mixed-debug/SXCLAW.UI.cs',import.meta.url)))
  const existing=await lstat(destination).catch(e=>{if(e.code!=='ENOENT')throw e})
  if(existing){
    if(existing.isFile() && !existing.isSymbolicLink() && existing.size===source.length &&
       (await readFile(destination)).equals(source))return 'Toolkit already added. Drag a control onto the form.'
    throw Error('SXCLAW.UI.cs already exists with different content. Review it first. Nothing was overwritten.')
  }
  if(!owns())throw Error('Workspace changed.')
  if(!await confirm(destination))return 'Cancelled.'
  await validateDesignerProject(root,project)
  if(!owns())throw Error('Workspace changed.')
  await writeFile(destination,source,{flag:'wx'})
  return 'Added SXCLAW.UI.cs. Drag a control onto the form. For projects with explicit compile items, include SXCLAW.UI.cs in the project.'
}

export async function vendorDesignerHost(){
  const installer=await vsixInstaller().catch(()=>{throw Error('Install Visual Studio and the vendor extension to open its tools.')})
  const exe=join(dirname(installer),'devenv.exe')
  if((await realpath(exe)).toLowerCase()!==exe.toLowerCase() || !(await lstat(exe)).isFile())
    throw Error('Repair your Visual Studio installation.')
  return exe
}
export async function launchVsixInstaller(installer:string,file:string){
  if(!/^[a-z]:\\.+\.vsix$/iu.test(file)||!(await lstat(file)).isFile()||
    (await realpath(file)).toLowerCase()!==file.toLowerCase())throw Error('Choose a local VSIX file.')
  await launchStudioFile(installer,file)
}
export async function launchStudioFile(executable:string,file:string){
  return new Promise<number>((ok,fail)=>{
    const child=spawn(executable,[file],{cwd:dirname(executable),stdio:'ignore',shell:false})
    child.once('error',fail)
    child.once('spawn',()=>{child.unref();ok(child.pid!)})
  })
}

export function manifestDetails(xml:string){
  // Read display metadata only. Never resolve XML entities or load extension code.
  if(/<!DOCTYPE|<!ENTITY/iu.test(xml))return
  const identity=/<Identity\b[^>]{1,2048}>/iu.exec(xml)?.[0]
  if(!identity)return
  const read=(name:string)=>new RegExp('\\s'+name+'\\s*=\\s*["\\x27]([^"\\x27]{1,220})["\\x27]','iu').exec(identity)?.[1]??''
  const id=read('Id')
  if(!id)return
  const title=/<DisplayName>\s*([^<]{1,220})<\/DisplayName>/iu.exec(xml)?.[1]?.trim()
  return {id,version:read('Version'),publisher:read('Publisher'),title:title&&!title.startsWith('|')?title:id}
}

export async function installedManifests(installer:string){
  const appData=join(process.env.LOCALAPPDATA??'','Microsoft','VisualStudio')
  const roots=[join(dirname(installer),'Extensions')]
  if(process.env.LOCALAPPDATA){
    for(const profile of await readdir(appData,{withFileTypes:true}).catch(()=>[])){
      if(profile.isDirectory() && /^(?:17|18)\.0_[0-9a-f]+$/iu.test(profile.name))roots.push(join(appData,profile.name,'Extensions'))
    }
  }
  const items=new Map<string,NonNullable<ReturnType<typeof manifestDetails>>>()
  for(const root of roots.slice(0,12)){
    const queue=[root]
    for(let i=0;i<queue.length&&i<1200&&items.size<250;i++){
      const folder=queue[i]!
      if((await realpath(folder).catch(()=>'' )).toLowerCase()!==folder.toLowerCase())continue
      const entries=await readdir(folder,{withFileTypes:true}).catch(()=>[])
      const xml=entries.find(e=>e.isFile()&&e.name.toLowerCase()==='extension.vsixmanifest')
      if(xml){
        const file=join(folder,xml.name)
        const stat=await lstat(file).catch(()=>null)
        if(!stat?.isFile()||stat.size>262144)continue
        const data=manifestDetails(await readFile(file,'utf8').catch(()=>''))
        if(data)items.set(data.id+'|'+data.version,data)
        continue
      }
      for(const e of entries)if(e.isDirectory()&&queue.length<1200)queue.push(join(folder,e.name))
    }
  }
  return [...items.values()].sort((a,b)=>a.title.localeCompare(b.title))
}
