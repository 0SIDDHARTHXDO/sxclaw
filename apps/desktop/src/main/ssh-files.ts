import { guestExec, guestFailure, guestRoot, isGuest, type RemoteTarget } from './remote-runtime'
import { sshIdentityArgs } from './ssh-session-identity'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { remoteFilesResultSchema, type RemoteFilesInput, type RemoteFilesResult } from '@openassist/shared-contracts'

// Send only a fixed Python program and inert, base64 JSON on stdin. No user strings in remote shell commands.
// Each component opens relative to its parent. Refuse symlinks and linked or special files.
export function remoteProgram(request: RemoteFilesInput, container=false): string {
  const payload = Buffer.from(JSON.stringify({path:request.path,save:request.save,create:request.create,search:request.search})).toString('base64')
  return String.raw`
import os,stat,hashlib,json,base64,secrets,pathlib
req=json.loads(base64.b64decode('${payload}'))
def check(ok,msg):
    if not ok: raise ValueError(msg)
def sha(data): return hashlib.sha256(data).hexdigest()
def read(name):
    check(stat.S_ISREG(os.lstat(name).st_mode),"Only regular files are supported.")
    fd=os.open(name,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
    with os.fdopen(fd,'rb') as f:
        meta=os.fstat(fd)
        check(stat.S_ISREG(meta.st_mode) and meta.st_nlink==1,"Only ordinary files without hard links can be opened.")
        data=f.read(524289)
        check(len(data)<=524288 and b'\0' not in data,"Choose a UTF-8 text file up to 512 KiB.")
        return data,meta
def search(root,query):
    import time
    hits=[]
    deadline=time.monotonic()+6
    visited=used=0
    partial=False
    def scan(prefix):
        nonlocal visited,used,partial
        with os.scandir('.') as items:
            for item in items:
                visited+=1
                if visited>10000 or used>=33554432 or len(hits)>=100 or time.monotonic()>deadline: return False
                name=item.name
                if name.startswith('.') or not name.isprintable() or '\\' in name or name in ('node_modules','build','target','dist','__pycache__'): continue
                if len(root)+len(prefix)>=48 or len(os.fsencode(name))>255:
                    partial=True
                    continue
                path=prefix+[name]
                try:
                    if item.is_dir(follow_symlinks=False):
                        parent=os.open('.',os.O_RDONLY|os.O_DIRECTORY)
                        try:
                            fd=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
                            try: os.fchdir(fd)
                            finally: os.close(fd)
                            if not scan(path): return False
                        finally:
                            try: os.fchdir(parent)
                            finally: os.close(parent)
                    elif item.is_file(follow_symlinks=False):
                        meta=item.stat(follow_symlinks=False)
                        if meta.st_nlink!=1 or meta.st_size>524288: continue
                        used+=meta.st_size
                        data,_=read(name)
                        for n,line in enumerate(data.decode('utf8').split('\n'),1):
                            index=line.find(query)
                            if index<0: continue
                            column=len(line[:index].encode('utf-16-le'))//2+1
                            hits.append(dict(path=path,line=n,column=column,preview=line[max(0,index-35):index+155].strip()))
                            if len(hits)>=100: return False
                except (ValueError,UnicodeError): continue
                except OSError: partial=True
        return True
    complete=scan([])
    return dict(kind="matches",hits=hits,partial=partial or not complete)
${guestRoot}
def main():
    path=req["path"]
    os.chdir(workspace_root(${container?'True':'False'}))
    def folder(name):
        fd=os.open(name,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
        try: os.fchdir(fd)
        finally: os.close(fd)
    for part in path:
        check(part not in ('','.','..') and '/' not in part,"Check the file name.")
    for part in path[:-1]: folder(part)
    if req.get('search'):
        if path: folder(path[-1])
        return search(path,req['search'])
    if req.get('create')=='folder':
        os.mkdir(path[-1],0o700)
    if req.get('create')=='file':
        fd=os.open(path[-1],os.O_CREAT|os.O_WRONLY|os.O_EXCL|os.O_NOFOLLOW,0o600)
        os.close(fd)
    if not path or stat.S_ISDIR(os.lstat(path[-1]).st_mode):
        check(not req.get("save"),"File was moved or replaced.")
        if path: folder(path[-1])
        entries=[]
        with os.scandir('.') as it:
            for e in it:
                if e.is_symlink() or not e.name.isprintable() or '\\' in e.name: continue
                if not (e.is_file() or e.is_dir()): continue
                check(len(entries)<1000,"Folder contains more than 1,000 entries. Open a subfolder in the terminal.")
                entries.append(dict(name=e.name,folder=e.is_dir()))
        return dict(kind="folder",entries=sorted(entries,key=lambda e:(not e['folder'],e['name'].casefold())))
    name=path[-1]
    data,meta=read(name)
    text=data.decode('utf8')
    if req.get("save"):
        update=req["save"]
        if hasattr(os,"listxattr"):
            attrs=os.listxattr(name,follow_symlinks=False)
            check(not any(x.startswith(("system.posix_acl","user.","security.capability")) for x in attrs),"This file has custom metadata. Edit it in the SSH terminal to preserve that metadata.")
        check(meta.st_uid==os.getuid() and os.access(name,os.W_OK) and not meta.st_mode&0o7000,"Choose a writable file owned by your SSH user.")
        check(sha(data)==update['sha'],"File changed on the server. Copy your edits before reopening.")
        data=update['text'].encode('utf8')
        check(len(data)<=524288 and b'\0' not in data,"Choose a UTF-8 text file up to 512 KiB.")
        tmp='.sxclaw-'+secrets.token_hex(16)
        fd=os.open(tmp,os.O_CREAT|os.O_WRONLY|os.O_EXCL,0o600)
        try:
            with os.fdopen(fd,'wb') as f:
                f.write(data)
                f.flush()
                os.fchown(fd,-1,meta.st_gid)
                os.fchmod(fd,stat.S_IMODE(meta.st_mode))
                os.fsync(fd)
            previous,now=read(name)
            check(sha(previous)==update['sha'] and (now.st_ino,now.st_ctime_ns)==(meta.st_ino,meta.st_ctime_ns),"File changed on the server. Reopen before saving.")
            os.replace(tmp,name)
        finally:
            if os.path.exists(tmp): os.unlink(tmp)
        text=update['text']
    return dict(kind="file",text=text,sha=sha(data),uri=pathlib.Path(name).absolute().as_uri())
try: print(json.dumps(main()))
except UnicodeError: print(json.dumps(dict(kind='error',message='Choose a UTF-8 text file.')))
except (OSError,ValueError) as e: print(json.dumps(dict(kind='error',message=str(e)[:512])))
`
}

