import { it, expect, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import type { ActionRequest, ActionResult } from './types'
import { Mission, milestones, pcDiagnosticTopics, type MissionProgress } from './mission'
import { OperatorLoop } from './orchestrator'
import { ActuationLease } from './lease'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'

it.each(['native','json'] as const)('interrupts identical observation loops and resumes with user guidance via %s', async actions=>{
  const host=new FixtureDesktopHost({id:'repeat',description:'Test',width:20,height:20,windows:[]})
  const lease=new ActuationLease()
  lease.acquire('repeat')
  let turns=0
  const askClarification=vi.fn(async()=>'Check the answer and finish.')
  const statuses:string[]=[]
  const received:string[]=[]
  const adapter: ModelAdapter={
    id:'local', label:'fixture', baseUrl:'local',listModels: async()=>[],
    async *streamChat(req) {
      received.push(JSON.stringify(req.messages))
      turns++
      const name=turns<=4?'calculate':'task_complete'
      const args=name==='calculate'
        ? {operation:'sum',values:[3,4],expected_state:{summary:'Total',predicates:[]},reasoning:'Check the result'}
        : {summary:'7'}
      if(actions==='json') yield {type:'text_delta',text:JSON.stringify({name,arguments:args})}
      else yield {type:'tool_call_delta',index:0,id:'repeat'+turns,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:actions==='json'?'stop':'tool_calls'}
    }
  }
  const result=await new OperatorLoop().run({
    host,lease,sessionId:'repeat',task:'Calculate the sum of 3 and 4',adapter,model:'local',
    autonomyLevel:3,operatorCapabilities:{actions,vision:false},maxSteps:7,maxDurationMs:30000,
    physical:{width:20,height:20},isPaused:()=>false,signal:new AbortController().signal,
    sleep:async()=>{},audit:new AuditChain(),acl:new AppAccessControl(),askClarification,
    onStatus:s=>statuses.push(s.state)
  })
  expect(statuses).toContain('recovering')
  expect(askClarification).toHaveBeenCalledOnce()
  expect(received[3]).toContain('same information')
  expect(received[4]).toContain('Check the answer and finish.')
  expect(result.status).toBe('completed')
})

it('preserves quoted instructions and separates ordered English and Hinglish goals', () => {
  expect(milestones('Write "open then close" and then save aur phir check')).toEqual(['Write "open then close"', 'save', 'check'])
  expect(milestones('Compare a, b and c')).toHaveLength(1)
  expect(milestones('1. Open\n2. Check')).toEqual(['1. Open', 'Check'])
  expect(new Mission('Calculate a sum').missing()).toMatch(/computation/)
})

it.each(['json', 'native'] as const)('rejects stale evidence and resumes a two-goal task via %s', async actions => {
  const host = new FixtureDesktopHost({id:'goals', description:'Test', width:20, height:20, windows:[]})
  const task = 'Calculate the sum of 3 and 4, then calculate their product'
  const points: MissionProgress[] = []
  async function run(resume?: MissionProgress) {
    const lease = new ActuationLease()
    lease.acquire('goals')
    let i = 0
    const turns = resume ? ['task_complete','calculate','task_complete'] : ['calculate','task_complete','task_complete','task_failed']
    const received: string[] = []
    const adapter: ModelAdapter = {
      id:'local',label:'local',baseUrl:'fixture',listModels:async()=>[],
      async *streamChat(req) {
        received.push(JSON.stringify(req.messages))
        const name = turns[i++] ?? 'task_failed'
        const args = name === 'calculate' ? {operation:resume?'product':'sum',values:[3,4],expected_state:{summary:'Result', predicates:[]},reasoning:'Check'}
          : {summary:resume?'12':'7',reason:'Interrupt'}
        if (actions === 'json') yield {type:'text_delta',text:JSON.stringify({name,arguments:args})}
        else yield {type:'tool_call_delta',index:0,id:'c'+i,name,argumentsDelta:JSON.stringify(args)}
        yield {type:'finish',reason:actions==='json'?'stop':'tool_calls'}
      }
    }
    const result = await new OperatorLoop().run({
      host,task,lease,sessionId:'goals',adapter,model:'local',autonomyLevel:3,signal:new AbortController().signal,
      operatorCapabilities:{actions,vision:false},maxSteps:6,maxDurationMs:30000,physical:{width:20,height:20},
      isPaused:()=>false,onStatus:()=>{},sleep:async()=>{},audit:new AuditChain(),acl:new AppAccessControl(),
      ...(resume ? {resumeProgress:resume} : {}),checkpoint:async point=>{points.push(point)}
    })
    return {result,received}
  }
  const first = await run()
  expect(first.result.status).toBe('failed')
  expect(first.received[2]).toContain('Goal 2/2')
  expect(first.received[3]).toContain('Verify the requested computation')
  expect(points.at(-1)?.completed).toBe(1)
  const second = await run(points.at(-1))
  expect(second.result.status).toBe('completed')
  expect(second.received[0]).toContain('Resume at goal 2')
  expect(second.received).toHaveLength(3)
  expect(points.at(-1)?.verifiedBy).toEqual(['calculate (A)','calculate (A)'])
})

it('runs a background team without touching desktop APIs, even for a vision-capable provider', async () => {
  const host = new FixtureDesktopHost({id:'worker', description:'No screen', width:20,height:20,windows:[]})
  let calls = 0
  const restricted = new Proxy(host, { get() { calls++; throw Error('Unexpected desktop access') } })
  const lease = new ActuationLease()
  lease.acquire('worker')
  let i = 0
  const adapter: ModelAdapter = {
    id:'worker',label:'fixture',baseUrl:'local',listModels:async()=>[],
    async *streamChat(request) {
      const tools = request.tools?.map(tool => tool.name) ?? []
      if (tools.includes('key') || tools.includes('screenshot') || request.messages.some(m=>typeof m.content!=='string')) throw Error('Unexpected desktop context')
      const name = ['screenshot','team_work','task_complete'][i++] ?? 'task_failed'
      const args = name === 'task_complete' ? {summary:'Checked'} : {operation:'start',reasoning:'Review',expected_state:{summary:'Finished',predicates:[]}}
      yield {type:'tool_call_delta',index:0,id:'c'+i,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const result = await new OperatorLoop().run({host:restricted, task:'Read an article',model:'worker',adapter,lease,sessionId:'worker',
    operatorCapabilities:{vision:true,actions:'native'},backgroundOnly:true,maxSteps:5,maxDurationMs:20000,signal:new AbortController().signal,
    teamWork:async()=>({ok:true,note:'Verified result'}),physical:{width:100,height:100},autonomyLevel:3,
    isPaused:()=>false,onStatus:()=>{},audit:new AuditChain(),acl:new AppAccessControl()})
  expect(result.status).toBe('completed')
  expect(calls).toBe(0)
  expect(i).toBe(3)
})

function checkedAction(mission:Mission,name:string,args:Record<string,unknown>,ok=true) {
  const request:ActionRequest={name, arguments:args, expectedState:{summary:'Result',predicates:[]}, reasoning:'Check'}
  const result={ok,name,evidenceTier:ok?'A':null} as ActionResult
  mission.record(request,result,false)
}

const repairAction: ActionRequest = {
  name: 'element_click', arguments: { element_id: 'setting' },
  expectedState: { summary: 'Check setting', predicates: [] }, reasoning: 'Apply approved change'
}
const repairResult = { name: repairAction.name, ok: true, evidenceTier: 'B' } as ActionResult

it.each([
  ['Mera PC slow hai isko theek karo', 'health'],
  ['WiFi nahi chal raha', 'network'],
  ['Mera app hang ho gaya', 'unresponsive'],
  ['Chrome is not responding', 'unresponsive'],
  ['My laptop is running out of space', 'storage'],
  ['Troubleshoot my PC battery', 'power'],
  ['Fix my display drivers on Windows', 'display,drivers']
])('matches local troubleshooting for %s', (task, expected) => {
  expect(pcDiagnosticTopics(task)).toEqual(expected.split(','))
})

it.each([
  'Check the time on my PC', 'Fix my network code', 'Repair my Windows project',
  'Write "repair my laptop"', 'Search for a tutorial on how to fix WiFi', 'Open my health spreadsheet',
  'Fix errors in my document', 'Open the Windows settings app', 'Calculate the sum of 1 and 2',
  'Fix a typo on my desktop', 'Check my PC for duplicate files', 'Explain how desktop diagnostics work'
])('leaves ordinary desktop work independent of PC diagnostics for %s', task => {
  expect(pcDiagnosticTopics(task)).toEqual([])
  expect(new Mission(task).beforeAction(repairAction, true)).toBeNull()
})

it('keeps the health-check template read-only and does not accept unrelated evidence', () => {
  const mission = new Mission('Run a PC health check. Explain any issues and skipped checks. Do not change anything.')
  checkedAction(mission, 'calculate', { operation: 'sum', values: [2, 3] })
  expect(mission.missing()).toContain('health')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'health' })
  expect(mission.beforeAction(repairAction, true)).toContain('read-only')
  expect(mission.missing()).toBeNull()
})

it('requires a baseline before changing the PC and a strong matching sample after the last change', () => {
  const mission = new Mission('Diagnose and fix issues on my PC. Check PC health first. Only use safe, reversible changes. Recheck the same issues and report what changed.')
  const diagnostic = { ...repairAction, name: 'desktop_diagnostics', arguments: { topic: 'health' } }
  expect(mission.instruction()).toContain('desktop_diagnostics for health')
  expect(mission.beforeAction(diagnostic, false)).toBeNull()
  expect(mission.beforeAction(repairAction, true)).toContain('baseline')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'storage' })
  expect(mission.beforeAction(repairAction, true)).toContain('health')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'health' })
  expect(mission.beforeAction(repairAction, true)).toBeNull()
  expect(mission.missing('Fixed')).toMatch(/not been verified/)
  expect(mission.missing('Fixed, no issues remain')).toMatch(/not been verified/)
  expect(mission.missing('No issue could be reproduced. No changes made.')).toBeNull()
  mission.record(repairAction, repairResult, true)
  checkedAction(mission, 'desktop_diagnostics', { topic: 'resources' })
  checkedAction(mission, 'read_text', {})
  expect(mission.missing('Fixed')).toContain('Repeat desktop_diagnostics for health')
  mission.record(diagnostic, { ...repairResult, evidenceTier: 'C' }, false)
  expect(mission.missing('Fixed')).toContain('Repeat')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'health' })
  expect(mission.missing('Rechecked')).toBeNull()
  mission.record(repairAction, repairResult, true)
  expect(mission.missing()).toContain('Repeat')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'health' })
  checkedAction(mission, 'desktop_diagnostics', { topic: 'health' }, false)
  expect(mission.missing('Fixed')).toContain('Repeat')
})

