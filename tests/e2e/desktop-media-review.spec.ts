import { pickDropdown } from './custom-select'
import {handleOperatorProbe} from './operator-probe-fixture'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, expect, test } from 'playwright/test'
import { closeApp, enterApp, launchApp } from './harness'

test('desktop task plays a game, fixes a setting and reports on sampled video and downloaded notes', async () => {
  test.setTimeout(300_000)
  const directory = await mkdtemp(join(tmpdir(), 'sxclaw-media-'))
  const filename = 'lesson-notes.txt'
  const notes = 'Lab notes: freeze the frame before comparing the two colors.'
  const comment = 'The second example helped me compare the two colors.'
  const title = 'SXCLAW media lab'
  let step = 0
  let focusRecoveries = 0
  let verifiedNotes = false
  let verifiedComment = false
  let verifiedFrames = false
  const server = createServer(async (req, res) => {
    if (req.url === '/lesson') {
      res.setHeader('Content-Type', 'text/html')
      res.end(`<title>${title}</title><main>
      <button onclick="document.title='Score 1 · ${title}';this.textContent='Score 1'">Collect a star</button>
      <p id="error">Preview disabled</p><button onclick="document.title='Preview restored · ${title}';document.querySelector('#error').textContent='Preview restored'">Enable preview</button>
      <video controls muted width="500" height="260"></video><button onclick="document.querySelector('video').play();document.title='Lesson playing · ${title}'">Play lesson</button>
      <details><summary>Description and comments</summary><a href="/notes">Download lesson notes</a><p>${comment}</p></details>
      </main><script>const canvas=document.createElement('canvas');canvas.width=500;canvas.height=260;
      const ctx=canvas.getContext('2d');let tick=0;function paint(){ctx.fillStyle=tick++%2?'#078e91':'#cf4919';ctx.fillRect(0,0,500,260);ctx.fillStyle='white';ctx.fillRect(tick%450,80,42,42)}
      paint();document.querySelector('video').srcObject=canvas.captureStream(12);setInterval(paint,90);</script>`)
      return
    }
    if (req.url === '/notes') {res.setHeader('Content-Disposition','attachment; filename="'+filename+'"');res.end(notes);return}
    res.setHeader('Content-Type','application/json')
    if (req.url?.endsWith('/models')) {res.end(JSON.stringify({data:[{id:'fixture-vision',capabilities:['vision','tools']}]}));return}
    if (!req.url?.endsWith('/chat/completions')) {res.writeHead(404);res.end();return}
    let body=''
    for await (const chunk of req) body += chunk.toString()
    const request=JSON.parse(body)
    if(await handleOperatorProbe(request,res)) return
    const last=String(request.messages.filter((m:{role:string})=>m.role==='tool').at(-1)?.content ?? '')
    const id=/Found \[(\d+)\]/u.exec(last)?.[1]
    const buttons:Record<number,string>={2:'Collect a star',4:'Enable preview',6:'Play lesson',9:'Description and comments',12:'Download lesson notes'}
    const outcomes:Record<number,string>={3:'Score 1',5:'Preview restored',7:'Lesson playing'}
    let name='task_complete'
    const args:Record<string,unknown>={reasoning:'Check the visible test result.',expected_state:{summary:'Inspect test state',predicates:[]}}
    // A live model can reselect its window when another app gains focus. This
    // deterministic provider must also request that action through the operator.
    if (step >= 2 && focusRecoveries < 2 && /focus a permitted window|active window changed|control is stale|no UIA element matches/i.test(last)) {
      focusRecoveries++
      step -= [3,5,7,10,13].includes(step) ? 2 : 1
      res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'refocus'+focusRecoveries,type:'function',function:{
        name:'focus_window',arguments:JSON.stringify({title_substring:title,reasoning:'Return to the selected lesson window and inspect its controls again.',expected_state:{summary:'Focus lesson',predicates:[{kind:'focus_is',target:'chrome'}]}})
      }}]},finish_reason:'tool_calls'}]}))
      return
    }
    step++
    if (step===1) {name='focus_window';args.title_substring=title;args.expected_state={summary:'Focus fixture',predicates:[{kind:'focus_is',target:'chrome'}]}}
    else if (buttons[step]) {name='find_element';args.description=buttons[step]}
    else if ([3,5,7,10,13].includes(step)) {
      name='element_click';args.element_id=id
      const predicate=outcomes[step]?{kind:'window_title',target:outcomes[step]}:step===10?{kind:'element_exists',target:'Download lesson notes'}:{kind:'file_exists',target:join(directory,filename)}
      args.expected_state={summary:'Verify action',predicates:[predicate]}
    } else if(step===8){name='screenshot';args.interval_ms=450}
    else if(step===11){name='read_text'}
    else if(step===14){name='read_file_head';args.path=join(directory,filename);args.max_bytes=2048}
    else if(step===15){verifiedNotes=last.includes(notes);args.summary=verifiedNotes && verifiedComment && verifiedFrames ? 'Score 1. Preview restored. '+notes+' A visible viewer wrote: '+comment : 'Incomplete media checks.'}
    if(step===9) {
      const images=request.messages.flatMap((m:{content:unknown})=>Array.isArray(m.content)?m.content.filter(p=>p.type==='image_url').map(p=>p.image_url.url):[])
      verifiedFrames=images.length>=3 && new Set(images.slice(-3)).size>1 && body.includes('Video sample 3')
    }
    if(step===12)verifiedComment=last.includes(comment)
    res.end(JSON.stringify({choices:[{message:{role:'assistant',tool_calls:[{id:'a'+step,type:'function',function:{name,arguments:JSON.stringify(args)}}]},finish_reason:'tool_calls'}]}))
  })
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const address=server.address()
  if(!address||typeof address==='string')throw Error('Missing fixture port')
  const origin='http://127.0.0.1:'+address.port
  const browser=await chromium.launch({channel:'chrome',headless:false,args:['--force-renderer-accessibility']})
  const running=await launchApp()
  try {
    const tab=await browser.newPage()
    const cdp=await tab.context().newCDPSession(tab)
    const {targetInfo}=await cdp.send('Target.getTargetInfo')
    const { browserContextId } = targetInfo
    await cdp.send('Browser.setDownloadBehavior', {
      behavior: 'allow', downloadPath: directory, ...(browserContextId ? { browserContextId } : {})
    })
    await tab.goto(origin+'/lesson')
    const page=running.page
    await enterApp(page)
    await page.locator('.composer-toolbar').getByRole('button',{name:'Set up a model',exact:true}).click()
    const library=page.locator('.model-setup-dialog')
    await library.getByRole('button',{name:'Local API',exact:true}).click()
    const form=page.locator('.provider-connection')
    await form.getByLabel('Display name',{exact:true}).fill('Media qualification')
    await form.getByLabel('Base URL',{exact:true}).fill(origin+'/v1')
    await form.getByLabel(/Default model/).fill('fixture-vision')
    await form.getByRole('button',{name:'Save securely'}).click()
    await library.getByRole('button',{name:'Close model setup'}).click()
    const draft=page.locator('.op-composer textarea')
    await page.getByRole('button',{name:'Computer Use',exact:true}).click()
    const panel=page.getByRole('region',{name:'Desktop task'})
    await panel.locator('summary',{hasText:'Check a signed-in account'}).click()
    for(const service of ['Gmail','YouTube','WhatsApp']) {
      await panel.getByRole('button',{name:service,exact:true}).click()
      await expect(draft).toHaveValue(new RegExp(service))
    }
    await draft.fill('Use my browser to test the game, fix the preview and review this lesson')
    await page.locator('.op-toolbar').getByRole('button', {name:'Model', exact:true}).click()
    await page.getByRole('option').filter({hasText:'fixture-vision'}).first().click()
    await expect(page.locator('.op-toolbar .ap-select-value')).toContainText('fixture-vision')
    await panel.getByRole('button', {name:'Selected apps',exact:true}).click()
    await panel.getByText('More settings',{exact:true}).click()
    await panel.getByRole('checkbox',{name:'Chrome',exact:true}).check()
    await panel.getByText('Limits & instructions', {exact:true}).click()
    await pickDropdown(panel.getByLabel('Approvals'), '1')
    await draft.press('Enter')
    await page.locator('.approval-actions .primary-button').click()
    await expect(page.locator('.computer-chat-status')).toContainText(notes,{timeout:135000})
    expect(verifiedNotes && verifiedComment && verifiedFrames).toBe(true)
    await expect(tab.locator('#error')).toHaveText('Preview restored')
    expect(await tab.locator('video').evaluate((el:HTMLVideoElement)=>!el.paused && el.currentTime>0)).toBe(true)
    expect(await readFile(join(directory,filename),'utf8')).toBe(notes)
    await page.locator('summary',{hasText:'Task report'}).click()
    await expect(page.locator('.op-log pre')).toContainText('read file head')
    await expect(page.locator('.op-log pre')).toContainText(comment)
    const reportPath = join(directory, 'task-report.txt')
    await running.app.evaluate(({session}, path) => {
      session.defaultSession.once('will-download', (_event, download) => download.setSavePath(path))
    }, reportPath)
    await page.getByRole('button',{name:'Save report'}).click()
    await expect.poll(() => readFile(reportPath, 'utf8').catch(() => '')).toContain(comment)
  } finally {await closeApp(running);await browser.close();server.closeAllConnections();server.close();await rm(directory,{recursive:true,force:true})}
})
