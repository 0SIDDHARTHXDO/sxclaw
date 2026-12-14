// Optional test dependency: ssh2@1.17.0. Run with Node from the repository
// root and pass the Playwright config on the command line. No OS shell, user
// credentials, or filesystem is exposed by this loopback-only test server.
const { Server, utils } = require('ssh2')
const { spawn } = require('node:child_process')

function transfer(accept) {
  const stream = accept()
  let file = Buffer.alloc(0)
  const attributes = directory => ({
    mode: directory ? 0o40755 : 0o100644, uid: 1, gid: 1,
    size: directory ? 0 : file.length, atime: 1, mtime: 1
  })
  function stat(id, path) {
    if (path === '/' || path === '.') stream.attrs(id, attributes(true))
    else if (path === '/remote.bin' && file.length) stream.attrs(id, attributes(false))
    else stream.status(id, 2)
  }
  stream.on('REALPATH', id => stream.name(id, [{filename:'/', longname:'/', attrs:attributes(true)}]))
  stream.on('STAT', stat).on('LSTAT', stat).on('FSTAT', id => stream.attrs(id, attributes(false)))
  stream.on('OPEN', (id, path, flags) => {
    if (path !== '/remote.bin') return stream.status(id, 2)
    if (flags & 16) file = Buffer.alloc(0)
    stream.handle(id, Buffer.from('t'))
  })
  stream.on('WRITE', (id, handle, offset, bytes) => {
    const length = offset + bytes.length
    if (length > 200000) return stream.status(id, 4)
    if (file.length < length) file = Buffer.concat([file, Buffer.alloc(length - file.length)])
    bytes.copy(file, offset)
    stream.status(id, 0)
  })
  stream.on('READ', (id, handle, offset, length) => {
    if (offset >= file.length) stream.status(id, 1)
    else stream.data(id, file.subarray(offset, offset + length))
  })
  stream.on('CLOSE', id => stream.status(id, 0))
}