it('rejects a failed change as a repair and does not retain baselines across goals or resume', () => {
  const task = 'Diagnose the network on my PC, then fix it'
  const mission = new Mission(task)
  checkedAction(mission, 'desktop_diagnostics', { topic: 'network' })
  expect(mission.missing('Adapter checked')).toBeNull()
  mission.finish('Adapter checked', false)
  expect(mission.beforeAction(repairAction, true)).toContain('network')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'network' })
  const restored = new Mission(task, mission.snapshot(3, 'desktop_diagnostics', false))
  expect(restored.beforeAction(repairAction, true)).toContain('network')
  mission.record(repairAction, { ...repairResult, ok: false, evidenceTier: null }, true)
  expect(mission.missing('Fixed')).toContain('Repeat')
  checkedAction(mission, 'desktop_diagnostics', { topic: 'network' })
  expect(mission.missing('Fixed')).toMatch(/not been verified/)
  expect(mission.missing('Unresolved. Adapter still down.')).toBeNull()
})

it.each(['notepad.exe','chrome.exe'])('blocks premature input, applies one change and rechecks it in %s', async (exe) => {
  const host = new FixtureDesktopHost({
    id: 'repair', description: 'Reversible local setting', width: 100, height: 100,
    windows: [{
      hwnd: 5, pid: 50, exe, className: 'Fixture', title: 'Paused',
      rect: { x: 0, y: 0, width: 100, height: 100 }, visible: true, elevated: false, cloaked: false,
      elements: [{
        id: 'setting', name: 'Resume', role: 'Button', automationId: 'resume', className: 'Button',
        rect: { x: 5, y: 5, width: 50, height: 20 }, enabled: true, isPassword: false, value: '',
        onClick: [{ kind: 'set_window_title', hwnd: 5, title: 'Running' }]
      }]
    }]
  })
  const lookup = vi.spyOn(host, 'findElements')
  if (exe === 'chrome.exe') lookup.mockResolvedValueOnce([])
  const acl = new AppAccessControl([], [exe])
  acl.grant(exe, 'full', false)
  const lease = new ActuationLease()
  lease.acquire('repair')
  const history: string[] = []
  const turns = ['find_element', 'element_click', 'desktop_diagnostics', 'element_click', 'task_complete', 'desktop_diagnostics', 'task_complete']
  const adapter: ModelAdapter = {
    id: 'local', label: 'fixture', baseUrl: 'local', listModels: async () => [],
    async *streamChat(request) {
      const name = turns[history.length] ?? 'task_failed'
      history.push(JSON.stringify(request.messages))
      const predicates = name === 'element_click' ? [{ kind: 'window_title', target: 'Running' }] : []
      const args = name === 'task_complete' ? { summary: 'Checked' } : {
        ...name === 'find_element' ? { description: 'Resume' } : name === 'element_click' ? { element_id: 'setting' } : { topic: 'health' },
        reasoning: 'Check setting', expected_state: { summary: 'Check', predicates }
      }
      yield { type: 'tool_call_delta', index: 0, id: 'op' + history.length, name, argumentsDelta: JSON.stringify(args) }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
  const result = await new OperatorLoop().run({
    host, acl, lease, sessionId: 'repair', task: 'Fix my PC', adapter, model: 'local', autonomyLevel: 3,
    operatorCapabilities: { actions: 'native', vision: false }, maxSteps: 8, maxDurationMs: 20000,
    physical: { width: 100, height: 100 }, signal: new AbortController().signal, isPaused: () => false,
    execVector: async () => ({ code: 0, stdout: '[]', stderr: '' }), askUser: async () => 'continue',
    sleep: async () => {}, onStatus: () => {}, audit: new AuditChain()
  })
  expect(history[2]).toContain('No input was sent. Run desktop_diagnostics for health')
  expect(lookup.mock.calls.filter(([query]) => query === 'Resume')).toHaveLength(exe === 'chrome.exe' ? 2 : 1)
  expect(host.calls.filter(call => call.action === 'element_click')).toHaveLength(1)
  expect(history[5]).toContain('Repeat desktop_diagnostics for health')
  expect(history[6]).toContain('freeMemoryChangeBytes')
  expect(result.status).toBe('completed')
})

it('keeps per-topic and per-goal checks separate',()=>{
  const mission=new Mission('Run desktop diagnostics for storage and power, then scan the project for duplicate files')
  checkedAction(mission,'desktop_diagnostics',{topic:'power'})
  expect(mission.missing()).toMatch(/storage/)
  checkedAction(mission,'desktop_diagnostics',{topic:'storage'})
  expect(mission.missing()).toBeNull()
  mission.finish('Done',false)
  checkedAction(mission,'workspace_survey',{duplicates:false})
  expect(mission.missing()).toMatch(/duplicates enabled/)
  checkedAction(mission,'workspace_survey',{duplicates:true})
  expect(mission.missing()).toBeNull()
  checkedAction(mission,'workspace_survey',{duplicates:true},false)
  expect(mission.missing()).toMatch(/duplicates enabled/)
})

it('requires local numerical checks and refuses a mismatched scalar claim',()=>{
  const mission = new Mission('Calculate a sum, then calculate a statistical summary')
  checkedAction(mission,'calculate',{operation:'sum',values:[1,2,3]})
  expect(mission.missing('8')).toMatch(/differs/)
  expect(mission.missing('6')).toBeNull()
  mission.finish('6',false)
  checkedAction(mission,'calculate',{operation:'median',values:[2,3,1]})
  expect(mission.missing()).toMatch(/operation summary/)
  checkedAction(mission,'calculate',{operation:'summary',values:[2,3,1]})
  expect(mission.missing()).toBeNull()
  mission.finish('Done',false)
  expect(mission.summaries.at(-1)).toContain('median 2')
})

it('project discovery cannot substitute for running an approved project',()=>{
  const mission=new Mission('Build the project')
  checkedAction(mission,'project_tasks',{})
  expect(mission.missing()).toMatch(/not run/)
  checkedAction(mission,'project_run',{task_id:'test'})
  expect(mission.missing()).toBeNull()
})

it.each(['Send a message to the test contact', 'Use my browser to send the message to the local test contact'])(
  'distinguishes a draft from a delivery, and a blind wait from a checked receipt for %s', task => {
  const mission = new Mission(task)
  checkedAction(mission, 'element_click', {})
  checkedAction(mission, 'fill_field', {})
  checkedAction(mission, 'read_text', {})
  expect(mission.missing('Message sent')).toMatch(/Delivery is unverified/)
  expect(mission.missing('Done')).toMatch(/Delivery is unverified/)
  checkedAction(mission, 'key', { combo:'ctrl+enter' })
  checkedAction(mission, 'wait', { ms:500 })
  expect(mission.missing('Delivered')).toMatch(/Do not send/)
  checkedAction(mission, 'read_text', {})
  expect(mission.missing('Sent')).toBeNull()
  mission.requireFreshProof()
  expect(mission.missing('Sent')).toMatch(/unverified/)
})

it('preserves repetitions and verifies a statistics tool call against the original list',()=>{
  const mission=new Mission('Calculate a statistical summary locally for these values: 6, -1, 7, 6')
  checkedAction(mission,'calculate',{operation:'summary',values:[6,-1,7]})
  expect(mission.missing()).toMatch(/omitted/)
  checkedAction(mission,'calculate',{operation:'summary',values:[6,-1,7,8]})
  expect(mission.missing()).toMatch(/changed/)
  checkedAction(mission,'calculate',{operation:'summary',values:[6,7,-1,6]})
  expect(mission.missing()).toBeNull()
})
