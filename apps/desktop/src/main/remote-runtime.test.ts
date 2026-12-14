import { createServer,connect } from 'node:net'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { expect,it,vi } from 'vitest'
import { dirname } from 'node:path'
import { guestExec,forwardGuest,bridgeProgram,guestFailure } from './remote-runtime'

it('keeps target and commands as separate arguments and rejects unsafe targets',()=>{
  for(const target of ['--help','../docker','a b','foo;bar','a\nb']){
    expect(()=>guestExec({kind:'docker',target},['python3'])).toThrow()
  }
  expect(()=>guestExec({kind:'sftp',target:'user'},['bash'])).toThrow()
  expect(guestFailure({kind:'podman',target:'api'},'container is not running')).toMatch(/Start the container/)
  if(process.platform==='win32'){
    expect(guestExec({kind:'wsl',target:'Debian'},['python3','-I','-']).args)
      .toEqual(['--distribution','Debian','--cd','~','--exec','python3','-I','-'])
  }
  vi.stubEnv('PATH',dirname(process.execPath))
  try {expect(()=>guestExec({kind:'docker',target:'app'},['python3'])).toThrow(/PATH/)}
  finally {vi.unstubAllEnvs()}
})

it.runIf(process.env.SXCLAW_TEST_PYTHON)('relays full-duplex binary streams, rejects stale sessions and closes active sockets',async()=>{
  const echo=createServer(socket=>{socket.on('error',()=>{});socket.pipe(socket)})
  echo.listen(0,'127.0.0.1')
  await once(echo,'listening')
  let active=true
  try{
    const address=echo.address()
    if(!address||typeof address==='string')throw Error('echo server')
    const spec={client:process.env.SXCLAW_TEST_PYTHON!,args:['-I','-u','-c',bridgeProgram(address.port)]}
    const relay=await forwardGuest(spec,()=>active)
    try{
      const sockets=await Promise.all([1,2,3].map(async()=>{
        const socket=connect(relay.port,'127.0.0.1')
        const payload=randomBytes(262145)
        socket.write(payload)
        await new Promise<void>((resolve,reject)=>{
          let n=0
          socket.on('error',reject)
          socket.on('data',(chunk:Buffer)=>{
            if(!payload.subarray(n,n+chunk.length).equals(chunk))reject(Error('data corruption'))
            n+=chunk.length
            if(n===payload.length)resolve()
          })
        })
        return socket
      }))
      active=false
      const denied=connect(relay.port,'127.0.0.1')
      await once(denied,'close')
      const closed=sockets.map(socket=>once(socket,'close'))
      relay.stop()
      await Promise.all(closed)
      await expect(forwardGuest(spec,()=>active)).rejects.toThrow(/disconnected/)
    }finally{relay.stop()}
  }finally{echo.close()}
},20000)

it.runIf(process.platform==='win32')('uses the selected WSL engine for both interactive and binary protocols',()=>{
  for(const kind of ['docker','podman'] as const){
    const endpoint={kind,distribution:'Ubuntu-24.04',target:'web-1'}
    const cli=guestExec(endpoint,['python3','-I','-'])
    expect(cli.args).toEqual(['--distribution','Ubuntu-24.04','--cd','~','--exec',kind,'exec','-i','web-1','python3','-I','-'])
    expect(guestExec(endpoint,['/bin/sh'],true).args).toContain('-it')
    expect(()=>guestExec({...endpoint,distribution:'--system'},['/bin/sh'])).toThrow()
  }
})
