import { expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/providers'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'
import { probeJsonActions } from './operator-compatibility'
import { ResearchSources } from './research-sources'
import { WorkflowPractice } from './workflow-learning'
import { PersistentSkillStore, type SkillRecord } from './skills'

it('qualifies JSON using the actual random receipt and requires a finished response', async () => {
  for (const scenario of ['valid', 'wrong', 'partial']) {
    const adapter: ModelAdapter = {
      id: 'fixture',
      label: 'fixture',
      baseUrl: 'local',
      listModels: async () => [],
      async *streamChat(req) {
        const prompt = String(req.messages[0]?.content)
        const data = JSON.parse(prompt.slice(prompt.indexOf('{')))
        if (scenario === 'wrong') data.arguments.receipt = 'not-the-probe'
        yield { type: 'text_delta', text: JSON.stringify(data) }
        if (scenario !== 'partial') yield { type: 'finish', reason: 'stop' }
      }
    }
    expect(await probeJsonActions(adapter, 'test', new AbortController().signal)).toBe(scenario === 'valid')
  }
})

it('completes a managed job with a text-only provider, without forwarding tools or images', async () => {
  let turns = 0
  const runFileJob = vi.fn(async () => ({
    done: 34,
    reused: 12,
    failures: 0,
    excluded: 1,
    report: 'inventory.json'
  }))
  const adapter: ModelAdapter = {
    id: 'text',
    label: 'text',
    baseUrl: 'local',
    listModels: async () => [],
    async *streamChat(req) {
      expect(req.tools).toBeUndefined()
      expect(req.messages.every((m) => typeof m.content === 'string')).toBe(true)
      const prompt = String(req.messages[0]?.content)
      expect(prompt).toContain('"name":"workspace_batch"')
      expect(prompt).not.toContain('"name":"left_click"')
      const call =
        ++turns === 1
          ? {
              name: 'workspace_batch',
              arguments: {
                mode: 'index',
                reasoning: 'Index this folder',
                expected_state: { summary: 'Inventory exists', predicates: [] }
              }
            }
          : { name: 'task_complete', arguments: { summary: '34 files indexed' } }
      yield { type: 'text_delta', text: JSON.stringify(call) }
      yield { type: 'finish', reason: 'stop' }
    }
  }
  const lease = new ActuationLease()
  lease.acquire('text')
  const result = await new OperatorLoop().run({
    sessionId: 'text',
    task: 'Index my project',
    model: 'generic-text',
    adapter,
    operatorCapabilities: { vision: false, actions: 'json' },
    host: new FixtureDesktopHost({ id: 'text', description: 'Test', width: 40, height: 40, windows: [] }),
    acl: new AppAccessControl(),
    audit: new AuditChain(),
    lease,
    autonomyLevel: 3,
    runFileJob,
    askUser: async () => 'continue',
    maxSteps: 4,
    maxDurationMs: 10000,
    signal: new AbortController().signal,
    physical: { width: 40, height: 40 },
    isPaused: () => false,
    onStatus: () => {},
    sleep: async () => {}
  })
  expect(runFileJob).toHaveBeenCalledTimes(1)
  expect(result.status).toBe('completed')
  expect(result.evidenceTiers).toContain('A')
})

it('finds literal phrases across source pages and provides stable review offsets', () => {
  const sources = new ResearchSources()
  for (let i = 0; i < 19; i++) sources.capture('Page ' + i, 'Test string [a+b] in source ' + i)
  const first = sources.find('[A+B]')
  expect(first).toContain('"next":16')
  const last = sources.find('[a+b]', 16)
  expect(last).toContain('"source_id":19')
  expect(last).toContain('"next":null')
  expect(sources.review(19, 12)).toContain('[a+b]')
  expect(() => sources.find('')).toThrow()
})

it('reuses verified action names and quarantines repeatedly unsuccessful recipes', () => {
  const rows = new Map<string, SkillRecord>()
  const store = new PersistentSkillStore({
    list: () => Array.from(rows.values()),
    get: (id) => rows.get(id) ?? null,
    upsert: (row) => {
      rows.set(row.id, row)
    },
    remove: (id) => rows.delete(id),
    setStatus: (id, status) => {
      rows.set(id, { ...rows.get(id)!, status })
    },
    recordTrial: (id, success) => {
      const s = rows.get(id)!
      rows.set(id, { ...s, successCount: s.successCount + Number(success), trialCount: s.trialCount + 1 })
    }
  })
  const allowed = new Set(['list_windows', 'research_capture'])
  function practice(status: string, evidence: string) {
    const p = new WorkflowPractice('Research a private request for person X', ['chrome.exe'], store)
    p.observe('list_windows', true, 'D')
    p.observe('research_capture', true, evidence)
    p.observe('private literal', true, evidence)
    p.finish(status)
  }
  practice('completed', 'D')
  practice('aborted', 'A')
  expect(rows.size).toBe(0)
  practice('completed', 'A')
  const hint = () => new WorkflowPractice('compare prices', ['chrome.exe'], store).hints(allowed)
  expect(hint()).toContain('research_capture')
  expect(JSON.stringify([...rows.values()])).not.toContain('person X')
  expect(new WorkflowPractice('compare prices', ['other.exe'], store).hints(allowed)).toBe('')
  for (let i = 0; i < 3; i++) practice('failed', 'A')
  expect(hint()).toBe('')
})

it.each(['native','json'] as const)('recovers from an unavailable predicate with a %s text model', async actions => {
  const host = new FixtureDesktopHost({
    id:'controls', description:'Chrome', width:100, height:100, windows:[{
      hwnd:90, pid:12, exe:'chrome.exe', title:'Chrome', className:'Chrome',
      rect:{x:0,y:0,width:100,height:100}, visible:true, elevated:false, cloaked:false, elements:[]
    }]
  })
  const keys = vi.spyOn(host, 'key')
  let turns = 0
  const adapter: ModelAdapter = {
    id:'fixture', label:'fixture', baseUrl:'local', listModels: async () => [],
    async *streamChat(request) {
      const catalog = JSON.stringify(request.tools ?? request.messages[0]?.content)
      expect(catalog).toContain('element_enabled')
      expect(catalog).not.toContain('http_ok')
      if (++turns === 2) expect(JSON.stringify(request.messages)).toContain('Unsupported check process_running')
      const name = turns === 1 ? 'browser_page' : turns === 2 ? 'list_windows' : 'task_complete'
      const args = turns === 3 ? {summary:'Chrome is open'} : {
        direction:'down', reasoning:'Check window', expected_state:{
          summary:'Browser open', predicates:[{kind:turns === 1 ? 'process_running' : 'window_exists', target:'chrome.exe'}]
        }
      }
      if (actions === 'json') yield {type:'text_delta',text:JSON.stringify({name,arguments:args})}
      else yield {type:'tool_call_delta',index:0,id:'turn-'+turns,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:actions === 'json' ? 'stop' : 'tool_calls'}
    }
  }
  const lease = new ActuationLease()
  lease.acquire('check')
  const result = await new OperatorLoop().run({
    sessionId:'check',task:'Check if Chrome is open',model:'fixture',host,adapter,
    operatorCapabilities:{vision:false,actions}, acl:new AppAccessControl(), audit:new AuditChain(),
    lease,autonomyLevel:3,maxSteps:4,maxDurationMs:10000,signal:new AbortController().signal,
    physical:{width:100,height:100},isPaused:()=>false,onStatus:()=>{},sleep:async()=>{}
  })
  expect(result.status).toBe('completed')
  expect(turns).toBe(3)
  expect(keys).not.toHaveBeenCalled()
})
