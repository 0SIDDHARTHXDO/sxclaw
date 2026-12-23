import {debianGuest} from './debian-guest'
import {test,expect} from 'playwright/test'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {closeApp,enterApp,enterCode,launchApp,openFolder} from './harness'
import {buildFixtureVsixFrom} from './vsix-fixture'

test('SSH forwards an isolated extension host, debugs a Node project, and returns to the original window',async({},info)=>{
  const root=process.env.SXCLAW_SSH_LAB!
  const id=process.env.SXCLAW_SSH_PROJECT!
  test.skip(!root || !id,'Start using the disposable SSH lab')
  const identity=process.env.SXCLAW_QA_GUEST_KEY
  test.setTimeout(identity ? 720000 : 210000)
  const local=join(root,'local'), remote=join(root,id), extension=join(root,'extension'), profile=join(root,'client')
  for(const dir of [local,remote,extension,profile])await mkdir(dir)
  await writeFile(join(local,'package.json'),'{}')
  await writeFile(join(remote,'price.js'),'exports.total=(qty, price)=>qty*price\n')
  await writeFile(join(remote,'orders.js'),"const {total}=require('./price')\nconst amount=total(6,7)\nconsole.log(amount)\nrequire('node:fs').writeFileSync(__dirname+'/result.txt',String(amount))\n")
  await writeFile(join(extension,'package.json'),JSON.stringify({name:identity?'order-debug-'+id:'order-debug',publisher:'sxlab',version:'1.0.0',engines:{vscode:'^1.100.0'},
    activationEvents:['*'],extensionKind:['workspace'],main:'./index.js',displayName:'Order debugger'}))
  await writeFile(join(extension,'index.js'),`
    const vscode=require('vscode'),fs=require('node:fs'),path=require('node:path')
    exports.activate=async ctx=>{
      const folder=vscode.workspace.workspaceFolders?.[0]
      if(!folder || path.basename(folder.uri.fsPath)!=='${id}')return
      const file=name=>path.join(folder.uri.fsPath,name)
      const note=s=>fs.appendFileSync(file('events.log'),s+'\\n')
      note('activated '+vscode.version)
      try{
        const uri=vscode.Uri.file(file('orders.js'))
        const doc=await vscode.workspace.openTextDocument(uri)
        await vscode.window.showTextDocument(doc)
        const output=vscode.window.createOutputChannel('Orders')
        output.appendLine('Checking the invoice')
        vscode.debug.addBreakpoints([new vscode.SourceBreakpoint(new vscode.Location(uri,new vscode.Position(2,0)))])
        ctx.subscriptions.push(vscode.debug.registerDebugAdapterTrackerFactory('*',{
          createDebugAdapterTracker(session){return {
            async onDidSendMessage(event){
              if(event.type!=='event'||event.event!=='stopped')return
              try{
                const threadId=event.body.threadId
                const frames=await session.customRequest('stackTrace',{threadId})
                const frame=frames.stackFrames[0]
                const value=await session.customRequest('evaluate',{expression:'amount',frameId:frame.id,context:'watch'})
                note(event.body.reason+' '+path.basename(frame.source.path)+':'+frame.line+' amount='+value.result)
                await session.customRequest('continue',{threadId})
              }catch(e){note('adapter '+e.message)}
            }
          }}
        }))
        const launched=await vscode.debug.startDebugging(folder,{type:'pwa-node',request:'launch',name:'Order total',program:file('orders.js'),
          runtimeExecutable:process.execPath,console:'internalConsole',cwd:folder.uri.fsPath})
        note('launched '+launched)
      }catch(e){note('error '+e.message)}
    }
  `)
  const archive=buildFixtureVsixFrom(extension,join(root,'order.vsix'))
  const port=process.env.SXCLAW_QA_SSH_PORT!
  await writeFile(join(profile,'ssh_known_hosts'),'[127.0.0.1]:'+port+' '+process.env.SXCLAW_QA_SSH_HOSTKEY+'\n')
  const guest=identity ? debianGuest(identity,profile,id,port) : null
  if(guest)await info.attach('Linux guest',{body:await guest.prepare(remote),contentType:'text/plain'})
  const running=await launchApp({profile,env:{OPENASSIST_E2E_WORKSPACE:local}})
  const {page,app}=running
  const events=()=>guest ? guest.read('events.log') : readFile(join(remote,'events.log'),'utf8').catch(()=>'(waiting for host)')
  try{
    await enterApp(page)
    await page.evaluate(()=>window.desktopApi.workspace.choose())
    const trust=page.locator('.trust-bar-state')
    if(await trust.getAttribute('data-trust')!=='trusted') await trust.click()
    await enterCode(page); await openFolder(page,local)
    await page.getByRole('tab',{name:'Terminal',exact:true}).click()
    await page.getByRole('button',{name:'Remote',exact:true}).click()
    const form=page.getByRole('form',{name:'Remote terminal'})
    await form.getByLabel('Remote target').fill('tester@127.0.0.1')
    await form.getByLabel('Port',{exact:true}).fill(port)
    if(identity){
      await app.evaluate(({dialog},key)=>{
        dialog.showOpenDialog=async()=>({canceled:false,filePaths:[key]})
      },identity)
      await form.getByLabel('Choose SSH key').check()
    }
    await form.getByRole('button',{name:'Connect',exact:true}).click()
    await expect(page.locator('.code-term-host .xterm:visible')).toContainText(guest?'tester@':'Remote session 1',{timeout:guest?60000:25000})
    await page.getByRole('button',{name:'Remote files'}).click()
    const browser=page.getByRole('dialog',{name:'SSH files'})
    const open=browser.getByRole('button',{name:'Extensions & debug'})
    await expect(open).toBeDisabled()
    await browser.getByRole('button',{name:id,exact:true}).click()
    await app.evaluate(({dialog},file)=>{
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})
      let reviews=0
      const original=dialog.showMessageBox
      dialog.showMessageBox=((parent:Electron.BrowserWindow,options:Electron.MessageBoxOptions)=>
        options?.title!=='Remote workspace' ? original(parent,options) :
        Promise.resolve({response:options.detail?.includes('Upload and install order.vsix') && reviews++===0 ? 0 : 1,checkboxChecked:false})) as typeof original
    },archive)
    await expect(open).toBeEnabled()
    const install=browser.getByRole('button',{name:'Install VSIX on server…'})
    await install.click()
    await expect(install).toBeEnabled()
    expect(await readFile(join(root,'received.vsix')).catch(()=>null)).toBeNull()
    await install.click()
    const awaitWorkspace = async () => {
      await expect.poll(async()=>{
        if(!await browser.isVisible()) return 'opened'
        const status=await browserStatus(page)
        if(await browser.locator('footer [data-error=true]').isVisible())return status
        return ''
      },{timeout:guest?310000:105000}).toBeTruthy()
      if(await browser.isVisible())throw Error('SSH workspace: '+await browserStatus(page))
    }
    await awaitWorkspace()
    if(!guest)expect((await readFile(join(root,'received.vsix'))).equals(await readFile(archive))).toBe(true)
    for (const run of [1,2]) {
      if(run===2){
        if(guest)await guest.reset()
        else await writeFile(join(remote,'result.txt'),'awaiting another run')
        await page.getByRole('button',{name:'Remote files'}).click()
        await browser.getByRole('button',{name:id,exact:true}).click()
        await open.click()
        await awaitWorkspace()
      }
      if(guest){
        // The workbench has its own trust decision after SXCLAW's approval.
        // Only select it in the disposable project built for this test.
        const trustGuest = async () => app.evaluate(async({BrowserWindow,WebContentsView},folder)=>{
          const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView|undefined
          if(!view)return ''
          return view.webContents.executeJavaScript("("+ (function(id:string){
            if(!location.hostname.startsWith('127.0.0.1'))return ''
            const dialog=document.querySelector('.monaco-dialog-box, .monaco-dialog-modal-block')
            const label=dialog?.textContent || ''
            const trust=[...document.querySelectorAll<HTMLElement>('.monaco-dialog-box .monaco-button, .monaco-dialog-modal-block .monaco-button')]
              .find(button=>/yes.{0,15}trust/i.test(button.innerText))
            if(trust && (label.includes(id) || new URL(location.href).searchParams.get('folder')==='/home/tester/'+id)){
              trust.click()
              return 'trusted'
            }
            if(document.querySelector('.monaco-workbench') && document.body.innerText.toLowerCase().includes(id)){
              const allow=[...document.querySelectorAll<HTMLElement>('.workspace-trust-buttons .monaco-button')]
                .find(button=>/^trust\b/i.test(button.innerText.trim()) && !/parent/i.test(button.innerText))
              if(allow){ allow.click(); return 'trusted' }
              const review=document.getElementById('sx-review-trust')
              if(review && !document.querySelector('.workspace-trust-buttons')){review.click();return 'reviewing'}
            }
            return label.slice(0,250)
          }).toString()+")("+JSON.stringify(folder)+")")
        },id)
        const snapshot=async()=>app.evaluate(async({BrowserWindow,WebContentsView})=>{
          const view=BrowserWindow.getAllWindows()[0]?.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView|undefined
          if(!view)return ''
          return (await view.webContents.capturePage()).toPNG().toString('base64')
        })
        let last=''
        for(let i=0;i<50;i++){
          if ([0,8,25,45].includes(i)) {
            const shot=await snapshot()
            if(shot)await writeFile(info.outputPath('guest-'+run+'-'+i+'.png'),Buffer.from(shot,'base64'))
          }
          const status=await trustGuest()
          if(status && status!==last) console.log('Guest workspace dialog',status)
          last=status
          if(status==='trusted' || (i%6===0 && (await events()).split('activated').length>run))break
          await page.waitForTimeout(800)
        }
      }
      await expect.poll(async()=>(await events()).split('breakpoint orders.js:3 amount=42').length-1,{timeout:guest?240000:65000}).toBe(run)
      await expect.poll(()=>guest ? guest.read('result.txt') : readFile(join(remote,'result.txt'),'utf8').catch(()=>''),{timeout:20000}).toBe('42')
      expect(await readFile(join(local,'result.txt'),'utf8').catch(()=>null)).toBeNull()
      expect(await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().length)).toBe(1)
      const result=await app.evaluate(async({BrowserWindow,WebContentsView})=>{
        const view=BrowserWindow.getAllWindows()[0]!.contentView.children.find(c=>c instanceof WebContentsView) as Electron.WebContentsView
        return view.webContents.executeJavaScript("document.getElementById('sx-return').click(); true")
      })
      expect(result).toBe(true)
      await expect.poll(()=>app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0]!.contentView.children.length)).toBe(0)
    }
  }finally{
    await info.attach('Debugger',{body:await events(),contentType:'text/plain'})
    if(await browserStatus(page))console.log(await browserStatus(page))
    await closeApp(running)
  }
})
async function browserStatus(page:import('playwright/test').Page){
  return page.locator('.sx-ssh-files[open] footer [role=status]').first().textContent({timeout:400}).catch(()=>'')
}
