import { createServer } from 'node:http'
import { once } from 'node:events'
import { it, expect, vi } from 'vitest'
import { BrowserWorker } from '@openassist/browser'
import { browserJourney, runJourney } from './code-browser-journey'

const steps = browserJourney.parse([{action:'click',id:'save'},{action:'visible',id:'saved'}])
it('does not click when a control disappears during approval', async () => {
  let ready = true
  const url = 'http://localhost:3000/'
  const worker = {
    currentUrl: url, faultCount: 0, click: vi.fn(),
    visible: async (selector: string) => ready && selector === 'button#save'
  }
  await expect(runJourney(worker as unknown as BrowserWorker, url, steps, new AbortController().signal,
    async () => { ready = false }, vi.fn())).rejects.toThrow(/no longer visible/)
  expect(worker.click).not.toHaveBeenCalled()
})
it('requires every requested final result to remain visible together',async () => {
  let clicked = false
  let savedChecks = 0
  const target = 'http://localhost:3001/'
  const worker = {
    currentUrl:target, faultCount:0, click:async () => { clicked = true },
    visible:async (selector:string) => selector === 'button#save' ||
      (clicked && (selector === '#complete' || (selector === '#saved' && ++savedChecks <= 2)))
  }
  const checks = browserJourney.parse([...steps,{action:'visible',id:'complete'}])
  await expect(runJourney(worker as unknown as BrowserWorker,target,checks,new AbortController().signal,
    async()=>{},vi.fn())).rejects.toThrow(/Check #saved/)
})
it('rejects raw selectors, arbitrary form values and unchecked interactions', () => {
  for (const invalid of [[], steps.slice(0,1), [{action:'fill',id:'field',value:'hello'},steps[1]],
    [{action:'click',id:'button, #other'},steps[1]], [steps[1],steps[1]], [...steps,...steps,...steps,...steps,...steps,...steps]]) {
    expect(browserJourney.safeParse(invalid).success).toBe(false)
  }
})
it('requires a fresh loopback page before starting a test',async () => {
  const createDriver = vi.fn()
  const worker = new BrowserWorker({createDriver})
  for (const url of ['https://example.org:4433/','http://localhost/','http://user@localhost:3000/','http://localhost.example.org:3000/']) {
    await expect(worker.openLocalTest(url)).rejects.toThrow(/fresh browser/)
  }
  expect(createDriver).not.toHaveBeenCalled()
})

it.runIf(process.env.SXCLAW_TEST_REAL_BROWSER === '1')('checks permission, blocks stale success and limits redirects and fields in Chromium',async () => {
  let forwarded = 0
  const other = createServer((_,res) => { forwarded++; res.end() })
  other.listen(0,'127.0.0.1')
  await once(other,'listening')
  const origin = (server: typeof other) => {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error('Missing test port')
    return 'http://127.0.0.1:' + address.port
  }
  const server = createServer((req,res) => {
    if (req.url === '/redirect') {
      res.writeHead(302,{Location:origin(other)})
      return res.end()
    }
    res.setHeader('Content-Type','text/html')
    res.end('<title>Test page</title><input type="password" id="password"><button id="save" onclick="document.querySelector(\'#saved\').hidden=false;setTimeout(()=>document.querySelector(\'#saved\').hidden=true,150)">Submit</button><p id="saved" hidden>OK</p>')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const worker = new BrowserWorker()
  const target = origin(server)
  const controller = new AbortController()
  try {
    await worker.openLocalTest(target)
    await expect(worker.openLocalTest(target)).rejects.toThrow(/fresh browser/)
    await expect(worker.type('input#password','example')).rejects.toThrow(/password/)
    await expect(runJourney(worker,target,[steps[0]!,{action:'visible',id:'save'}],controller.signal,async()=>{},vi.fn())).rejects.toThrow(/hidden/)
    const click = vi.spyOn(worker,'click')
    await expect(runJourney(worker,target,steps,controller.signal,async()=>{ throw Error('revoked') },vi.fn())).rejects.toThrow('revoked')
    expect(click).not.toHaveBeenCalled()
    await expect(runJourney(worker,target,steps,controller.signal,async()=>{},vi.fn())).rejects.toThrow(/disappeared|visible/)
    expect(click).toHaveBeenCalledTimes(1)
    await expect(worker.open(target + '/redirect')).rejects.toThrow()
    expect(forwarded).toBe(0)
    expect(worker.faultCount).toBeGreaterThan(0)
  } finally {
    await worker.close()
    for (const app of [server,other]) { app.closeAllConnections(); app.close() }
  }
},60_000)
