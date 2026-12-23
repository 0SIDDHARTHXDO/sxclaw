// Disposable loopback lab. No uploaded programs or arbitrary destinations.
// The only process this fixture launches is the local pinned server against
// one test directory and one test-authored VSIX, checked against the local fixture byte for byte.
const {execFileSync,spawn}=require('node:child_process')
const {createHash,randomUUID}=require('node:crypto')
const {join,resolve}=require('node:path')
const {mkdtempSync,readFileSync,writeFileSync,rmSync}=require('node:fs')
const {tmpdir}=require('node:os')
const net=require('node:net')

module.exports=function hostLab(){
  const folder=randomUUID()
  const root=mkdtempSync(join(tmpdir(),'sx-ssh-lab-'))
  const project=join(root,folder)
  const data=join(root,'data')
  const server=process.env.SXCLAW_PACKAGED_EXECUTABLE
    ? resolve(process.env.SXCLAW_PACKAGED_EXECUTABLE,'..','resources/code-workbench')
    : resolve('build/code-workbench')
  const file=join(root,'host-access')
  let active
  function close(){
    if(active && active.child.exitCode===null) active.child.kill()
    active=undefined
  }
  process.on('exit',close)
  function relay(accept, reject, info){
    if(!active || !active.ready || info.destIP!=='127.0.0.1' || info.destPort!==active.port) return reject()
    const stream=accept()
    const socket=net.connect(active.port,'127.0.0.1')
    socket.on('error',()=>stream.destroy())
    stream.on('error',()=>socket.destroy())
    stream.on('close',()=>socket.destroy())
    socket.pipe(stream).pipe(socket)
  }
  function exec(accept,reject,info){
    if(active || !info.command.startsWith('python3 -I -u -c ')) return reject()
    const stream=accept()
    let body=''
    let started=false
    let upload
    const launch=req=>{
      started=true
      writeFileSync(file,req.token,{mode:0o600})
      const child=spawn(join(server,'node.exe'),[join(server,'out/server-main.js'),'--host','127.0.0.1','--port',String(req.port),
        '--connection-token-file',file,'--server-data-dir',data,'--disable-workspace-trust','--telemetry-level','off'],
        {windowsHide:true,stdio:['ignore','pipe','pipe']})
      const state=active={child,port:req.port,ready:false}
      // Accept both server formats handled by the real Python launcher. The
      // readiness message may be fragmented and must match the requested port.
      for (const pipe of [child.stdout,child.stderr]) {
        let output=''
        pipe.on('data',bytes=>{
          output=(output+String(bytes)).slice(-4096)
          if(state.ready)return
          const lines=output.split(/\r?\n/)
          output=lines.pop()
          if(!lines.some(line=>Number(/Extension host agent listening on (?:127\.0\.0\.1:)?(\d+)\b/.exec(line)?.[1])===req.port))return
          state.ready=true
          console.log('Loopback extension host ready')
          stream.write('REA')
          stream.write('DY '+JSON.stringify('/'+project.replaceAll('\\','/'))+'\r\n')
        })
      }
      const stop=()=>{if(active===state)close()}
      stream.once('end',stop);stream.once('close',stop);stream.on('error',stop)
      child.once('exit',()=>{stop();stream.end()})
    }
    stream.on('data',chunk=>{
      if(started){stream.end();return}
      if(upload){
        upload.body=Buffer.concat([upload.body,chunk])
        if(upload.body.length<upload.expected.length)return
        if(!upload.body.equals(upload.expected))return stream.end('MISMATCH\n')
        const archive=join(root,'received.vsix')
        writeFileSync(archive,upload.body)
        try{
          execFileSync(join(server,'node.exe'),[join(server,'out/server-main.js'),'--server-data-dir',data,
            '--install-extension',archive],{windowsHide:true,timeout:60000,stdio:'ignore'})
        }catch{return stream.end('REJECTED\n')}
        launch(upload.req)
        return
      }
      body+=chunk.toString()
      const lines=body.split('\n')
      if(body.length>16384) return stream.end()
      if(lines.length<3)return
      let req
      try{req=JSON.parse(lines[1])}catch{return stream.end()}
      if(active || !Number.isInteger(req.port)||req.port<20000||req.port>=60000||
         !/^[a-f0-9]{64}$/.test(req.token)||JSON.stringify(req.path)!==JSON.stringify([folder]))return stream.end()
      if(!req.archive) {
        launch(req)
        return
      }
      const expected=readFileSync(join(root,'order.vsix'))
      if(req.archive?.size!==expected.length || req.archive.sha256!==createHash('sha256').update(expected).digest('hex'))return stream.end('MISMATCH\n')
      upload={req,expected,body:Buffer.alloc(0)}
      stream.write('UPLOAD\n')
    })
  }
  return {folder,relay,exec,env:{SXCLAW_SSH_LAB:root,SXCLAW_SSH_PROJECT:folder},cleanup(){
    close()
    try {rmSync(root,{recursive:true,force:true,maxRetries:5})} catch {console.warn('Test directory still in use.')}
  }}
}
