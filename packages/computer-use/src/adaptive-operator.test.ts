import { expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/providers'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'
import { probeJsonActions } from './operator-compatibility'
import { ResearchSources } from './research-sources'
import { applicableWorkflows, WorkflowPractice } from './workflow-learning'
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

function workflowStore() {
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
  return { rows, store }
}

it('scopes demonstration receipts to the instructions, control and account, then forgets them',()=>{
  const {store,rows}=workflowStore()
  const learn=(role='button',note='Use A4 paper')=>new WorkflowPractice('repeat this workflow',['editor.exe'],store,'owner',[{exe:'editor.exe',role}],note)
  const allowed=new Set(['find_element','element_click'])
  for (const tier of ['D','A','A']) {
    const p=learn()
    p.observe('find_element',true,'D')
    p.observe('element_click',true,tier)
    p.finish('completed')
    if(tier==='D') expect(rows.size).toBe(0)
  }
  expect([...rows.values()][0]?.status).toBe('validated')
  expect(learn().hints(allowed)).toContain('element_click')
  expect(learn('link').hints(allowed)).toBe('')
  expect(learn('button','Use Letter').hints(allowed)).toBe('')
  expect(JSON.stringify([...rows.values()])).not.toMatch(/editor.exe|Use A4 paper/)
  WorkflowPractice.forgetDemonstrations(store,'someone-else')
  expect(rows.size).toBe(1)
  WorkflowPractice.forgetDemonstrations(store,'owner')
  expect(rows.size).toBe(0)
})

it('reuses verified action names and quarantines repeatedly unsuccessful recipes', () => {
  const { rows, store } = workflowStore()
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

it.each([
  ['Mera PC slow hai, theek karo', 'health', 'desktop_diagnostics with topic health'],
  ['WiFi nahi chal raha', 'network', 'topic network'],
  ['Mera app hang ho gaya', 'unresponsive', 'unresponsive twice'],
  ['My laptop is running out of space', 'storage', 'topic storage'],
  ['Downloads folder ko organize karo', 'organization', 'collisions'],
  ['Photos mein duplicate files dhundo', 'duplicates', 'workspace_survey'],
  ['Excel kholo aur kharcha ka budget banao', 'spreadsheet', 'sheet_read'],
  ['Excel se PPT banao', 'slides', 'deck_inspect'],
  ['Word me report likho aur PDF banao', 'document', 'Reopen'],
  ['Meeting kal calendar mein daal do', 'calendar', 'time zone'],
  ['Video se audio nikalo', 'audio', 'media_probe'],
  ['Photo crop karo', 'photo', 'original pixels'],
  ['Video trim karo', 'media', 'duration'],
  ['Gmail kholo aur reply likho', 'office', 'draft'],
  ['Average kitna hua', 'calculation', 'calculate']
])('prioritizes task guidance for %s', (task, domain, guidance) => {
  const matches = applicableWorkflows(task)
  expect(matches[0]?.[0]).toBe(domain)
  expect(matches[0]?.[3]).toContain(guidance)
  expect(matches.length).toBeLessThanOrEqual(3)
})

it('keeps research and writing separate from local troubleshooting and project builds', () => {
  const guides = applicableWorkflows('Research PC performance issues and write a report')
  expect(guides.map(([id]) => id).sort()).toEqual(['document', 'research'])
})

it('restricts searches and suggestions by owner, full app set, task family and available actions', () => {
  const { store, rows } = workflowStore()
  const longApp = 'a'.repeat(210) + '.exe'
  const owner = 'private-account'
  const task = 'Check my PC health for Secret Customer'
  const apps = [longApp, 'Chrome.exe']
  const practice = new WorkflowPractice(task, apps, store, owner)
  practice.observe('desktop_diagnostics', true, 'A')
  expect(practice.finish('completed')).toContain('Learned PC health check')
  expect(practice.finish('completed')).toBeUndefined()
  const row = [...rows.values()][0]!
  expect(row.trialCount).toBe(1)
  expect(row.steps).toEqual([{ action: 'desktop_diagnostics', args: {}, expected: 'Verify current result' }])
  expect(JSON.stringify(row)).not.toMatch(/private-account|Secret Customer|Chrome\.exe|aaaaaa\.exe/i)
  expect(WorkflowPractice.visibleToOwner(row, owner)).toBe(true)
  expect(WorkflowPractice.visibleToOwner(row, 'other-account')).toBe(false)
  expect(WorkflowPractice.visibleToOwner({ ...row, app: 'chrome.exe' }, owner)).toBe(false)
  expect(WorkflowPractice.visibleToOwner({ ...row, id: 'manual-skill' }, 'other-account')).toBe(true)
  const allowed = new Set(['desktop_diagnostics'])
  const same = new WorkflowPractice('PC thik karo', ['chrome.exe', longApp, 'CHROME.EXE'], store, owner)
  expect(same.hints(allowed)).toContain('desktop_diagnostics')
  expect(same.matchesSkill(row.id)).toBe(true)
  expect(same.hints(new Set())).toBe('')
  expect(same.matchesSkill(row.id)).toBe(false)
  for (const other of [
    new WorkflowPractice(task, apps, store, 'other-account'),
    new WorkflowPractice(task, apps, store),
    new WorkflowPractice(task, [longApp, 'other.exe'], store, owner),
    new WorkflowPractice('check Wi-Fi', apps, store, owner)
  ]) {
    expect(other.hints(allowed)).toBe('')
    expect(other.matchesSkill(row.id)).toBe(false)
  }
})

it('lets owners manage their workflows across app sets while keeping suggestions scoped to the active apps', () => {
  const { store } = workflowStore()
  const owner = 'account and workspace'
  for (const app of ['first.exe', 'second.exe']) {
    const p = new WorkflowPractice('Check PC health', [app], store, owner)
    p.observe('desktop_diagnostics', true, 'A')
    p.finish('completed')
  }
  const visible = store.list().filter((row) => WorkflowPractice.visibleToOwner(row, owner))
  expect(visible).toHaveLength(2)
  const current = new WorkflowPractice('Check PC health', ['first.exe'], store, owner)
  expect(visible.filter((row) => current.matchesSkill(row.id))).toHaveLength(1)
  expect(visible.some((row) => WorkflowPractice.visibleToOwner(row, 'another workspace'))).toBe(false)
})

it('requires a verified result and never saves incomplete or truncated runs', () => {
  const { store } = workflowStore()
  const start = () => new WorkflowPractice('Check my PC health', [], store)
  for (const action of ['desktop_diagnostics', 'type', 'remember_preference', 'list_windows']) {
    const p = start()
    p.observe(action, true, action === 'desktop_diagnostics' ? 'C' : 'A')
    expect(p.finish('completed')).toBeUndefined()
  }
  const unverified = start()
  unverified.observe('desktop_diagnostics', true, 'A')
  unverified.observe('key', true, 'D')
  unverified.observe('focus_window', true, 'B')
  expect(unverified.finish('completed')).toBeUndefined()
  const oversized = start()
  for (let i = 0; i < 66; i++) oversized.observe(i % 2 ? 'desktop_diagnostics' : 'read_text', true, 'A')
  expect(oversized.finish('completed')).toBeUndefined()
  expect(store.list()).toEqual([])
})

it('reranks attempted sequences after failure, ignoring unrelated failures and abandoned hints', () => {
  const { store } = workflowStore()
  const allowed = new Set(['list_windows', 'research_capture', 'research_review', 'research_find'])
  const start = () => new WorkflowPractice('Research competing products', [], store)
  const learn = (steps: string[]) => {
    const p = start()
    for (const action of steps) p.observe(action, true, 'A')
    return p.finish('completed')
  }
  const primary = ['list_windows', 'research_capture', 'research_review']
  learn(primary)
  learn(primary)
  expect(learn(primary)).toContain('3/3')
  learn(['research_capture', 'research_find'])
  learn(['research_capture', 'research_find'])
  for (const action of ['research_find', 'list_windows']) {
    const p = start()
    expect(p.hints(allowed)).toContain('research_review')
    p.observe('list_windows', true, 'D')
    p.observe(action, false, null)
    expect(p.finish('failed')).toBeUndefined()
  }
  const attempted = start()
  expect(attempted.hints(allowed)).toContain('3/3')
  attempted.observe('list_windows', true, 'D')
  attempted.observe('research_capture', false, null)
  expect(attempted.finish('failed')).toContain('Lowered confidence')
  expect(start().hints(allowed)).toContain('research_find')
  expect(start().hints(new Set(primary))).toContain('3/4')
  const finalFailure = start()
  finalFailure.observe('research_capture', true, 'A')
  finalFailure.observe('research_find', false, null)
  expect(finalFailure.finish('failed')).toContain('Lowered confidence')
  expect(start().hints(allowed)).toContain('research_review')
})

it('ignores modified records and keeps custom procedures specific to the normalized wording', () => {
  const { store } = workflowStore()
  const start = (task: string) => new WorkflowPractice(task, [], store, 'owner')
  const p = start('Frobulate secret phrase')
  p.observe('list_windows', true, 'D')
  p.observe('read_text', true, 'B')
  p.finish('completed')
  const row = store.list()[0]!
  expect(JSON.stringify(row)).not.toContain('secret phrase')
  expect(start('FROBULATE   secret phrase').matchesSkill(row.id)).toBe(true)
  expect(start('Frobulate a different phrase').matchesSkill(row.id)).toBe(false)
  store.put({ ...row, steps: [{ ...row.steps[0]!, action: 'key' }, row.steps[1]!] })
  expect(start('Frobulate secret phrase').matchesSkill(row.id)).toBe(false)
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
