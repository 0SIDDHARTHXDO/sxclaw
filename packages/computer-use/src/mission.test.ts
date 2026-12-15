import { it, expect } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { Mission, milestones, type MissionProgress } from './mission'
import { OperatorLoop } from './orchestrator'
import { ActuationLease } from './lease'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'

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
