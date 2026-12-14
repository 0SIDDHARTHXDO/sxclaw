import {execFile,spawn} from 'node:child_process'
import {existsSync} from 'node:fs'
import {lstat,mkdtemp,readFile,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {windowsTaskJobPath} from './windows-task-job'

const run=promisify(execFile)
const required='Install full Visual Studio 2022 or 2026 with .NET and C++ desktop debugging workloads.'

export async function prepareMixedAdapter(workspace:string,program:string,environment:NodeJS.ProcessEnv,assertOwned:()=>void) {
  const job=windowsTaskJobPath()
  if(process.platform!=='win32' || !job) throw Error('Mixed debugging requires SXCLAW for Windows and the debug process owner. '+required)
  const finder=join(process.env['ProgramFiles(x86)']??'C:\\Program Files (x86)','Microsoft Visual Studio','Installer','vswhere.exe')
  const csc=join(process.env.SystemRoot??'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe')
  if(!existsSync(finder) || !existsSync(csc)) throw Error(required)
  const exe=program.replace(/\.dll$/iu,'.exe')
  if(exe===program || !(await lstat(exe).catch(()=>null))?.isFile() ||
      (await realpath(exe)).toLowerCase()!==resolve(exe).toLowerCase())
    throw Error('Mixed mode needs a local Windows .exe app host beside the Debug DLL. Build with UseAppHost enabled.')
  const dir=await mkdtemp(join(tmpdir(),'sxclaw-debug-'))
  const cleanup=()=>rm(dir,{force:true,recursive:true,maxRetries:4}).catch(()=>undefined)
  const env={...environment}
  for(const key of Object.keys(env)){
    if(/^(?:COR_|CORECLR_|DOTNET_STARTUP_HOOKS|DEVPATH|COMPLUS_|LIB$)/iu.test(key))delete env[key]
  }
  try{
    const options={cwd:dir,windowsHide:true,timeout:20000,env}
    const {stdout}=await run(finder,['-latest','-version','[17.0,19.0)','-format','json','-utf8','-requires','Microsoft.VisualStudio.Component.CoreEditor'],options)
    const vs=JSON.parse(stdout.replace(/^\uFEFF/u,''))[0]
    const version=String(vs?.installationVersion).split('.')[0]
    if(!vs?.installationPath || !version || !['17','18'].includes(version))throw Error(required)
    const interop=join(vs.installationPath,'Common7','IDE','PublicAssemblies','Microsoft.VisualStudio.Interop.dll')
    if(!existsSync(interop))throw Error(required)
    for(const name of ['MixedAdapter','StartupHook']){
      const source=fileURLToPath(new URL('./mixed-debug/'+name+'.cs',import.meta.url))
      await writeFile(join(dir,name+'.cs'),await readFile(source),{flag:'wx'})
      const target=name==='MixedAdapter'?['/target:exe','/reference:System.Web.Extensions.dll','/reference:'+interop]:['/target:library']
      await run(csc,['/nologo',...target,name+'.cs'],options).catch(e=>{
        throw Error('Cannot compile the local debugger bridge. '+String(e.stdout || e.message).slice(0,500))
      })
    }
    assertOwned()
    const child=spawn(job,['--stdio-argv',join(dir,'MixedAdapter.exe'),version,workspace,interop],
      {cwd:dir,stdio:['pipe','pipe','pipe'],env,windowsHide:true})
    child.once('close',()=>{void cleanup()})
    return child
  }catch(error){await cleanup();throw error}
}
