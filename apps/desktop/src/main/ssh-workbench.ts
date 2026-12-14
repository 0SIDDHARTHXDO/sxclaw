import {lstat, open} from 'node:fs/promises'
import {createHash, randomBytes, randomInt} from 'node:crypto'
import {spawn} from 'node:child_process'
import {createServer} from 'node:net'
import {bridgeProgram, forwardGuest, guestExec, guestFailure, guestRoot, isGuest, type RemoteTarget} from './remote-runtime'
import {sshCommand, sshFailure} from './ssh-files'

// Only a fixed program is executed. The folder and one-session credential
// travel over stdin. The credential is never a shell argument or a log line.
export const remoteLauncher = String.raw`
import hashlib,json,os,pathlib,re,shutil,signal,subprocess,sys,tempfile,threading
${guestRoot}
def launch():
    req=json.loads(sys.stdin.buffer.readline())
    home=pathlib.Path.home().resolve()
    root=workspace_root(req.get('container',False))
    folder=root
    for part in req['path']:
        if not part or part in ('.','..') or '/' in part: raise ValueError()
        folder=folder/part
        if folder.is_symlink() or not folder.is_dir(): raise ValueError()
    if root not in folder.resolve().parents: raise ValueError()
    binary=shutil.which('codium-server') or shutil.which('openvscode-server')
    if not binary:
        print('MISSING',flush=True)
        return
    port=str(req['port'])
    with tempfile.TemporaryDirectory(prefix='sx-workspace-') as temp:
        token=pathlib.Path(temp)/'access'
        token.touch(mode=0o600)
        token.write_text(req['token'])
        data=home/'.local'/'share'/'sxclaw'/'extension-host'
        data.mkdir(mode=0o700,parents=True,exist_ok=True)
        if 'archive' in req:
            meta=req['archive']
            remaining=meta['size']
            if not 4 <= remaining <= 134217728: raise ValueError()
            package=pathlib.Path(temp)/'extension.vsix'
            digest=hashlib.sha256()
            print('UPLOAD',flush=True)
            with package.open('xb') as out:
                while remaining:
                    chunk=sys.stdin.buffer.read(min(65536,remaining))
                    if not chunk: return
                    digest.update(chunk)
                    out.write(chunk)
                    remaining-=len(chunk)
            if digest.hexdigest()!=meta['sha256']:
                print('MISMATCH',flush=True)
                return
            try:
                install=subprocess.run([binary,'--server-data-dir',str(data),'--install-extension',str(package)],
                    timeout=120,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            except subprocess.TimeoutExpired:
                print('TIMEOUT',flush=True)
                return
            package.unlink()
            if install.returncode:
                print('REJECTED',flush=True)
                return
        proc=subprocess.Popen([binary,'--host','127.0.0.1','--port',port,
            '--connection-token-file',str(token),'--server-data-dir',str(data),'--telemetry-level','off'],
            start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        def stop(*_):
            try: os.killpg(proc.pid,signal.SIGTERM)
            except ProcessLookupError: pass
        def watch():
            try: os.read(0,1)
            finally: stop()
        signal.signal(signal.SIGHUP,stop)
        signal.signal(signal.SIGTERM,stop)
        threading.Thread(target=watch,daemon=True).start()
        try:
            for line in proc.stdout:
                m=re.search(rb'Extension host agent listening on (?:127\.0\.0\.1:)?(\d+)\b',line)
                if m and m[1].decode()==port:
                    print('READY '+json.dumps(str(folder)),flush=True)
            proc.wait()
        finally:
            stop()
try: launch()
except (OSError,ValueError): print('INVALID',flush=True)
`

// Only the native picker may supply this path. Pin the approved contents,
// including the digest, before asking for permission to send anything.
export async function readSshVsix(file:string) {
  if(!/\.vsix$/i.test(file) || !(await lstat(file)).isFile()) throw Error('Select a regular .vsix file.')
  const handle=await open(file,'r')
  try {
    const stat=await handle.stat()
    if(!stat.isFile() || stat.size<4 || stat.size>128*1024*1024) throw Error('Choose a VSIX package up to 128 MiB.')
    const bytes=Buffer.alloc(stat.size)
    let offset=0
    while(offset<bytes.length){
      const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset)
      if(!bytesRead) throw Error('The package changed while it was being read.')
      offset+=bytesRead
    }
    if(bytes.readUInt32LE(0)!==0x04034b50) throw Error('This file is not a VSIX archive.')
    return {bytes,sha256:createHash('sha256').update(bytes).digest('hex')}
  } finally { await handle.close() }
}
export type SshVsix=Awaited<ReturnType<typeof readSshVsix>>

export type HostTarget = RemoteTarget
export const startCommand = "python3 -I -u -c 'import sys,base64;exec(base64.b64decode(sys.stdin.buffer.readline()))'"

async function freePort():Promise<number> {
  return new Promise((resolve,reject)=>{
    const server=createServer()
    server.once('error',reject)
    server.listen(0,'127.0.0.1',()=>{
      const address=server.address()
      server.close(err=>{
        if(err || !address || typeof address==='string') reject(new Error('No loopback port is available.'))
        else resolve(address.port)
      })
    })
  })
}

// A reconnect must not race the previous host still holding its data directory.
// Wait only for this target, and never retain the SSH identity or session token.
const draining = new Map<string,Set<Promise<void>>>()
function trackShutdown(key:string,done:Promise<void>){
  const set=draining.get(key) ?? new Set<Promise<void>>()
  draining.set(key,set)
  set.add(done)
  void done.then(()=>{
    set.delete(done)
    if(!set.size)draining.delete(key)
  })
}

