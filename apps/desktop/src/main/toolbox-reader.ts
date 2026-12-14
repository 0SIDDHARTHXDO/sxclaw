import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {extname,join,resolve} from 'node:path'
import {lstat,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {cecilLibrary} from './portable-jit'

// Private scratch paths and fixed executable names. No user DLL is loaded
// into the application, or passed to a compiler as a reference.
export async function inspectToolbox(file:string,selectFramework?:(targets:string[])=>Promise<string>,siblings:string[]=[]){
  const suffix=extname(file).toLowerCase()
  if(siblings.length && (suffix!=='.nupkg'||siblings.length>11||siblings.some(p=>extname(p).toLowerCase()!=='.nupkg')))
    throw Error('Select one DLL or VSIX, or up to 12 related NuGet packages together.')
  const stat=await lstat(file)
  if(!['.dll','.vsix','.nupkg'].includes(suffix)||!stat.isFile()||stat.size>64*1024**2||
    (await realpath(file)).toLowerCase()!==resolve(file).toLowerCase())throw Error('Choose a local .NET DLL, NuGet package or Visual Studio toolbox VSIX up to 64 MiB.')
  const assets=JSON.parse(await readFile(fileURLToPath(new URL('./mixed-debug/reader.json',import.meta.url)),'utf8').catch(()=>'{}'))
  const cecil=await cecilLibrary(assets['Mono.Cecil.dll'])
  const src=await readFile(fileURLToPath(new URL('./mixed-debug/Toolbox.cs',import.meta.url)))
  const input=await readFile(file)
  if(input.length!==stat.size)throw Error('The file changed during inspection.')
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-toolbox-'))
  try{
    await writeFile(join(dir,'Mono.Cecil.dll'),cecil,{flag:'wx'})
    await writeFile(join(dir,'Toolbox.cs'),src,{flag:'wx'})
    await writeFile(join(dir,'input'+suffix),input,{flag:'wx'})
    let size=input.length
    const digest=createHash('sha256').update(input)
    for(const [index,path] of siblings.entries()){
      const info=await lstat(path)
      size+=info.size
      if(!info.isFile() || info.size>64*1024**2 || size>128*1024**2 ||
         (await realpath(path)).toLowerCase()!==resolve(path).toLowerCase())
        throw Error('Choose local NuGet packages up to 64 MiB each and 128 MiB combined.')
      const bytes=await readFile(path)
      if(bytes.length!==info.size)throw Error('A selected package changed during inspection.')
      digest.update(bytes)
      await writeFile(join(dir,'reference-'+index+'.nupkg'),bytes,{flag:'wx'})
    }
    const compiler=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe')
    const run=promisify(execFile)
    const opts={cwd:dir,windowsHide:true,timeout:20000,maxBuffer:512*1024}
    await run(compiler,['/nologo','/r:System.IO.Compression.dll','/r:System.IO.Compression.FileSystem.dll','/r:Mono.Cecil.dll','Toolbox.cs'],opts)
      .catch(()=>{throw Error('Cannot start the toolbox reader. Check the Windows .NET Framework 4.x installation.')})
    const readMetadata=async (args:string[])=>run(join(dir,'Toolbox.exe'),args,opts).catch(error=>{
      throw Error(String(error.stderr||'The assembly could not be inspected.').slice(0,250))
    })
    let framework=''
    if(suffix==='.nupkg'){
      const targets=(await readMetadata([])).stdout.split(/\r?\n/u).filter(t=>/^[a-z0-9][a-z0-9_.-]{0,63}$/u.test(t))
      if(!targets.length)throw Error('No supported runtime libraries in this package.')
      framework=targets.length===1?targets[0]!:(await selectFramework?.([...targets]))??''
      if(!targets.includes(framework))throw Error('Select the target framework that matches your project.')
    }
    const {stdout}=await readMetadata(framework?[framework]:[])
    const server=/^!designer\r?$/mu.test(stdout)
    const licence=/^!license\r?$/mu.test(stdout)
    const missing=stdout.split(/\r?\n/u).filter(s=>/^!base [a-zA-Z0-9_.-]{1,80}$/u.test(s)).map(s=>s.slice(6))
    const notes=framework?[
      'Inspected '+framework+(siblings.length?' across '+(1+siblings.length)+' packages.':'.'),
      ...(server?['Vendor design tools detected. Their Visual Studio windows require the vendor host.']:[]),
      ...(licence?['Review the publisher licence before installation.']:[]),
      ...(missing.length?['Some base types could not be checked. For more controls, select packages containing '+missing.join(', ')+' together.']:[]),
      'Reference matching NuGet packages before building.'
    ].join(' '):''
    const names=new Set<string>()
    const files=new Map<string,{name:string;bytes:Buffer}>()
    for(const line of stdout.split(/\r?\n/u)){
      const [index,encoded,type]=line.split('|')
      if(!index||!encoded||!type||!/^([0-9]|1[0-6])$/u.test(index))continue
      const name=Buffer.from(encoded,'base64').toString()
      const qualified=Buffer.from(type,'base64').toString()
      if(!/^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,140}$/u.test(name)||qualified.length>180||
         !/^(?:[A-Za-z_]\w*\.){1,14}[A-Za-z_]\w*$/u.test(qualified))continue
      names.add(qualified)
      if(suffix==='.vsix'&&!files.has(index))files.set(index,{name,bytes:await readFile(join(dir,index+'.bin'))})
    }
    if(!names.size)throw Error('No recognized public WinForms controls with parameterless constructors. '+notes)
    return {names:[...names].sort(),missing,framework,server,licence,notes,files:[...files.values()],digest:digest.digest('hex')}
  }finally{await rm(dir,{recursive:true,force:true,maxRetries:3})}
}

// Explicit export to a new user-selected file. Do not replace project files.
export async function exportToolbox(path:string,bytes:Buffer){
  if(extname(path).toLowerCase()!=='.dll'||!/^[a-z]:\\[^:]+$/iu.test(path))throw Error('Choose a new local DLL path.')
  await writeFile(path,bytes,{flag:'wx'}).catch(()=>{throw Error('Cannot save here. Choose a writable folder and a new file name.')})
}
