import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { delimiter, isAbsolute, join } from 'node:path'
import type { TerminalTarget } from '@openassist/shared-contracts'

export type RemoteTarget = {kind?: TerminalTarget['kind'] | undefined; target:string; distribution?:string | undefined; port?:number | undefined}
export type ExecSpec = {client:string;args:string[]}

export function isGuest(remote:RemoteTarget) {
  return remote.kind==='wsl' || remote.kind==='docker' || remote.kind==='podman'
}

// Metadata is supplied by the approved CLI, never by a renderer. Keep it
// attached to this session so the terminal, file service and LSP run as the
// same user in the same directory even when the image defaults to root.
const contexts = new WeakMap<object,string[]>()
export function bindContainerContext(remote:RemoteTarget, metadata:{user?:string;folder?:string}) {
  if(remote.kind!=='docker')throw Error('Invalid dev container target.')
  const {user,folder}=metadata
  if(user!==undefined && !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,95}(?::[a-zA-Z0-9_.-]+)?$/u.test(user))
    throw Error('The dev container returned an invalid user.')
  if(folder!==undefined && (!folder.startsWith('/') || folder.length>4096 || folder.split('/').includes('..') ||
    /[\x00-\x1f]/u.test(folder))) throw Error('The dev container returned an invalid working directory.')
  contexts.set(remote,[...(user?['--user',user]:[]),...(folder?['--workdir',folder]:[])])
}
export function containerExecArgs(remote:RemoteTarget,tty:boolean,argv:string[]){
  return ['exec',tty?'-it':'-i',...(contexts.get(remote) ?? []),remote.target,...argv]
}

export function linuxExec(distribution:string,command:string[],cwd='~'):ExecSpec {
  if(process.platform!=='win32')throw Error('WSL requires Windows.')
  if(!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/u.test(distribution))throw Error('Choose an installed WSL distribution.')
  return {client:join(process.env.SystemRoot ?? 'C:\\Windows','System32','wsl.exe'),
    args:['--distribution',distribution,'--cd',cwd,'--exec',...command]}
}

// The guest runtime receives separate argv entries. No shell, TTY, project PATH or shell profile.
export function guestExec(remote:RemoteTarget, argv:string[],tty=false):ExecSpec {
  if (!isGuest(remote) || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/u.test(remote.target))
    throw Error('Choose a running Linux container or a WSL distribution.')
  if (remote.kind==='wsl')return linuxExec(remote.target,argv)
  const args=containerExecArgs(remote,tty,argv)
  if(remote.distribution && (remote.kind==='docker'||remote.kind==='podman'))
    return linuxExec(remote.distribution,[remote.kind,...args])
  const name=remote.kind+(process.platform==='win32'?'.exe':'')
  const client=(process.env.PATH ?? process.env.Path ?? '').split(delimiter)
    .map(dir => dir.replace(/^"(.*)"$/u, '$1')).filter(isAbsolute)
    .map(dir=>join(dir,name)).find(p=>{
      try { return statSync(p).isFile() } catch { return false }
    })
  if(!client) throw Error('Install '+name+' on PATH and reconnect the terminal.')
  return {client,args}
}

export function guestFailure(remote:RemoteTarget, stderr:string) {
  if(!isGuest(remote)) return undefined
  if (/python3.*(?:not found|no such file|not recognized)/i.test(stderr))
    return 'Install Python 3 inside the target environment, then reopen the remote file browser.'
  if (/WSL_E_DISTRO_NOT_FOUND|no distribution with the supplied name/i.test(stderr))
    return 'Choose an installed WSL distribution and reconnect.'
  if(/no such container|not running|daemon is not running/i.test(stderr))
    return 'Start the container and reconnect the terminal.'
  return 'Check that '+remote.kind+' is running and Python 3 is on PATH inside '+remote.target+'.'
}

// Keep the same base in the file browser and extension server. Never start at /.
export const guestRoot = String.raw`def workspace_root(container):
    if container:
        mount=pathlib.Path('/workspaces')
        if mount.is_dir() and not mount.is_symlink(): return mount
        cwd=pathlib.Path.cwd()
        if cwd!=pathlib.Path('/'): return cwd
    return pathlib.Path.home().resolve()
`

// Per-connection byte pipes keep HTTP and WebSocket traffic on guest loopback.
// No Docker port publishing, host networking or access tokens in process arguments.
export function bridgeProgram(port:number) {
  if(!Number.isInteger(port)||port<1024||port>65535) throw Error('Invalid guest port.')
  return `import os,socket,sys,threading
s=socket.create_connection(('127.0.0.1',${port}),10)
s.settimeout(None)
def send():
    try:
        while True:
            data=os.read(0,65536)
            if not data: break
            s.sendall(data)
    except OSError: pass
    finally:
        try: s.shutdown(socket.SHUT_WR)
        except OSError: pass
threading.Thread(target=send,daemon=True).start()
while True:
    data=s.recv(65536)
    if not data: break
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
s.close()
`
}

export async function forwardGuest(exec:ExecSpec,current:()=>boolean) {
  const sockets=new Set<Socket>()
  let closed=false
  const server=createServer(socket=>{
    if(closed||!current()||sockets.size>=48){socket.destroy();return}
    sockets.add(socket)
    socket.setNoDelay(true)
    const child=spawn(exec.client,exec.args,{windowsHide:true,cwd:process.platform==='win32'?process.env.SystemRoot:'/tmp'})
    child.stderr.resume()
    const abort=()=>socket.destroy()
    child.once('error',abort)
    child.stdin.on('error',abort)
    child.stdout.on('error',abort)
    socket.on('error',abort)
    socket.once('close',()=>{
      sockets.delete(socket)
      child.stdin.destroy()
      if(child.exitCode===null && !child.killed)child.kill()
    })
    socket.pipe(child.stdin)
    child.stdout.pipe(socket)
  })
  await new Promise<void>((resolve,reject)=>{
    server.once('error',reject)
    server.listen(0,'127.0.0.1',()=>resolve())
  })
  const stop=()=>{
    if(closed)return
    closed=true
    server.close()
    for(const socket of sockets)socket.destroy()
  }
  // Revoke existing pipes when a workspace closes or loses trust, including idle sockets.
  const guard = setInterval(() => { if (!current()) stop() }, 400)
  guard.unref()
  server.once('close', () => clearInterval(guard))
  server.on('error',stop)
  const address=server.address()
  if(!current()||!address||typeof address==='string'){stop();throw Error('Remote terminal disconnected.')}
  return {port:address.port,stop}
}
