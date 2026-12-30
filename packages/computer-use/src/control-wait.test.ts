import { afterEach, expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { ensureReviewFocus, readForeground, waitForDesktop } from './control-wait'
import { CompositeDesktopHost } from './composite-host'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'
import type { UiElement } from './types'

afterEach(() => vi.restoreAllMocks())

const field: UiElement = {
  id: 'field', name: 'Project title', role: 'ControlType.Edit', automationId: 'project', className: 'Edit',
  rect: { x: 5, y: 10, width: 60, height: 20 }, enabled: true, isPassword: false, value: '',
  hwnd: 5, pid: 50, exe: 'chrome.exe', offscreen: false
}

async function setup() {
  const host = new FixtureDesktopHost({
    id: 'forms', description: 'Local QA form', width: 100, height: 100,
    windows: [{ hwnd: 5, pid: 50, exe: 'chrome.exe', className: 'Chrome', title: 'Local QA',
      rect: { x: 0, y: 0, width: 100, height: 100 }, visible: true, elevated: false, cloaked: false,
      elements: [field] }]
  })
  const acl = new AppAccessControl([], ['chrome.exe'])
  acl.grant('chrome.exe', 'full', false)
  const lease = new ActuationLease()
  lease.acquire('forms')
  const controller = new AbortController()
  const front = acl.applyToWindow((await host.listWindows())[0]!)
  let now = 0
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const input = { host, acl, lease, signal: controller.signal, sessionId: 'forms', isPaused: () => false, maxDurationMs: 60000 }
  const sleep = async (duration: number) => { now += duration }
  const progress = vi.fn()
  const wait = (args: Record<string, unknown>) => waitForDesktop(input, front, { ms: 3000, ...args }, sleep, progress)
  return { host, input, front, wait, progress, sleep, controller }
}

it('checks the live foreground without substituting another window during a switch', async () => {
  const {host,front,input,sleep,progress} = await setup()
  const list = vi.spyOn(host,'listWindows')
  const native = vi.fn(async () => front as typeof front | null)
  const composite = new CompositeDesktopHost(Object.assign(host,{foregroundWindow:native}),async () => host.capturePrimary())
  const result = await waitForDesktop({...input,host:composite},front,
    {ms:3000,until_control:field.name},sleep,progress)
  expect(result.control?.name).toBe(field.name)
  expect(native.mock.calls.length).toBeGreaterThanOrEqual(4)
  native.mockResolvedValueOnce(null).mockResolvedValueOnce({...front,cloaked:true})
  expect(await readForeground(composite)).toBeUndefined()
  expect(await readForeground(composite)).toBeUndefined()
  expect(list).not.toHaveBeenCalled()
})

it('reacts promptly on a long deadline and backs off if the window stays idle', async () => {
  const {host, input, front, sleep, progress} = await setup()
  const watch = () => waitForDesktop({...input, maxDurationMs: 3600000}, front,
    {ms: 3600000, until_text:'Ready'}, sleep, progress)
  const scan = vi.spyOn(host,'readText').mockImplementation(async () => Date.now() >= 90 ? 'Ready' : 'Pending')
  expect((await watch()).ok).toBe(true)
  expect(Date.now()).toBe(100)
  scan.mockClear().mockImplementation(async () => Date.now() > 60000 ? 'Ready' : 'Pending')
  expect((await watch()).ok).toBe(true)
  expect(scan.mock.calls.length).toBeLessThan(24)
})

it('recovers the pinned browser on a same-title focus switch without replaying input', async () => {
  const {host, input, front} = await setup()
  const other = {...front, hwnd: 27, pid: 270}
  vi.spyOn(host, 'listWindows').mockResolvedValueOnce([other,front]).mockResolvedValue([front,other])
  const focus = vi.spyOn(host,'focusWindow').mockResolvedValue({ok:true,note:'focused'})
  expect(await ensureReviewFocus(input, front, undefined)).toBe('restored')
  expect(focus).toHaveBeenCalledExactlyOnceWith(front.title, front)
  expect(host.calls.filter(c => ['key','type','element_click'].includes(c.action))).toEqual([])
})

it.each([{pid:999},{title:'Different tab'},{exe:'other.exe'},{elevated:true},{cloaked:true},{visible:false}])(
  'does not restore a stale, replaced or hidden window %j', async change => {
    const {host, input, front} = await setup()
    vi.spyOn(host,'listWindows').mockResolvedValue([{...front,hwnd:20},{...front,...change}])
    const focus = vi.spyOn(host,'focusWindow')
    expect(await ensureReviewFocus(input,front,undefined)).toBe('changed')
    expect(focus).not.toHaveBeenCalled()
  })

it('stops on changed review scope, pause or abort without switching windows',async () => {
  const {host,input,front,controller} = await setup()
  const focus = vi.spyOn(host,'focusWindow')
  vi.spyOn(host,'listWindows').mockResolvedValue([{...front,hwnd:8},front])
  expect(await ensureReviewFocus({...input,pauseRevision:()=>3},front,2)).toBe('changed')
  expect(await ensureReviewFocus({...input,isPaused:()=>true},front,undefined)).toBe('changed')
  controller.abort()
  await expect(ensureReviewFocus(input,front,undefined)).rejects.toThrow()
  expect(focus).not.toHaveBeenCalled()
})

it('waits through disabled and moving targets, ignoring a duplicate static label and ephemeral host IDs', async () => {
  const { host, wait } = await setup()
  const clicks = vi.spyOn(host, 'invokeElement')
  vi.spyOn(host, 'findElements').mockImplementation(async () => [
    { ...field, role: 'ControlType.Text' },
    { ...field, id: String(Date.now()), enabled: Date.now() >= 500,
      rect: { ...field.rect, x: Date.now() < 800 ? 4 : 5 } }
  ])
  const result = await wait({ until_control: field.name })
  expect(result.ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1100)
  expect(result.control?.id).toBe(String(Date.now()))
  expect(clicks).not.toHaveBeenCalled()
})

it('does not mistake another window or a misspelled label for progress disappearing', async () => {
  const { host, wait, front } = await setup()
  vi.spyOn(host, 'listWindows').mockImplementation(async () =>
    Date.now() >= 250 && Date.now() < 1250 ? [{ ...front, pid: 80 }] : [front])
  vi.spyOn(host, 'findElements').mockImplementation(async () => {
    expect(Date.now() < 250 || Date.now() >= 1250).toBe(true)
    return Date.now() === 0 ? [field] : []
  })
  expect((await wait({ until_gone: field.name })).ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1550)
  expect((await wait({ until_gone: 'Misspelled' })).ok).toBe(false)
})

it.each(['text', 'control'])('does not credit a manual %s change across a pause', async mode => {
  const { host, input, front, sleep, progress } = await setup()
  vi.spyOn(host, 'readText').mockImplementation(async () => Date.now() ? 'User typed' : 'Waiting')
  vi.spyOn(host, 'findElements').mockImplementation(async () => Date.now() ? [] : [field])
  const result = await waitForDesktop({ ...input, pauseRevision: () => Number(Date.now() > 0) },
    front, { ms: 2000, ...(mode === 'text' ? { text_changes: true } : { until_gone: field.name }) }, sleep, progress)
  expect(result.ok).toBe(false)
})

it('restarts the stability interval after pause and keeps the original deadline', async () => {
  const { host, input, wait, progress } = await setup()
  input.isPaused = () => Date.now() >= 300 && Date.now() < 1500
  vi.spyOn(host, 'findElements').mockImplementation(async () => {
    expect(input.isPaused()).toBe(false)
    return [field]
  })
  expect((await wait({ until_control: 'project' })).ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1800)
  expect(progress).toHaveBeenCalledWith(expect.stringMatching(/^Paused/))
  input.isPaused = () => Date.now() < 4000
  expect((await wait({ ms: 1000, until_control: 'project' })).ok).toBe(false)
})

it('supports wall clock waits but rejects ambiguous, expired and out-of-budget targets', async () => {
  const { wait } = await setup()
  for (const until_time of ['00:30','1970-01-01T00:00:00Z','1970-01-01T00:03:00Z']) {
    expect((await wait({ until_time })).ok).toBe(false)
  }
  expect((await wait({ until_time: '1970-01-01T05:30:02+05:30' })).ok).toBe(true)
  expect(Date.now()).toBe(2000)
  expect((await wait({ until_control: 'Next', until_text: 'Ready' })).ok).toBe(false)
})

it('stops during a scan and rejects ambiguous controls or protected fields', async () => {
  const { host, wait, controller } = await setup()
  const find = vi.spyOn(host, 'findElements')
  find.mockResolvedValueOnce([field, { ...field, id: 'other' }])
  expect((await wait({ until_control: field.name })).note).toMatch(/ambiguous/)
  find.mockResolvedValueOnce([{ ...field, isPassword: true }])
  expect((await wait({ until_control: field.name })).ok).toBe(false)
  find.mockImplementationOnce(async () => { controller.abort(); return [field] })
  await expect(wait({ until_control: field.name })).rejects.toThrow()
})

it.each(['json', 'native', 'denied', 'stale', 'interrupted', 'invented', 'readback', 'protected'] as const)(
  'runs an approved form through the operator and rejects invalid input (%s)', async mode => {
    const { input, host, sleep, front } = await setup()
    const fillField = vi.fn(async () => mode !== 'readback')
    const askUser = vi.fn(async () => mode === 'denied' ? null : 'continue')
    const calls: string[] = []
    let revision = 0
    if (mode === 'protected') vi.spyOn(host, 'findElements').mockResolvedValue([{ ...field, isPassword: true }])
    const adapter: ModelAdapter = {
      id: 'mock', label: 'fixture', baseUrl: 'local', listModels: async () => [],
      async *streamChat(req) {
        const name = ['wait', 'fill_field', 'task_complete'][calls.length] ?? 'task_failed'
        calls.push(name)
        if (name === 'fill_field') {
          if (mode === 'interrupted') revision++
          if (mode === 'stale') vi.spyOn(host, 'listWindows').mockResolvedValue([{ ...front, pid: 99 }])
        }
        const base = { reasoning: 'Prepare draft', expected_state: { summary: 'Field verified', predicates: [] } }
        const args = name === 'wait' ? { ...base, ms: 3000, until_control: field.name }
          : name === 'fill_field' ? { ...base, element_id: field.id, text: mode === 'invented' ? 'Unrequested' : 'Aurora' }
          : name === 'task_complete' ? { summary: 'Verified' } : { reason: 'End of fixture' }
        if (mode === 'json') {
          expect(req.tools).toBeUndefined()
          yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
          yield { type: 'finish', reason: 'stop' }
        } else {
          yield { type: 'tool_call_delta', index: 0, id: 't' + calls.length, name, argumentsDelta: JSON.stringify(args) }
          yield { type: 'finish', reason: 'tool_calls' }
        }
      }
    }
    const result = await new OperatorLoop().run({
      ...input, host: Object.assign(host, { fillField }), adapter, model: 'local', task: 'Fill Project title with Aurora',
      operatorCapabilities: { vision: false, actions: mode === 'json' ? 'json' : 'native' },
      audit: new AuditChain(), autonomyLevel: 3, maxSteps: 5, physical: { width: 100, height: 100 },
      sleep, onStatus: () => {}, askUser, pauseRevision: () => revision
    })
    const allowed = mode === 'native' || mode === 'json'
    expect(result.status === 'completed').toBe(allowed)
    expect(fillField).toHaveBeenCalledTimes(allowed || mode === 'readback' ? 1 : 0)
    if (allowed) {
      expect(askUser).toHaveBeenCalledTimes(1)
      expect(fillField).toHaveBeenCalledWith('field', 'Aurora', 5)
      expect(result.evidenceTiers).toContain('A')
    }
  }
)

it('waits for stable success and reports which of multiple outcomes appeared', async()=>{
  const {host,wait}=await setup()
  vi.spyOn(host,'readText').mockImplementation(async()=>Date.now()<250?'Completed':Date.now()<500?'Processing':'Export ready')
  const result=await wait({until_any:['Completed','Export ready'],fail_on_text:['Export failed'],stable_ms:500})
  expect(result.note).toContain('option 2')
  expect(Date.now()).toBeGreaterThanOrEqual(1000)
})
it('rejects an error shown beside a success banner and never accepts ambiguous outcome settings',async()=>{
  const {host,wait}=await setup()
  vi.spyOn(host,'readText').mockResolvedValue('Completed yesterday. Export failed')
  const result=await wait({until_any:['Completed','Export ready'],fail_on_text:['Disk full','Export failed']})
  expect(result.ok).toBe(false)
  expect(result.note).toContain('Error condition 2')
  expect((await wait({until_any:['Ready','ready']})).ok).toBe(false)
  expect((await wait({until_time:'2029-01-01',fail_on_text:['error']})).ok).toBe(false)
})
it('discards text captured during a switch to another window',async()=>{
  const {host,wait,front}=await setup()
  vi.spyOn(host,'readText').mockResolvedValue('Done')
  vi.spyOn(host,'listWindows').mockResolvedValueOnce([front]).mockResolvedValue([{...front,hwnd:240}])
  expect((await wait({until_text:'Done'})).ok).toBe(false)
})

it('refocuses once during a reply wait and reads only fresh samples from the reviewed window', async () => {
  const {host, input, front, sleep, progress} = await setup()
  const second = {...front, hwnd: 7}
  let restored = false
  vi.spyOn(host, 'listWindows').mockImplementation(async () =>
    Date.now() === 0 || restored ? [front, second] : [second, front])
  const focus = vi.spyOn(host, 'focusWindow').mockImplementation(async () => {
    restored = true
    return {ok: true, note: 'restored'}
  })
  const read = vi.spyOn(host, 'readText').mockImplementation(async () => {
    expect(Date.now() === 0 || restored).toBe(true)
    return 'Reply received'
  })
  const result = await waitForDesktop(input, front, {ms:3000, until_any:['Reply received'], stable_ms:400}, sleep, progress, front)
  expect(result.ok).toBe(true)
  expect(focus).toHaveBeenCalledExactlyOnceWith(front.title, front)
  expect(read.mock.calls.length).toBeGreaterThanOrEqual(3)
  expect(Date.now()).toBeGreaterThanOrEqual(950)
})

it.each(['unreviewed', 'paused', 'other app', 'wrong target', 'repeated switch'])(
  'does not take over a reply wait after %s', async mode => {
    const {host, input, front, sleep, progress} = await setup()
    const other = {...front, hwnd:7, exe:mode === 'other app' ? 'editor.exe' : front.exe}
    const focus = vi.spyOn(host, 'focusWindow').mockResolvedValue({ok:false, note:'lost focus'})
    vi.spyOn(host, 'listWindows').mockResolvedValue([other, front])
    const read = vi.spyOn(host, 'readText')
    const target = mode === 'unreviewed' ? null : mode === 'wrong target' ? other : front
    const result = await waitForDesktop({...input, pauseRevision: () => mode === 'paused' && Date.now() >= 250 ? 1 : 0},
      front, {ms:2000, until_any:['Reply received']}, sleep, progress, target)
    expect(result.ok).toBe(false)
    expect(focus).toHaveBeenCalledTimes(mode === 'repeated switch' ? 1 : 0)
    expect(read).not.toHaveBeenCalled()
  })

it('invalidates a control found across a foreground change', async () => {
  const {host, front, wait} = await setup()
  vi.spyOn(host, 'listWindows').mockResolvedValueOnce([front]).mockResolvedValue([{...front,hwnd:7}])
  vi.spyOn(host, 'findElements').mockResolvedValue([field])
  const result = await wait({until_control: field.name})
  expect(result.ok).toBe(false)
  expect(result.control).toBeUndefined()
})

it.each(['native', 'json', 'interrupted', 'switched', 'secure'] as const)(
  'inspects labels only in a stable, allowed window (%s)', async mode => {
    const {input, host, front, sleep} = await setup()
    let revision = 0
    const inspectControls = vi.fn(async () => {
      if (mode === 'interrupted') revision++
      if (mode === 'switched') vi.spyOn(host, 'listWindows').mockResolvedValue([{...front, title:'Another tab'}])
      return [
        {name:'Print report', role:'Button', enabled:false, value:'never-include-value', id:'never-include-id'},
        {name:'Export report', role:'Button', enabled:true}
      ]
    })
    const focusedElement = vi.fn(async () => ({...field, isPassword: mode === 'secure'}))
    const calls:string[] = []
    const adapter:ModelAdapter = {
      id:'local',label:'fixture',baseUrl:'local',listModels:async()=>[],
      async *streamChat(req) {
        calls.push(JSON.stringify(req.messages))
        const name = calls.length===1 ? 'read_text' : 'task_failed'
        const args = calls.length===1
          ? {mode:'controls',query:'report',reasoning:'List controls',expected_state:{summary:'Buttons',predicates:[]}}
          : {reason:'End of fixture'}
        if (mode === 'json') {
          yield {type:'text_delta',text:JSON.stringify({name,arguments:args})}
          yield {type:'finish',reason:'stop'}
        } else {
          yield {type:'tool_call_delta',index:0,id:'test'+calls.length,name,argumentsDelta:JSON.stringify(args)}
          yield {type:'finish',reason:'tool_calls'}
        }
      }
    }
    await new OperatorLoop().run({
      ...input, host:new CompositeDesktopHost(Object.assign(host,{inspectControls,focusedElement}),
        () => host.capturePrimary()),adapter,model:'local',
      task:'List visible buttons', operatorCapabilities:{vision:false,actions:mode==='json'?'json':'native'},
      audit:new AuditChain(),autonomyLevel:3,maxSteps:3,physical:{width:100,height:100},
      sleep,onStatus:()=>{},pauseRevision:()=>revision
    })
    expect(inspectControls).toHaveBeenCalledTimes(mode === 'secure'?0:1)
    expect(calls[1]).toBeDefined()
    expect(calls.join('')).not.toContain('never-include')
    if (mode === 'native' || mode === 'json') {
      expect(inspectControls).toHaveBeenCalledWith('report',front.hwnd)
      expect(calls[1]).toContain('Export report')
      expect(calls[1]).toContain('Print report')
      expect(calls[1]).toContain('disabled')
    } else {
      expect(calls.join('')).not.toContain('Export report')
      expect(calls.join('')).not.toContain('Print report')
    }
  }
)

it('waits for the full reply instead of reporting the first streamed character', async()=>{
  const {host,wait}=await setup()
  const read=vi.spyOn(host,'readText')
  for(const text of ['Waiting','H','He','Hel','Hello']) read.mockResolvedValueOnce(text)
  read.mockResolvedValue('Hello')
  const res=await wait({text_changes:true})
  expect(res.ok).toBe(true)
  expect(res.note).toContain('Hello')
  expect(read.mock.calls.length).toBeGreaterThanOrEqual(6)
})
it('never accepts a match in a different tab of the same reviewed browser',async()=>{
  const {input,front,host,sleep,progress}=await setup()
  vi.spyOn(host,'listWindows').mockResolvedValue([{...front,title:'unrelated tab'}])
  const read=vi.spyOn(host,'readText').mockResolvedValue('Ready')
  const r=await waitForDesktop(input,front,{ms:1000,until_text:'Ready'},sleep,progress,front)
  expect(r.ok).toBe(false)
  expect(read).not.toHaveBeenCalled()
})
it('discards observations if a correction arrives during capture',async()=>{
  const {input,front,host,sleep,progress}=await setup()
  let correction=false
  vi.spyOn(host,'readText').mockImplementation(async()=>{correction=true;return 'Ready'})
  const r=await waitForDesktop({...input,guidanceWaiting:()=>correction},front,{ms:1000,until_text:'Ready'},sleep,progress,front)
  expect(r.ok).toBe(false)
  expect(r.note).not.toContain('Ready')
})
