import { spawn } from 'node:child_process'
import { delimiter, isAbsolute, join, relative, sep } from 'node:path'
import { statSync, lstatSync } from 'node:fs'
import { linuxExec } from './remote-runtime'
import { sanitiseEnv, terminateProcessTree } from './process-utils'

const running = new Set<string>()
const file = (path:string) => statSync(path,{throwIfNoEntry:false})?.isFile()

export function devContainerConfig(root:string) {
  return ['.devcontainer/devcontainer.json','.devcontainer.json'].find(name=>
    file(join(root,name)) && !lstatSync(join(root,name)).isSymbolicLink() &&
    (!name.includes('/') || !lstatSync(join(root,'.devcontainer')).isSymbolicLink()))
}

// Resolve the user-installed CLI without running a project-local npx, cmd or shell.
export function devContainerCli(root:string,env:NodeJS.ProcessEnv) {
  const path=(env.PATH ?? '').split(delimiter).filter(dir=>isAbsolute(dir) && !dir.includes('"') &&
    !dir.toLowerCase().includes('node_modules') && (relative(root,dir)==='..' ||
      relative(root,dir).startsWith('..'+sep) || isAbsolute(relative(root,dir))))
  if(process.platform==='win32'){
    const node=path.map(dir=>join(dir,'node.exe')).find(file)
    const cli=path.map(dir=>join(dir,'node_modules','@devcontainers','cli','devcontainer.js')).find(file)
    if(node && cli)return {client:node,args:[cli]}
  }else{
    const cli=path.map(dir=>join(dir,'devcontainer')).find(file)
    if(cli)return {client:cli,args:[]}
  }
  throw Error('Install Node.js and the global @devcontainers/cli package, then reopen SXCLAW. You can also attach to a running container.')
}

export function containerDetails(output:string) {
  const last=output.trim().split(/\r?\n/u).at(-1)
  try{
    const result=JSON.parse(last ?? '')
    if(result.outcome==='success' && typeof result.containerId==='string' && /^[a-f0-9]{12,64}$/iu.test(result.containerId) &&
      (result.remoteUser===undefined || typeof result.remoteUser==='string') &&
      (result.remoteWorkspaceFolder===undefined || typeof result.remoteWorkspaceFolder==='string')){
      return {target:result.containerId as string,
        ...(result.remoteUser ? {user:String(result.remoteUser)} : {}),
        ...(result.remoteWorkspaceFolder ? {folder:String(result.remoteWorkspaceFolder)} : {})}
    }
  }catch { /* Do not pass build logs or project-controlled values into a terminal. */ }
  throw Error('The CLI did not return a running container ID. Check Docker and devcontainer.json.')
}

export async function upDevContainer(root:string,config:string,current:()=>boolean,distribution?:string) {
  if(running.has(root))throw Error('This project is already starting a dev container.')
  if(!current() || devContainerConfig(root)!==config)throw Error('The project changed. Review it again.')
  const spec=distribution
    ? linuxExec(distribution,['devcontainer','up','--workspace-folder','.','--config',config],root)
    : devContainerCli(root,process.env)
  const args=distribution ? spec.args : [...spec.args,'up','--workspace-folder',root,'--config',join(root,config)]
  running.add(root)
  try {
    return await new Promise<ReturnType<typeof containerDetails>>((resolve,reject)=>{
      const child=spawn(spec.client,args,{
        cwd:root,windowsHide:true,env:sanitiseEnv(process.env),stdio:['ignore','pipe','pipe']
      })
      let tail='',diagnostics='',cancelled=false
      child.stdout.setEncoding('utf8').on('data',chunk=>{tail=(tail+chunk).slice(-65536)})
      child.stderr.setEncoding('utf8').on('data',chunk=>{diagnostics=(diagnostics+chunk).slice(-8192)})
      const stop=()=>{
        if(cancelled)return
        cancelled=true
        if(child.pid && child.exitCode===null)void terminateProcessTree(child.pid).catch(()=>child.kill())
      }
      const timer=setTimeout(stop,20*60*1000)
      const guard=setInterval(()=>{if(!current())stop()},500)
      child.once('error',()=>reject(Error('Could not start the Dev Container CLI. Check your Node.js installation.')))
      child.once('close',code=>{
        clearInterval(guard)
        clearTimeout(timer)
        if(cancelled || !current())return reject(Error('Startup timed out or the workspace changed. Check Docker for an existing container.'))
        if(code!==0 && distribution && /devcontainer.*(?:not found|no such file|failed)|execvpe.*devcontainer/iu.test(diagnostics))
          return reject(Error('Install @devcontainers/cli inside '+distribution+' and ensure devcontainer is on its Linux PATH.'))
        if(code!==0)return reject(Error(/cannot connect|daemon|ENOENT|not running/iu.test(diagnostics)
          ? 'Start Docker and check that docker is on PATH.'
          : 'Dev container startup failed. Check image access, build steps and lifecycle commands in '+config+'.'))
        try {resolve(containerDetails(tail))}catch(error){reject(error)}
      })
    })
  } finally {running.delete(root)}
}