export function sshCommand(remote:{target:string,port?:number|undefined},knownHosts:string) {
  const client = process.platform==='win32'
    ? join(process.env.SystemRoot ?? 'C:\\Windows','System32','OpenSSH','ssh.exe') : '/usr/bin/ssh'
  const args=['-T','-F','none',...sshIdentityArgs(remote),'-o','BatchMode=yes','-o','ConnectTimeout=8',
    '-o','ForwardAgent=no','-o','StrictHostKeyChecking=yes','-o','ClearAllForwardings=yes',
    '-o','UserKnownHostsFile="'+knownHosts.replace(/\\/gu,'/')+'"',
    '-p',String(remote.port ?? 22),remote.target]
  return {client,args}
}

// Only return known diagnostics. Never display untrusted server output or local key paths.
export function sshFailure(stderr: string): string | undefined {
  if (/unprotected private key|permissions .* are too open|load key .*bad permissions/iu.test(stderr))
    return 'SSH rejected the private key permissions. Restrict the key to your user account, then reconnect.'
  if (/host key verification|remote host identification has changed/iu.test(stderr))
    return 'Verify the host key in the SSH terminal first.'
  if (/permission denied \(.*publickey|no supported authentication methods/iu.test(stderr))
    return 'SSH key authentication failed. Check the account and unlock your SSH key before reconnecting.'
  if (/could not resolve hostname|connection (?:timed out|refused)|no route to host/iu.test(stderr))
    return 'SSH could not reach this host. Check the hostname, port and network, then reconnect.'
  return undefined
}

export async function sshFiles(
  remote:RemoteTarget, input:RemoteFilesInput, knownHosts:string, current:()=>boolean
): Promise<RemoteFilesResult> {
  const failure = (message:string):RemoteFilesResult => ({kind:'error',message})
  if (!current()) return failure('Remote session closed.')
  if (remote.kind==='sftp') return failure('SFTP supports file transfers only.')
  let spec
  try {
    spec=isGuest(remote)?guestExec(remote,['python3','-I','-']):sshCommand(remote,knownHosts)
  } catch(error) {return failure((error as Error).message)}
  const {client,args}=spec
  if(!isGuest(remote))args.push('python3 -I -')
  return new Promise(resolve => {
    const child=spawn(client,args,{windowsHide:true,cwd:process.platform==='win32'?process.env.SystemRoot:'/tmp'})
    let output='', error='', done=false
    const finish=(result:RemoteFilesResult)=>{
      if(done) return
      done=true
      clearTimeout(timeout); clearInterval(guard)
      if(child.exitCode===null) child.kill()
      resolve(current()?result:failure('Remote session or workspace changed. Reopen the file to check its state.'))
    }
    const timeout=setTimeout(()=>finish(failure('Remote timeout. Check the server and reopen the file before retrying.')),30000)
    const guard=setInterval(()=>{if(!current()) finish(failure('Remote session closed.'))},400)
    child.on('error',()=>finish(failure(guestFailure(remote,'') ?? 'OpenSSH client unavailable.')))
    child.stdout.setEncoding('utf8').on('data',(data:string)=>{
      output+=data
      if(output.length>4_194_304) finish(failure('Remote response exceeds the file browser limit.'))
    })
    child.stderr.setEncoding('utf8').on('data',(text:string)=>{ error=(error+text).slice(-1024) })
    child.on('close',code=>{
      if(code!==0) return finish(failure(guestFailure(remote,error) ?? sshFailure(error) ??
        'Use a direct host with key authentication and Python 3 on Linux. Check the SSH terminal.'))
      try { finish(remoteFilesResultSchema.parse(JSON.parse(output))) }
      catch { finish(failure('Unexpected server response. Check the remote Python installation and shell startup scripts.')) }
    })
    child.stdin.on('error',()=>{ /* close reports authentication and connection errors */ })
    child.stdin.end(remoteProgram(input,remote.kind==='docker'||remote.kind==='podman'))
  })
}
