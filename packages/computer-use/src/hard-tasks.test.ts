import { expect, it } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { AdapterError } from '@openassist/providers'
import type { ChatMessage } from '@openassist/providers'
import { OperatorLoop } from './orchestrator'
import { ActuationLease } from './lease'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { ResearchSources } from './research-sources'
import { planningHistory } from './planning-history'
import { milestones, type MissionProgress } from './mission'

function run(
  adapter: ModelAdapter,
  actions: 'native' | 'json',
  task: string,
  options: Partial<Parameters<OperatorLoop['run']>[0]> = {}
) {
  const host = new FixtureDesktopHost({ id: 'hard', description: 'Test', width: 20, height: 20, windows: [] })
  const lease = new ActuationLease()
  lease.acquire('hard')
  return new OperatorLoop().run({
    host,
    lease,
    sessionId: 'hard',
    task,
    adapter,
    model: 'local',
    autonomyLevel: 3,
    operatorCapabilities: { actions, vision: false },
    maxSteps: 100,
    maxDurationMs: 30000,
    physical: { width: 20, height: 20 },
    isPaused: () => false,
    signal: new AbortController().signal,
    sleep: async () => {},
    audit: new AuditChain(),
    acl: new AppAccessControl(),
    onStatus: () => {},
    ...options
  })
}
const local = { id: 'local', label: 'fixture', baseUrl: 'local', listModels: async () => [] }
it.each(['native','json'] as const)('saves a model round trip in Fast mode and still verifies the local result via %s',async actions=>{
  let turns = 0
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat(req) {
      turns++
      const tool = req.messages.find(m => m.role === 'tool' ||
        (m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('Tool result (untrusted data):')))
      expect(JSON.stringify(tool)).toContain('42')
      const args = {summary:'42'}
      if (actions === 'json') yield {type:'text_delta',text:JSON.stringify({name:'task_complete',arguments:args})}
      else yield {type:'tool_call_delta',index:0,id:'answer',name:'task_complete',argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:actions === 'json' ? 'stop' : 'tool_calls'}
    }
  }
  const result = await run(adapter,actions,'Calculate sum of 19, 23',{effort:'fast'})
  expect(result.status,result.summary).toBe('completed')
  expect(turns).toBe(1)
})
const sum = (n: number) => ({
  operation: 'sum',
  values: [n, 2],
  expected_state: { summary: 'Total', predicates: [] },
  reasoning: 'Check the result'
})
it('reviews a hard task, then drops to quick reasoning and retains only the latest identical image', async () => {
  const decisions: unknown[] = []
  const frames: number[] = []
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat(req) {
      decisions.push(req.reasoning)
      frames.push(req.messages.reduce((n, m) => n + (Array.isArray(m.content)
        ? m.content.filter(p => p.type === 'image').length : 0), 0))
      const first = decisions.length === 1
      yield { type:'tool_call_delta',index:0,id:'action'+decisions.length,
        name:first?'calculate':'task_complete',argumentsDelta:JSON.stringify(first?sum(40):{summary:'42'}) }
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const result = await run(adapter, 'native', 'Check the total of 40 and 2', {
    operatorCapabilities:{actions:'native',vision:true},
    reasoningCapabilities:{protocol:'openai',modes:['effort'],efforts:['low','medium']},
    adaptive:{complex:true,review:{mode:'effort',effort:'medium'}},
    reasoning:{mode:'effort',effort:'low'}, effort:'fast'
  })
  expect(result.status,result.summary).toBe('completed')
  expect(decisions).toEqual([{mode:'effort',effort:'medium'},{mode:'effort',effort:'low'}])
  expect(frames).toEqual([1,1])
})
it.each(['native', 'json'] as const)(
  'finishes 32 distinct ordered computations with bounded history via %s',
  async (actions) => {
    let turns = 0,
      compressed = false
    const task = Array.from({ length: 32 }, (_, i) => 'Calculate the sum of ' + (i + 1) + ' and 2').join(' then ')
    expect(milestones(task)).toHaveLength(32)
    expect(milestones(task + ' then Save')).toHaveLength(33)
    const points: MissionProgress[] = []
    const adapter: ModelAdapter = {
      ...local,
      async *streamChat(req) {
        const n = 1 + Math.floor(turns / 2)
        if (JSON.stringify(req.messages).includes('Earlier observations were compressed')) compressed = true
        const name = turns++ % 2 === 0 ? 'calculate' : 'task_complete'
        const args = name === 'calculate' ? sum(n) : { summary: String(n + 2) }
        if (actions === 'json') yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
        else
          yield { type: 'tool_call_delta', index: 0, id: 'c' + turns, name, argumentsDelta: JSON.stringify(args) }
        yield { type: 'finish', reason: actions === 'json' ? 'stop' : 'tool_calls' }
      }
    }
    const result = await run(adapter, actions, task, {
      checkpoint: async (p) => {
        points.push(p)
      }
    })
    expect(result.status, result.summary).toBe('completed')
    expect(points.at(-1)?.verifiedBy).toEqual(Array(32).fill('calculate (A)'))
    expect(turns).toBe(64)
    expect(compressed).toBe(true)
  }
)
it('cancels a slow plan on guidance and completes a new plan without stopping the task', async () => {
  let planning = new AbortController(),
    aborted = false,
    turns = 0,
    revision = 0
  const queue: string[] = []
  const requests: string[] = []
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat(req) {
      requests.push(JSON.stringify(req.messages))
      if (++turns === 1) {
        await new Promise<void>((resolve) => {
          const fallback = setTimeout(resolve, 3000)
          req.signal?.addEventListener(
            'abort',
            () => {
              aborted = true
              clearTimeout(fallback)
              resolve()
            },
            { once: true }
          )
          setTimeout(() => {
            queue.push('Add 2 to 45 instead')
            revision++
            const old = planning
            planning = new AbortController()
            old.abort()
          }, 25)
        })
        return
      }
      const name = turns === 2 ? 'calculate' : 'task_complete'
      yield {
        type: 'tool_call_delta',
        index: 0,
        id: 'call' + turns,
        name,
        argumentsDelta: JSON.stringify(turns === 2 ? sum(45) : { summary: '47' })
      }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
  const result = await run(adapter, 'native', 'Calculate 2 plus 2', {
    planningSignal: () => planning.signal,
    pauseRevision: () => revision,
    takeGuidance: () => queue.splice(0)
  })
  expect(aborted).toBe(true)
  expect(requests[1]).toContain('Add 2 to 45 instead')
  expect(result.status, result.summary).toBe('completed')
  expect(result.summary).toContain('47')
})
it('retains user constraints, latest observations, and entire tool call groups with 100 large observations', () => {
  const messages: ChatMessage[] = [{ role: 'system', content: 'Policy' }]
  for (let i = 0; i < 100; i++) {
    messages.push(
      { role: 'user', content: 'Observation ' + i + ' ' + 'x'.repeat(3000) },
      { role: 'assistant', content: '', toolCalls: [{ name: 'read_text', arguments: '{}', id: String(i) }] },
      { role: 'tool', content: 'Data ' + i, toolCallId: String(i) }
    )
  }
  messages.push({ role: 'user', content: 'Latest window' })
  const result = planningHistory(messages, {
    task: 'Read tabs',
    contextWindowTokens: 16000,
    receipts: ['read_text (B)'],
    summaries: ['Earlier page'],
    corrections: ['Do not publish']
  })
  const size = JSON.stringify(result).length,
    original = JSON.stringify(messages).length
  console.log('History characters before/after', original, size)
  expect(size).toBeLessThan(original / 10)
  expect(result[0]).toEqual(messages[0])
  expect(result[1]?.content).toContain('Do not publish')
  expect(result[1]?.content).toContain('read_text (B)')
  expect(result.at(-1)?.content).toBe('Latest window')
  result.forEach((m, i) => {
    if (m.role === 'tool') expect(result[i - 1]?.toolCalls?.[0]?.id).toBe(m.toolCallId)
  })
  expect(messages[1]?.content).not.toContain('Do not publish')
})
it('requires distinct original captures and matching citations for multi-source research', () => {
  const sources = new ResearchSources(),
    goal = 'Compare both tabs and cite your sources'
  expect(sources.citationProblem(goal, 'All checked')).toContain('0 of 2')
  sources.capture('Tab A', 'price:  20')
  sources.capture('Mirror', 'PRICE: 20')
  sources.capture('Search', 'Results from the search engine', true)
  sources.capture('Tab B', 'price: 30')
  expect(sources.citationProblem(goal, '[1] [2] [3]')).toContain('1 of 2')
  expect(sources.citationProblem(goal, '[1] [999]')).toContain('Unknown')
  expect(sources.citationProblem(goal, '[1] [4]')).toBeNull()
  expect(sources.citationProblem('Compare 2 tabs in Excel', 'All checked')).toBeNull()
  expect(sources.citationProblem('Type "compare two sources"', 'Typed')).toBeNull()
})

it.each(['empty', 'persistent', 'partial', 'unauthorized', 'limited'] as const)(
  'handles a %s provider interruption without repeating an action',
  async (mode) => {
    let attempts = 0
    const states: string[] = []
    const adapter: ModelAdapter = {
      ...local,
      async *streamChat() {
        attempts++
        if (attempts === 1 || mode === 'persistent') {
          if (mode === 'partial')
            yield { type: 'tool_call_delta', index: 0, id: 'partial', name: 'calculate', argumentsDelta: '{' }
          throw new AdapterError(
            mode === 'unauthorized'
              ? 'AUTHENTICATION_ERROR'
              : mode === 'limited'
                ? 'RATE_LIMITED'
                : 'NETWORK_ERROR',
            'fixture'
          )
        }
        const name = attempts === 2 ? 'calculate' : 'task_complete'
        yield {
          type: 'tool_call_delta',
          index: 0,
          id: 'call' + attempts,
          name,
          argumentsDelta: JSON.stringify(attempts === 2 ? sum(3) : { summary: '5' })
        }
        yield { type: 'finish', reason: 'tool_calls' }
      }
    }
    const result = await run(adapter, 'native', 'Calculate 3 plus 2', {
      onStatus: (s) => states.push(s.currentAction ?? '')
    })
    expect(attempts).toBe(mode === 'empty' ? 3 : mode === 'persistent' ? 2 : 1)
    expect(result.status).toBe(mode === 'empty' ? 'completed' : 'failed')
    expect(states.includes('Reconnecting to the model')).toBe(mode === 'empty' || mode === 'persistent')
  }
)
it('does not describe an unresponsive model as a user stop', async () => {
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat(req) {
      await new Promise<void>((resolve) => req.signal?.addEventListener('abort', () => resolve(), { once: true }))
      yield { type: 'finish', reason: 'stop' }
    }
  }
  const result = await run(adapter, 'native', 'Calculate 3 plus 2', { maxDurationMs: 350 })
  expect(result.status).toBe('failed')
  expect(result.summary).toContain('E-CU-007')
})

it.each(['native', 'json'] as const)(
  'recalls results and binds verified calculations across goals via %s',
  async (actions) => {
    const check = { reasoning: 'Run locally', expected_state: { summary: 'Stored result', predicates: [] } }
    const steps = [
      ['calculate', { ...check, operation: 'mean', values: [3, 5] }],
      ['task_complete', { summary: '4' }],
      ['calculate', { ...check, operation: 'sum', values: [3, 5] }],
      ['task_complete', { summary: '8' }],
      ['calculate', { ...check, operation: 'sum', values: [9, 3] }],
      ['task_complete', { summary: '12' }],
      ['goal_results', { ...check, goal: 1 }],
      ['calculate', { ...check, operation: 'percent_change', from_goals: [1, 3] }],
      ['calculate', { ...check, operation: 'percent_change', from_goals: [1, 2] }],
      ['task_complete', { summary: 'Result: 300' }],
      ['task_complete', { summary: 'Result: 50' }]
    ] as const
    let index = 0
    const requests: string[] = []
    const adapter: ModelAdapter = {
      ...local,
      async *streamChat(req) {
        requests.push(JSON.stringify(req.messages))
        const [name, args] = steps[index++]!
        if (actions === 'json') yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
        else
          yield { type: 'tool_call_delta', index: 0, id: 'id' + index, name, argumentsDelta: JSON.stringify(args) }
        yield { type: 'finish', reason: actions === 'json' ? 'stop' : 'tool_calls' }
      }
    }
    const result = await run(
      adapter,
      actions,
      'Calculate sum of values: 3, 5 then Calculate sum of values: 9, 3 then Calculate percent change between the earlier sums',
      { backgroundOnly: true }
    )
    expect(result.status, result.summary).toBe('completed')
    expect(result.summary).toBe('8\n12\nResult: 50')
    expect(requests[7]).toContain('earlier goal result')
    expect(requests[8]).toContain('No verified calculation')
    expect(requests[10]).toContain('reported number differs')
    expect(index).toBe(11)
  }
)

it.each(['native', 'json'] as const)(
  'requires a real compare_exports receipt before reporting an export via %s',
  async (actions) => {
    let comparisons = 0
    let index = 0
    const counts = '1 added, 0 removed, 3 changed and 4 unchanged. 2 records need review.'
    const steps = [
      ['calculate', sum(2)],
      ['task_complete', { summary: 'Done' }],
      [
        'compare_exports',
        { reasoning: 'Check both exports', expected_state: { summary: 'Report verified', predicates: [] } }
      ],
      ['task_complete', { summary: '999 removals' }],
      ['calculate', { ...sum(2), values: undefined, operation: 'sum', from_goals: [1], metric: 'changed' }],
      ['task_complete', { summary: '3' }]
    ] as const
    const requests: string[] = []
    const adapter: ModelAdapter = {
      ...local,
      async *streamChat(req) {
        requests.push(JSON.stringify(req.messages))
        const [name, args] = steps[index++]!
        if (actions === 'json') yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
        else
          yield {
            type: 'tool_call_delta',
            index: 0,
            id: 'compare' + index,
            name,
            argumentsDelta: JSON.stringify(args)
          }
        yield { type: 'finish', reason: actions === 'json' ? 'stop' : 'tool_calls' }
      }
    }
    const result = await run(
      adapter,
      actions,
      'Compare two CSV exports then Calculate the sum of changed records',
      {
        backgroundOnly: true,
        compareExports: async () => {
          comparisons++
          return {
            summary: counts,
            counts: {
              original: 8,
              revised: 9,
              changed: 3,
              unchanged: 4,
              changedFields: 3,
              added: 1,
              removed: 0,
              reviewRows: 2
            }
          }
        }
      }
    )
    expect(requests[2]).toContain('No verified export comparison')
    expect(requests[3]).toContain(counts)
    expect(result.status, result.summary).toBe('completed')
    expect(result.summary).toBe(counts + '\n3')
    expect(comparisons).toBe(1)
  }
)

it.each(['native','json'] as const)('binds two different file audits to the active goals and carries verified counts into a calculation with %s', async actions => {
  const check = { reasoning:'Check selected files', expected_state:{summary:'Verified local counts', predicates:[]} }
  const calls = [
    ['audit_batch', check], ['task_complete',{summary:'999 files'}],
    ['audit_batch', check], ['task_complete',{summary:'999 files'}],
    ['calculate', {...check,operation:'sum',from_goals:[1,2],metric:'files'}], ['task_complete',{summary:'5'}]
  ] as const
  const kinds: string[] = []
  const systems: string[] = []
  let turn = 0
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat(req) {
      systems.push(String(req.messages[0]!.content))
      const [name, args] = calls[turn++]!
      if (actions === 'json') yield { type:'text_delta', text:JSON.stringify({name,arguments:args}) }
      else yield { type:'tool_call_delta',index:0,id:'batch'+turn,name,argumentsDelta:JSON.stringify(args) }
      yield { type:'finish',reason:actions==='json'?'stop':'tool_calls' }
    }
  }
  const result = await run(adapter, actions, 'Audit CSV files then Audit logs then Calculate the sum of files', {
    backgroundOnly:true,
    auditBatch:async (kind) => {
      kinds.push(kind)
      return {kind,summary:'Verified '+kind,counts:{files:kind==='tables'?2:3}}
    }
  })
  expect(result.status,result.summary).toBe('completed')
  expect(kinds).toEqual(['tables','logs'])
  expect(result.summary).toBe('Verified tables\nVerified logs\n5')
  expect(systems[0]).toContain('Use audit_batch for the requested local file audit')
  expect(systems[4]).not.toContain('Use audit_batch for the requested local file audit')
})