const lab=process.env.SXCLAW_HOST_LAB==='1'?require('./ssh-host-lab.cjs')():null
const keys = utils.generateKeyPairSync('ed25519')
let count = 0
// Strict in-memory fixture. Never execute a remote command or received program.
const texts = new Map([['lib/totals.ts','export const remoteSubtotal = 42;'],['app.py', 'print(42)\n'],['order.ts','declare const order: Record<string, number>;\norder.']])
const folders = new Set(['','lib',...(lab?[lab.folder]:[])])
// A deterministic wire fixture. A separate integration test runs a real TS
// compiler. The unauthenticated loopback server never executes client data.
function languageFixture(channel) {
  let data=Buffer.alloc(0)
  function send(message) {
    const json=JSON.stringify({jsonrpc:'2.0',...message})
    channel.write('Content-Length: '+Buffer.byteLength(json)+'\r\n\r\n'+json)
  }
  channel.on('data',chunk=>{
    data=Buffer.concat([data,chunk])
    if(data.length>65536) return channel.end()
    while(true) {
      const split=data.indexOf('\r\n\r\n')
      if(split<0) break
      const length=Number(data.subarray(0,split).toString().match(/Content-Length: (\d+)/i)?.[1])
      if(!length) return channel.end()
      if(data.length<split+4+length) break
      const body=data.subarray(split+4,split+4+length)
      data=data.subarray(split+4+length)
      let message
      try { message=JSON.parse(body.toString()) } catch { return channel.end() }
      const {method,id,params}=message
      if(method==='initialize') send({id,result:{capabilities:{completionProvider:{},hoverProvider:true,definitionProvider:true}}})
      if(method==='textDocument/definition') send({id,result:[{uri:'file:///home/tester/lib/totals.ts',range:{start:{line:0,character:13},end:{line:0,character:27}}}]})
      if(method==='textDocument/completion') send({id,result:[{label:'remoteSubtotal'}]})
      if(method==='textDocument/didOpen'||method==='textDocument/didChange'){
        const text=params.textDocument.text??params.contentChanges[0].text
        send({method:'textDocument/publishDiagnostics',params:{uri:params.textDocument.uri,
          diagnostics:text.endsWith('.')?[{severity:1,message:'Missing field',range:{start:{line:1,character:5},end:{line:1,character:6}}}]:[]}})
      }
    }
  })
  channel.on('end',()=>channel.end())
}
function remoteFiles(accept,reject,info){
  if(lab && info.command.startsWith('python3 -I -u -c '))return lab.exec(accept,reject,info)
  if(info.command==='exec typescript-language-server --stdio') return languageFixture(accept())
  if(info.command!=='python3 -I -') return reject()
  const channel=accept()
  let data=''
  channel.on('data',bytes=>{data=(data+bytes.toString()).slice(-24000)})
  channel.on('end',()=>{
    const match=data.match(/b64decode\('([A-Za-z0-9+/=]+)'\)/)
    if(!match) { channel.exit(2); channel.end(); return }
    const {path,save,create,search}=JSON.parse(Buffer.from(match[1],'base64'))
    const key = path.join('/')
    if (create==='folder') folders.add(key)
    if (create==='file') texts.set(key,'')
    const sha=()=>require('node:crypto').createHash('sha256').update(texts.get(key)).digest('hex')
    if(save && save.sha===sha()) texts.set(key,save.text)
    const entries = [...folders,...texts.keys()].filter(p=>p && p.split('/').slice(0,-1).join('/')===key)
      .map(p=>({name:p.split('/').pop(),folder:folders.has(p)}))
    const hits=search?[...texts].filter(([,text])=>text.includes(search)).map(([name,text])=>({
      path:name.split('/'),line:1,column:text.indexOf(search)+1,preview:text.trim()
    })):null
    const result=hits?{kind:'matches',partial:false,hits}:folders.has(key)?{kind:'folder',entries}:{kind:'file',text:texts.get(key),sha:sha(),uri:'file:///home/tester/'+key}
    channel.write(JSON.stringify(result))
    channel.exit(0)
    channel.end()
  })
}
const server = new Server({hostKeys: [keys.private]}, conn => {
  conn.on('error', () => {})
  // Terminate this fixture's single HTTP request locally. Never relay to a host.
  conn.on('tcpip', (accept, reject, info) => {
    if(lab)return lab.relay(accept,reject,info)
    if (info.destIP !== '127.0.0.1' || info.destPort !== 4000) return reject()
    const pipe = accept()
    let header = ''
    pipe.on('data', bytes => {
      header += bytes.toString()
      if (header.length > 4096) return pipe.end()
      if (!header.includes('\r\n\r\n')) return
      if (!header.startsWith('GET /test HTTP/1.1\r\n')) return pipe.end()
      const body = 'remote-preview-42'
      pipe.end('HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: ' + body.length + '\r\n\r\n' + body)
    })
  })
  conn.on('authentication', ctx => ctx.username === 'tester' && ctx.method === 'none' ? ctx.accept() : ctx.reject())
  conn.on('ready', () => conn.on('session', accept => {
    accept().on('exec',remoteFiles).on('sftp', transfer).on('pty', grant => grant()).on('shell', grant => {
      const stream = grant()
      stream.write('Remote session ' + (++count) + '\r\n')
      let line = ''
      stream.on('data', bytes => {
        line = (line + bytes.toString()).slice(-256)
        if (line.includes('answer\r')) { stream.write('Output 42\r\n'); line = '' }
      })
    })
  }))
})
server.listen(0, '127.0.0.1', () => {
  const child = spawn(process.execPath, ['node_modules/playwright/cli.js', 'test', lab?'ssh-workspace.spec.ts':'remote-terminal.spec.ts', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: { ...process.env, ...lab?.env, SXCLAW_QA_FILES:'1', SXCLAW_QA_SFTP: '1', SXCLAW_QA_SSH_PORT: String(server.address().port), SXCLAW_QA_SSH_HOSTKEY: keys.public }
  })
  child.once('exit', code => { lab?.cleanup(); server.close(); process.exit(code ?? 1) })
})
