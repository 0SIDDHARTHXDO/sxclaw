import { test, expect } from 'playwright/test'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdtemp, rm, readFile, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, isAbsolute } from 'node:path'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { parse } from 'yaml'
import { launchApp, enterApp, closeApp } from './harness'

// No public upload or machine certificate changes. Only the updater partition routes to this loopback server.
test('Windows client verifies a staged HTTPS update, rejects corrupt data and hands off the exact file', async ({},info)=>{
  const next=process.env.SXCLAW_QA_NEXT_RELEASE
  const tls=process.env.SXCLAW_QA_LOCAL_TLS
  test.skip(!next || !tls || !process.env.SXCLAW_PACKAGED_EXECUTABLE || process.platform!=='win32')
  test.setTimeout(720000)
  const feed=await readFile(join(next!,'latest.yml'))
  const meta=parse(feed.toString('utf8'),{maxAliasCount:0})
  expect(meta.version).toMatch(/^\d+\.\d+\.\d+$/)
  const file='SXCLAW-Setup-'+meta.version+'-x64.exe'
  expect(meta.path).toBe(file)
  expect(meta.files[0].url).toBe(file)
  const path=join(next!,file)
  const size=(await stat(path)).size
  expect(size).toBe(meta.files[0].size)
  const cert=await readFile(join(tls!,'localhost.crt'))
  const key=await readFile(join(tls!,'localhost.key'))
  const pin=cert.toString('ascii').replace(/\s/g,'')
  const requests:string[]=[]
  let corrupt=true
  const server=createServer({cert,key,minVersion:'TLSv1.2'},(req,res)=>{
    const url=new URL(req.url!,'https://127.0.0.1')
    requests.push(url.pathname)
    res.setHeader('Cache-Control','no-store')
    if(url.pathname==='/updates/windows/latest.yml') return res.end(feed)
    if(url.pathname!=='/updates/windows/'+file){res.writeHead(404);return res.end()}
    res.writeHead(200,{'content-length':size,'content-type':'application/octet-stream'})
    // Same length as the real installer, but flip a bit so length checking alone cannot pass.
    const stream=createReadStream(path)
    if(corrupt) stream.once('data',chunk=>{if(Buffer.isBuffer(chunk))chunk[0]=chunk[0]!^1})
    stream.on('error',()=>res.destroy())
    res.once('close',()=>stream.destroy())
    stream.pipe(res)
  })
  const cache=await mkdtemp(join(tmpdir(),'sxclaw-private-https-'))
  try {
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)})
    const origin='https://127.0.0.1:'+(server.address() as AddressInfo).port
    const running=await launchApp({env:{LOCALAPPDATA:cache}})
    try {
      const {page,app}=running
      const version=await app.evaluate(({session,app,shell},{origin,pin})=>{
        const updates=session.fromPartition('electron-updater',{cache:false})
        updates.webRequest.onBeforeRequest({urls:['https://sxclawai.com/updates/windows/*']},(req,cb)=>{
          cb({redirectURL:origin+new URL(req.url).pathname})
        })
        updates.setCertificateVerifyProc((req,cb)=>{
          if(req.hostname!=='127.0.0.1') return cb(-3)
          // This one-time leaf certificate belongs only to the test server.
          cb(req.certificate.data.replace(/\s/g,'')===pin ? 0 : -2)
        })
        shell.openPath=async path=>{(globalThis as {stagedPath?:string}).stagedPath=path;return 'QA intercepted handoff'}
        return app.getVersion()
      },{origin,pin})
      await enterApp(page)
      const status=()=>page.evaluate(async()=>{
        const r=await window.desktopApi.app.checkUpdates('status')
        if(!r.ok)throw Error(r.error.message)
        return r.data
      })
      const check=await page.evaluate(async()=>{
        const r=await window.desktopApi.app.checkUpdates()
        window.dispatchEvent(new Event('sxclaw:update-checked'))
        if(!r.ok)throw Error(r.error.message)
        return r.data
      })
      expect(check.phase,JSON.stringify(requests)).toBe('available')
      expect(check.version).toBe(meta.version)
      expect(check.releaseNotes?.trim()).toBe(meta.releaseNotes.trim())
      const download=page.getByRole('button',{name:'Download update'})
      if(!await download.isVisible())await page.locator('.release-update-button').click()
      await download.click()
      await expect.poll(async()=> (await status()).message,{timeout:240000}).toMatch(/verification failed/i)
      expect((await status()).phase).toBe('available')
      expect(requests.filter(x=>x.endsWith('.exe')).length).toBeGreaterThan(0)
      corrupt=false
      await download.click()
      await expect.poll(async()=> (await status()).phase,{timeout:240000}).toBe('ready')
      await page.screenshot({path:info.outputPath('private-ready.png')})
      await page.getByRole('button',{name:/Close SXCLAW and open installer/i}).click()
      const handoff=()=>app.evaluate(()=>(globalThis as {stagedPath?:string}).stagedPath)
      await expect.poll(handoff).toMatch(/\.exe$/i)
      const downloaded=(await handoff())!
      const rel=relative(cache,downloaded)
      expect(!isAbsolute(rel) && !rel.startsWith('..')).toBe(true)
      const digest=createHash('sha512')
      for await(const chunk of createReadStream(downloaded))digest.update(chunk)
      expect(digest.digest('base64')).toBe(meta.sha512)
      expect((await stat(downloaded)).size).toBe(size)
      const receipt={client:version,candidate:meta.version,size,sha512:meta.sha512,requests,corruptionRejected:true,handoffIntercepted:true}
      console.log(JSON.stringify(receipt))
      await info.attach('staged-check',{body:JSON.stringify(receipt),contentType:'application/json'})
    } finally {await closeApp(running)}
  } finally {
    server.closeAllConnections()
    server.close()
    await rm(cache,{recursive:true,force:true,maxRetries:5,retryDelay:300})
  }
})
