import { expect, it } from 'vitest'
import { editReasoning, quotedReplacement } from './code-turn-performance'

it('recognizes only fully specified local edits', () => {
  expect(quotedReplacement('change "alpha" to "beta"')).toBe('/replace "alpha" "beta"')
  expect(quotedReplacement('please replace "foo" with "bar".')).toBe('/replace "foo" "bar"')
  for (const text of ['change "x" to "y" and run', 'replace "x" with a', 'example: change "x" to "y"']) {
    expect(quotedReplacement(text)).toBeUndefined()
  }
})

it('uses advertised fast settings only in focused automatic mode', () => {
  const caps = { protocol: 'openai', modes: ['effort'], efforts: ['low','high'] } as const
  expect(editReasoning(true, undefined, {...caps,modes:['effort'],efforts:['low','high']})).toEqual({mode:'effort',effort:'low'})
  expect(editReasoning(true,{mode:'effort',effort:'high'})).toEqual({mode:'effort',effort:'high'})
  expect(editReasoning(false)).toBeUndefined()
  expect(editReasoning(true)).toBeUndefined()
})

import { TurnPerformance } from './code-turn-performance'
import { AdapterError, type ModelAdapter, type ChatRequest } from '@openassist/providers'

const request: ChatRequest = {model:'main',messages:[]}
const backup = () => ({model:'fast'})
const adapterFor = (streamChat:ModelAdapter['streamChat']):ModelAdapter => ({
  id:'test',label:'test',baseUrl:'http://localhost',listModels:async()=>[],streamChat
})
const consume = async (stream: AsyncIterable<unknown>) => {for await (const _ of stream) { /* exhaust */ }}

it('cancels a silent primary first, then stays on the backup for later steps',async()=>{
  const timing = new TurnPerformance()
  const log:string[]=[]
  const adapter=adapterFor(async function*({model,signal}) {
    log.push(model)
    if(model==='main') {
      await new Promise(resolve=>signal!.addEventListener('abort',resolve,{once:true}))
      log.push('stopped')
      throw signal!.reason
    }
    yield {type:'text_delta',text:'done'}
  })
  for(let i=0;i<2;i++) await consume(timing.route(adapter,request,()=>{},backup,10))
  expect(log).toEqual(['main','stopped','fast','fast'])
  expect(timing.snapshot()).toMatchObject({requests:3,fallbackModel:'fast'})
  expect(timing.firstOutputMs).toBeGreaterThanOrEqual(8)
})
it('does not replay a partial response, rejected credentials or a cancelled turn',async()=>{
  for(const mode of ['partial','auth','stop']) {
    const timing=new TurnPerformance()
    const cancel=new AbortController()
    const adapter=adapterFor(async function*(){
      if(mode==='partial') yield {type:'text_delta',text:'started'}
      if(mode==='stop') cancel.abort()
      throw new AdapterError(mode==='auth'?'AUTHENTICATION_ERROR':'NETWORK_ERROR','test')
    })
    await expect(consume(timing.route(adapter,{...request,signal:cancel.signal},()=>{},backup))).rejects.toBeDefined()
    expect(timing.requests).toBe(1)
  }
})
it('routes a gateway outage once and never carries over model limits',async()=>{
  const timing=new TurnPerformance()
  const models:ChatRequest[]=[]
  const adapter=adapterFor(async function*(r){models.push(r);throw new AdapterError('HTTP_ERROR','gateway',503)})
  await expect(consume(timing.route(adapter,{...request,contextWindowTokens:1234},()=>{},backup))).rejects.toThrow('gateway')
  expect(models.map(r=>[r.model,r.contextWindowTokens])).toEqual([['main',1234],['fast',undefined]])
})

it.each([408, 429, 500, 502, 503, 504])('uses the chosen second adapter after HTTP %i even for equal model IDs', async status => {
  const timing = new TurnPerformance()
  const log: string[] = []
  const primary = adapterFor(async function* () {
    log.push('primary')
    throw new AdapterError(status === 429 ? 'RATE_LIMITED' : 'HTTP_ERROR', 'retry later', status)
  })
  const other = adapterFor(async function* (input) {
    log.push('other/' + input.model)
    expect(input.contextWindowTokens).toBe(5000)
    expect(input.reasoningCapabilities).toBeUndefined()
    yield { type: 'text_delta', text: 'done' }
  })
  for (let i = 0; i < 2; i++) {
    await consume(timing.route(primary, request, () => {}, async () => ({
      adapter: other, options: {model: 'main', contextWindowTokens: 5000}
    })))
  }
  expect(log).toEqual(['primary', 'other/main', 'other/main'])
})

it('honours cancellation while the other provider is being prepared', async () => {
  const cancel = new AbortController()
  const timing = new TurnPerformance()
  const primary = adapterFor(async function* () { throw new AdapterError('NETWORK_ERROR', 'offline') })
  await expect(consume(timing.route(primary, {...request, signal:cancel.signal}, () => {}, async () => {
    cancel.abort()
    return { model: 'unused' }
  }))).rejects.toMatchObject({name:'AbortError'})
  expect(timing.requests).toBe(1)
  expect(timing.fallbackModel).toBeUndefined()
})

it('does not replay a tool call or switch on forbidden, billing or invalid requests', async () => {
  for (const status of [400, 401, 402, 403, 404, 503]) {
    const timing = new TurnPerformance()
    const primary = adapterFor(async function* () {
      if (status === 503) yield {type:'tool_call_delta', index:0, id:'first', name:'propose_patch'}
      throw new AdapterError('HTTP_ERROR', 'failed', status)
    })
    await expect(consume(timing.route(primary, request, () => {}, backup))).rejects.toThrow('failed')
    expect(timing.requests).toBe(1)
  }
})
