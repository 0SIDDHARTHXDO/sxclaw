import { describe, expect, it, vi } from 'vitest'
import { AdapterError, type ChatRequest, type ModelAdapter } from '@openassist/providers'
import { computerUseTaskSchema, type ModelReasoningCapabilities } from '@openassist/shared-contracts'
import { OperatorStartup, operatorReasoning } from './operator-startup'

function setup(code = '8541') {
  const requests: ChatRequest[] = []
  const adapter: ModelAdapter = {
    id:'fixture', label:'Fixture', baseUrl:'http://127.0.0.1', listModels: async () => [],
    async *streamChat(input) {
      requests.push(input)
      yield { type:'tool_call_delta', name:'report_probe', index:0, id:'call-1', argumentsDelta: JSON.stringify({ code }) }
      yield { type:'finish', reason:'tool_calls' }
    }
  }
  const controller = new AbortController()
  const input = {
    key:'provider', model:'model', signal:controller.signal, adapter, verification:null, background:false,
    challenge:vi.fn(() => ({png:'synthetic', answer:'8541'}))
  }
  return { requests, input, controller, startup:new OperatorStartup() }
}

describe('Computer Use startup', () => {
  it('checks tool use and image reading in one call then reuses only the matching result', async () => {
    const { startup, input, requests } = setup()
    const expected = { vision:true, actions:'native' }
    expect(await startup.resolve(input)).toEqual(expected)
    expect(await startup.resolve(input)).toEqual(expected)
    expect(requests).toHaveLength(1)
    expect(JSON.stringify(requests[0]?.messages)).not.toContain('8541')
    await startup.resolve({ ...input, model:'other' })
    await startup.resolve({ ...input, key:'other' })
    expect(requests).toHaveLength(3)
  })

  it('uses fresh, measured provider capabilities with zero calls and ignores stale results', async () => {
    const { startup, input, requests } = setup()
    const verification = {modelId:'model', capabilities:['tools','vision'], checks:{}, verifiedAt:Date.now()}
    expect(await startup.resolve({...input, verification})).toEqual({vision:true,actions:'native'})
    expect(requests).toHaveLength(0)
    await startup.resolve({...input, verification:{...verification,verifiedAt:Date.now()-15_000_000}})
    expect(requests).toHaveLength(1)
  })

  it('reuses a recent tools-only test without probing pixels again', async () => {
    const {startup,input,requests} = setup()
    const verification = {modelId:'model', capabilities:['tools'], checks:{tools:'ok',vision:'failed'}, verifiedAt:Date.now()}
    expect(await startup.resolve({...input,verification})).toEqual({vision:false,actions:'native'})
    expect(input.challenge).not.toHaveBeenCalled()
    expect(requests).toHaveLength(0)
  })

  it('rejects malformed probe results without exposing a screenshot', async () => {
    const { startup, input } = setup()
    input.adapter.streamChat = async function* () {
      yield {type:'tool_call_delta',index:0,name:'report_probe',id:'test',argumentsDelta:'{"code":'}
      yield {type:'finish',reason:'tool_calls'}
    }
    expect(await startup.resolve(input)).toEqual({actions:'json',vision:false})
  })

  it('wrong digits and background tasks never qualify pixel control', async () => {
    const { startup, input } = setup('1234')
    expect(await startup.resolve({...input,background:true})).toEqual({vision:false,actions:'native'})
    expect(input.challenge).not.toHaveBeenCalled()
    expect(await startup.resolve(input)).toEqual({vision:false,actions:'native'})
    expect(input.challenge).toHaveBeenCalledTimes(1)
  })

  it('a silent adapter cannot hold startup or return a late action', async () => {
    vi.useFakeTimers()
    try {
      const { startup, input } = setup()
      input.adapter.streamChat = async function* () { await new Promise(() => {}); yield {type:'finish',reason:'stop'} }
      const pending = startup.resolve(input)
      await vi.advanceTimersByTimeAsync(6001)
      expect(await pending).toEqual({vision:false, actions:'json'})
      expect(await startup.resolve(input)).toEqual({vision:false, actions:'json'})
      expect(input.challenge).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(90_001)
      const retry = startup.resolve(input)
      await vi.advanceTimersByTimeAsync(6001)
      expect(await retry).toEqual({vision:false, actions:'json'})
      expect(input.challenge).toHaveBeenCalledTimes(2)
    } finally { vi.useRealTimers() }
  })

  it('preserves stop and authentication failures instead of retrying the task', async () => {
    const { startup, input, controller } = setup()
    input.adapter.streamChat = () => { throw new AdapterError('AUTHENTICATION_ERROR','invalid',401) }
    await expect(startup.resolve(input)).rejects.toThrow('authentication')
    controller.abort()
    await expect(startup.resolve(input)).rejects.toMatchObject({name:'AbortError'})
  })

  it('limits no-timer mode to interactive sessions including one and multiple tasks', () => {
    const task = { task:'Open Paint', effort:'fast', untilStopped:true, allApps:true }
    expect(computerUseTaskSchema.safeParse(task).success).toBe(true)
    expect(computerUseTaskSchema.safeParse({...task,effort:'auto'}).success).toBe(true)
    expect(computerUseTaskSchema.safeParse({...task, liveMode:true, liveId:crypto.randomUUID(), effort:'ultra'}).success).toBe(true)
    for (const extra of [{maxDurationMs:30_000},{backgroundOnly:true,allApps:false},{effort:'other'}]) {
      expect(computerUseTaskSchema.safeParse({...task,...extra}).success).toBe(false)
    }
  })

  it('chooses only declared effort levels and respects budget limits', () => {
    const caps: ModelReasoningCapabilities = {protocol:'openai',modes:['effort'],efforts:['high','minimal','low']}
    expect(operatorReasoning(caps,'fast')).toEqual({mode:'effort',effort:'minimal'})
    expect(operatorReasoning(caps,'ultra')).toEqual({mode:'effort',effort:'high'})
    expect(operatorReasoning(caps,'review')).toEqual({mode:'effort',effort:'low'})
    expect(operatorReasoning({...caps, efforts:['medium','high']},'review')).toEqual({mode:'effort',effort:'medium'})
    expect(operatorReasoning({protocol:'anthropic',modes:['budget']},'review')).toEqual({mode:'budget',budgetTokens:2048})
    expect(operatorReasoning({...caps,modes:['disabled','effort']},'fast')).toEqual({mode:'disabled'})
    expect(operatorReasoning({...caps,efforts:['high']},'fast')).toEqual({mode:'providerDefault'})
    expect(operatorReasoning(undefined,'ultra')).toEqual({mode:'providerDefault'})
    expect(operatorReasoning({protocol:'anthropic',modes:['budget'],maxBudgetTokens:2048},'ultra'))
      .toEqual({mode:'budget',budgetTokens:2048})
  })
})
