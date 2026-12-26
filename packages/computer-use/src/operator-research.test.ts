import { expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { OperatorLoop } from './orchestrator'
import { FixtureDesktopHost } from './bench-fixture'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { ActuationLease } from './lease'
import { settleAfterAction } from './settle'
import type { Observation } from './types'

it('returns a local calculation to the next model turn on an unchanged desktop', async () => {
  let turns = 0
  let answer = ''
  const adapter: ModelAdapter = {
    id: 'fixture', label: 'Fixture', baseUrl: 'memory://fixture', listModels: async () => [],
    async *streamChat(request) {
      expect(request.tools?.some(tool => tool.name === 'calculate')).toBe(true)
      const calculate = turns++ === 0
      if (!calculate) answer = JSON.stringify(request.messages.filter(message => message.role === 'tool'))
      const args = calculate ? { operation: 'percent_change', values: [240, 300], expected_state: { summary: 'Check growth', predicates: [] } } : { reason: 'Fixture finished' }
      yield { type: 'tool_call_delta', index: 0, id: 'turn' + turns, name: calculate ? 'calculate' : 'task_failed', argumentsDelta: JSON.stringify(args) }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
  const lease = new ActuationLease()
  lease.acquire('numbers')
  await new OperatorLoop().run({ sessionId: 'numbers', task: 'Check growth from 240 to 300', model: 'fixture', adapter,
    host: new FixtureDesktopHost({ id: 'numbers', description: 'Test', width: 40, height: 40, windows: [] }),
    acl: new AppAccessControl(), audit: new AuditChain(), lease, autonomyLevel: 1,
    advertisedCapabilities: ['vision','tools'], maxSteps: 3, maxDurationMs: 10000, signal: new AbortController().signal,
    physical: { width: 40, height: 40 }, isPaused: () => false, onStatus: () => {}, sleep: async () => {} })
  expect(answer).toContain('25')
  expect(turns).toBe(2)
})

it.each([true, false])('reviews the public search query before dispatch (approved=%s)', async approved => {
  const query = 'official documentation for preview settings'
  const resultText = 'Fixture documentation https://example.test/manual'
  const searchWeb = vi.fn(async () => resultText)
  const askUser = vi.fn(async () => approved ? 'continue' : null)
  let calls = 0
  let sawResults = false
  const adapter: ModelAdapter = {
    id:'search-test', label:'Local test', baseUrl:'memory://fixture', listModels:async()=>[],
    streamChat: async function* (request) {
      expect(request.tools?.some(tool => tool.name === 'web_search')).toBe(true)
      sawResults ||= request.messages.some(msg=>msg.role==='tool' && typeof msg.content==='string' && msg.content.includes(resultText))
      const name = ++calls === 1 ? 'web_search' : 'task_failed'
      const args = name === 'web_search' ? {query, expected_state:{summary:'Get references',predicates:[]}} : {reason:'Qualification finished.'}
      yield {type:'tool_call_delta',index:0,id:'t'+calls,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  const lease=new ActuationLease()
  lease.acquire('research')
  await new OperatorLoop().run({sessionId:'research',task:'Look up a public error message',model:'fixture',adapter,
    host:new FixtureDesktopHost({id:'research',description:'Test',width:40,height:40,windows:[]}),
    acl:new AppAccessControl(), audit:new AuditChain(), lease, autonomyLevel:1,
    advertisedCapabilities:['vision','tools'], maxSteps:3,maxDurationMs:10000,signal:new AbortController().signal,
    physical:{width:40,height:40},isPaused:()=>false,onStatus:()=>{},sleep:async()=>{},searchWeb,askUser})
  expect(askUser.mock.calls[0]).toEqual([expect.stringContaining(query),expect.anything()])
  expect(searchWeb).toHaveBeenCalledTimes(approved ? 1 : 0)
  expect(sawResults).toBe(approved)
})

it('captures a fresh observation immediately after a read-only action', async () => {
  const observe=vi.fn(async()=>({} as Observation))
  const sleep=vi.fn()
  const host=new FixtureDesktopHost({id:'read',description:'Test',width:40,height:40,windows:[]})
  await settleAfterAction({host, beforeWindows:[], actionName:'read_text', observationOnly:true, observe,sleep,signal:new AbortController().signal})
  expect(observe).toHaveBeenCalledTimes(1)
  expect(sleep).not.toHaveBeenCalled()
})

it('ignores operator counters while still waiting for a real export and stable pixels', async () => {
  const host = new FixtureDesktopHost({id:'settle',description:'Test',width:40,height:40,windows:[]})
  const frame = await host.capturePrimary()
  const window = {
    hwnd: 2, pid: 1, exe: 'export.exe', className: 'Export', tier: 'full' as const,
    elevated:false, visible:true, cloaked:false, rect:{x:0,y:0,width:40,height:40}
  }
  const sample = (title:string, changedPercent:number): Observation => ({
    at:0,frame,cursor:{x:0,y:0},worldRevision:1,
    stateText:'step 1/40 · 35% changed',
    focused:{...window,title},
    windows:[{...window,title},{...window,hwnd:4,title:'Other app (not responding)'}],
    diff:{changedPercent,dirtyRect:null,note:''}
  })
  const frames = [sample('Exporting 10%',3),sample('Saved',80),sample('Saved',0)]
  const sleep = vi.fn()
  let count = 0
  const settled = await settleAfterAction({
    host, beforeWindows:[frames[2]!.focused!], actionName:'element_click',sleep,
    observe:async () => {
      if(count >= frames.length) throw Error('Unexpected wait on idle frame')
      return frames[count++]!
    },
    signal:new AbortController().signal
  })
  expect(settled).toBe(frames[2])
  expect(sleep).toHaveBeenCalledTimes(3)
})