export async function startSshHost(remote:HostTarget, knownHosts:string, path:string[], current:()=>boolean, vsix?:SshVsix) {
  if(!current()||remote.kind==='sftp') throw Error('Open a running remote terminal first.')
  const key=JSON.stringify([remote.kind,remote.target,remote.port,remote.distribution])
  await Promise.all(draining.get(key) ?? [])
  if(!current())throw Error('The remote session changed.')
  const port=randomInt(20000,60000)
  const guest=isGuest(remote)
  const {client,args}=guest
    ? guestExec(remote,['python3','-I','-u','-c',"import sys,base64;exec(base64.b64decode(sys.stdin.buffer.readline()))"])
    : sshCommand(remote,knownHosts)
  const relay=guest?await forwardGuest(guestExec(remote,['python3','-I','-u','-c',bridgeProgram(port)]),current):undefined
  const local=relay?.port ?? await freePort()
  if(!current()){relay?.stop();throw Error('Remote terminal closed.')}
  if(!guest){
    args.splice(args.indexOf('ClearAllForwardings=yes'),1,'ExitOnForwardFailure=yes')
    args.unshift('-L','127.0.0.1:'+local+':127.0.0.1:'+port,'-o','ServerAliveInterval=15','-o','ServerAliveCountMax=2')
    args.push(startCommand)
  }
  const token=randomBytes(32).toString('hex')
  const child=spawn(client,args,{windowsHide:true,cwd:process.platform==='win32'?process.env.SystemRoot:'/tmp'})
  if(relay)child.once('close',relay.stop)
  const closed = new Promise<void>(resolve=>child.once('close',()=>resolve()))
  let stopped=false
  const stop=()=>{
    if(stopped)return
    stopped=true
    relay?.stop()
    if(child.exitCode!==null || child.signalCode!==null)return
    trackShutdown(key,new Promise<void>(resolve=>{
      const fallback=setTimeout(resolve,4000)
      fallback.unref()
      void closed.then(()=>{clearTimeout(fallback);resolve()})
    }))
    if(!child.stdin.destroyed && !child.stdin.writableEnded) child.stdin.end('stop\n')
    const kill=setTimeout(()=>{if(child.exitCode===null && !child.killed) child.kill()},2500)
    kill.unref()
    void closed.then(()=>clearTimeout(kill))
  }
  let stderr=''
  child.stderr.setEncoding('utf8').on('data',data=>{stderr=(stderr+data).slice(-4096)})
  child.stdin.on('error',()=>child.kill())
  const archive=vsix ? {size:vsix.bytes.length,sha256:vsix.sha256} : undefined
  let uploaded=false
  const ready = new Promise<string>((resolve,reject)=>{
    let stdout=''
    child.once('error',()=>reject(Error(guestFailure(remote,'') ?? 'Could not start OpenSSH.')))
    child.once('close',()=>reject(Error(guestFailure(remote,stderr) ?? sshFailure(stderr) ?? 'The host stopped. Verify key sign-in, port forwarding, Python 3 and the server installation.')))
    child.stdout.setEncoding('utf8').on('data',data=>{
      stdout+=data
      if(stdout.length>65536) return reject(Error('Invalid remote host response.'))
      const lines=stdout.split(/\r?\n/u)
      stdout=lines.pop()!
      for(const line of lines){
        if(line==='UPLOAD' && vsix && !uploaded && current()){
          uploaded=true
          child.stdin.write(vsix.bytes)
          vsix=undefined
          continue
        }
        if(line==='MISMATCH') return reject(Error('The remote VSIX checksum differs. Nothing was installed.'))
        if(line==='TIMEOUT') return reject(Error('The server took too long to install. Check its extension list before retrying.'))
        if(line==='REJECTED') return reject(Error('The server rejected this VSIX. Check its engine version, target OS, architecture and dependencies.'))
        if(line==='MISSING') return reject(Error('Install codium-server or openvscode-server on the remote host and add it to the non-interactive PATH.'))
        if(line==='INVALID') return reject(Error('Select a real project folder under the remote workspace root. Links are excluded.'))
        if(!line.startsWith('READY '))continue
        if(archive && !uploaded)return reject(Error('The server did not accept the VSIX transfer.'))
        try {
          const absolute:unknown=JSON.parse(line.slice(6))
          if(typeof absolute==='string' && absolute.startsWith('/') && absolute.endsWith('/'+path.join('/'))){
            const url=new URL('http://127.0.0.1:'+local)
            url.searchParams.set('tkn',token)
            url.searchParams.set('folder',absolute)
            resolve(url.href)
            return
          }
        } catch { /* invalid launcher output */ }
        reject(Error('The remote project folder could not be verified.'))
      }
    })
  })
  child.stdin.write(Buffer.from(remoteLauncher).toString('base64')+'\n'+JSON.stringify({path,port,token,archive,container:remote.kind==='docker'||remote.kind==='podman'})+'\n')
  let timer:ReturnType<typeof setTimeout>|undefined
  let guard:ReturnType<typeof setInterval>|undefined
  try{
    const url=await Promise.race([ready,new Promise<never>((_,reject)=>{
      const seconds=archive ? 300 : 90
      timer=setTimeout(()=>reject(Error('The remote extension server did not start within '+seconds+' seconds. Check the remote server log, CPU and disk space before retrying.')),seconds*1000)
      guard=setInterval(()=>{if(!current())reject(Error('The remote session changed.'))},350)
    })])
    if(!current() || child.exitCode!==null)throw Error('Remote session ended.')
    return {url,stop,child}
  }catch(error){stop();throw error}
  finally{clearTimeout(timer);clearInterval(guard)}
}
