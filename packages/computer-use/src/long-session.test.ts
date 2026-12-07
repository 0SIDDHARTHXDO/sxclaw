import { expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { computerUseTaskSchema } from '@openassist/shared-contracts'
import { OperatorLoop } from './orchestrator'
import { ActuationLease } from './lease'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'

it.each(['delay', 'visible text', 'temporary focus change'])('a ninety-minute task waits one hour for %s and resumes after manual verification', async mode => {
  const hour = 60 * 60_000
  const budget = 90 * 60_000
  expect(computerUseTaskSchema.safeParse({task: 'Wait for verification', maxDurationMs: budget}).success).toBe(true)
  expect(computerUseTaskSchema.safeParse({task: 'Wait for verification', maxDurationMs: 2 * hour + 1}).success).toBe(false)
  let now = Date.now()
  const initial = now
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
  const timer = vi.spyOn(AbortSignal, 'timeout')
  const fixture = new FixtureDesktopHost({id:'waiting', description:'Verification window', width:40, height:40,
    windows:[{hwnd:1, pid:88, exe:'notepad.exe', title:'Progress', className:'Notepad', rect:{x:0,y:0,width:40,height:40},
      visible:true,cloaked:false,elevated:false,elements:[]}]})
  vi.spyOn(fixture,'readText').mockImplementation(async () => now-initial >= hour ? 'Result available' : 'Working')
  if (mode === 'temporary focus change') {
    const list = fixture.listWindows.bind(fixture)
    vi.spyOn(fixture, 'listWindows').mockImplementation(async () => {
      const windows = await list()
      if (now - initial < hour / 2 || now - initial >= hour) return windows
      return [{ ...windows[0]!, hwnd: 99, pid: 111, exe: 'other.exe' }, ...windows]
    })
    vi.mocked(fixture.readText).mockImplementation(async () => {

      expect(now - initial < hour / 2 || now - initial >= hour).toBe(true)
      return now - initial >= hour ? 'Result available' : 'Working'
    })
  }
  const acl = new AppAccessControl()
  acl.grant('notepad.exe','read',true)
  const lease = new ActuationLease()
  lease.acquire('waiting')
  const prompts: string[] = []
  const answers: string[] = []
  const times: number[] = []
  const adapter: ModelAdapter = {
    id: 'test', label: 'Fixture operator', baseUrl: 'memory://fixture', listModels: async () => [],
    streamChat: async function* (request) {
      prompts.push(String(request.messages[0]?.content))
      times.push(now - initial)
      answers.push(request.messages.filter(message => message.role === 'tool').map(message => String(message.content)).join(' '))
      const step = times.length
      const name = ['wait', 'need_user', 'task_failed'][step - 1] ?? 'task_failed'
      const args = step === 1 ? { ms: mode === 'delay' ? hour : hour + 10_000, ...(mode !== 'delay' ? {until_text:'Result available'} : {}), reasoning: 'Wait for the task.', expected_state: { summary:'Wait elapsed.', predicates:[] } }
        : step === 2 ? {question:'Complete verification in the app and confirm.'} : {reason:'End of timing fixture.'}
      yield {type:'tool_call_delta',index:0,id:'a'+step,name,argumentsDelta:JSON.stringify(args)}
      yield {type:'finish',reason:'tool_calls'}
    }
  }
  try {
    await new OperatorLoop().run({sessionId:'waiting', task:'Wait an hour, then check verification.', model:'fixture', adapter,
      host:fixture, acl, audit:new AuditChain(),lease,autonomyLevel:1,
      advertisedCapabilities:['vision','tools'],maxSteps:3,maxDurationMs:budget,signal:new AbortController().signal,
      physical:{width:40,height:40},isPaused:()=>false,onStatus:()=>{},sleep:async ms=>{now+=ms},
      askClarification: async () => {now+=10*60_000;return 'Verification finished.'}})
    expect(timer).toHaveBeenCalledWith(budget)
    expect(times).toHaveLength(3)
    expect(times[1]).toBeGreaterThanOrEqual(hour)
    expect(times[2]).toBeGreaterThanOrEqual(hour + 10*60_000)
    expect(answers[1]).toContain(mode === 'delay' ? 'Waited 3600000ms' : 'Result available')
    expect(answers[2]).toContain('Verification finished.')
    expect(prompts[0]).toContain('90 minutes')
    expect(prompts[0]).toContain('Available tools for this session:')
    expect(prompts[0]).not.toContain('code_patch')
  } finally {clock.mockRestore();timer.mockRestore()}
})