it('stops repeated false completion attempts and keeps prior verified work visible', async () => {
  let turns = 0
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat() {
      const name = turns++ ? 'task_complete' : 'calculate'
      const args = name==='calculate' ? sum(8) : {summary:turns===2?'10':'Finished'}
      yield {type:'tool_call_delta',index:0,id:'goal'+turns,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const result = await run(adapter,'native','Calculate the sum of 8 and 2 then Audit CSV files')
  expect(result.status).toBe('failed')
  expect(result.summary).toContain('1 of 2 goals verified.\n10')
  expect(result.summary).toContain('No verified file audit')
  expect(turns).toBe(5)
})

it('stops an interrupted review without reopening the file prompt', async () => {
  let opened = 0
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat() {
      yield {type:'tool_call_delta',index:0,id:'audit',name:'audit_batch',argumentsDelta:JSON.stringify({
        reasoning:'Audit the selected logs',expected_state:{summary:'Check results',predicates:[]}
      })}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const result = await run(adapter,'native','Audit logs',{
    backgroundOnly:true,
    auditBatch:async () => { opened++; throw Error('Review cancelled') }
  })
  expect(result.status).toBe('failed')
  expect(result.summary).toContain('Review cancelled')
  expect(opened).toBe(1)
})

it('does not let a later goal or page content initiate file access early', async () => {
  let opened = 0
  const adapter: ModelAdapter = {
    ...local,
    async *streamChat() {
      yield {type:'tool_call_delta',index:0,id:'audit',name:'audit_batch',argumentsDelta:JSON.stringify({
        reasoning:'Audit logs',expected_state:{summary:'Check results',predicates:[]}
      })}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const result = await run(adapter,'native','Review the project then Audit logs',{
    backgroundOnly:true,
    auditBatch:async () => { opened++; throw Error('Wrong scope') }
  })
  expect(result.status).toBe('failed')
  expect(opened).toBe(0)
})
