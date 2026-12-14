import { createServer } from 'node:http'
import { once } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { OpenAICompatibleAdapter } from './openai-compatible'
import { collect, jsonResponse, sseResponse } from './test-helpers'
import { verifyModelGeneration } from './verification'
import type { ChatRequest, FetchLike } from './types'

const request: ChatRequest = { model:'test-model', messages:[{role:'user', content:'hello'}] }
const adapter = (url:string, fetch:FetchLike) => new OpenAICompatibleAdapter({provider:'custom', apiKey:'fixture', baseUrl:url, fetch})
const stream = (...items:unknown[]) => sseResponse(items.map(item=>'data: '+JSON.stringify(item)+'\n\n'))
const text = { type:'text_delta', text:'OK' }
const end = {type:'finish',reason:'stop'}
const message = { type:'message', content:[{type:'output_text',text:'OK'}] }
const completed = { status:'completed',output:[message] }
const tool = { type:'function_call', name:'check', call_id:'call_xyz', arguments:'{"a":1}' }

describe('explicit provider protocols',()=>{
  it('keeps Responses stateless and carries function history, images and tool definitions',async()=>{
    const fetch = vi.fn(async (_url: Parameters<FetchLike>[0], _init?:RequestInit) => stream(
      {type:'response.created'}, {type:'response.output_text.delta',delta:'OK'},
      {type:'response.output_item.done',item:tool},
      {type:'response.completed',response:{...completed,output:[message,tool],usage:{input_tokens:4,output_tokens:2,total_tokens:6}}}))
    const events = await collect(adapter('https://test.invalid/proxy/v1/responses/',fetch).streamChat({
      ...request, maxTokens:123, tools:[{name:'check',inputSchema:{type:'object'}}],
      messages:[{role:'system',content:'system'}, {role:'user',content:[{type:'image',mediaType:'image/png',data:'abc'}]},
        {role:'assistant',content:'',toolCalls:[{name:'check',id:'last',arguments:'{}'}]},
        {role:'tool',toolCallId:'last',content:'ok'}]
    }))
    expect(events).toEqual([text,{type:'tool_call_delta',index:0,name:'check',id:'call_xyz',argumentsDelta:'{"a":1}'},
      {type:'usage',inputTokens:4,outputTokens:2,totalTokens:6},{type:'finish',reason:'tool_calls'}])
    const [url,init] = fetch.mock.calls[0]!
    expect(url).toBe('https://test.invalid/proxy/v1/responses')
    expect(init?.headers).toMatchObject({Authorization:'Bearer fixture'})
    expect(JSON.parse(String(init?.body))).toMatchObject({
      store:false,stream:true,max_output_tokens:123,tools:[{type:'function',name:'check'}],
      input:[{role:'system'},{content:[{type:'input_image',image_url:'data:image/png;base64,abc'}]},
        {type:'function_call',call_id:'last'},{type:'function_call_output',call_id:'last',output:'ok'}]
    })
  })

  it('emits JSON responses without an SSE wrapper',async()=>{
    expect(await collect(adapter('https://example.invalid/responses',async()=>jsonResponse(completed)).streamChat(request))).toEqual([text,end])
  })

  it('never executes truncated tools or retries an interrupted stream',async()=>{
    const fetch = vi.fn(async()=>stream({type:'response.output_item.done',item:tool}))
    await expect(collect(adapter('https://example.invalid/responses',fetch).streamChat(request))).rejects.toMatchObject({code:'MALFORMED_STREAM'})
    expect(fetch).toHaveBeenCalledTimes(1)
    const incomplete = {status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output:[tool]}
    expect(await collect(adapter('https://example.invalid/responses',async()=>jsonResponse(incomplete)).streamChat(request)))
      .toEqual([{type:'finish', reason:'length'}])
  })

  it('uses native Messages headers and returns text from a buffered Messages gateway',async()=>{
    const fetch=vi.fn(async (_url: Parameters<FetchLike>[0], _init?:RequestInit)=>jsonResponse({
      type:'message',stop_reason:'end_turn',content:[{type:'text',text:'OK'}]
    }))
    const events=await collect(adapter('https://example.invalid/a/v1/messages',fetch).streamChat(request))
    expect(events).toEqual([text,{type:'finish',reason:'end_turn'}])
    const [url,init]=fetch.mock.calls[0]!
    expect(url).toBe('https://example.invalid/a/v1/messages')
    expect(init?.headers).toMatchObject({'x-api-key':'fixture','anthropic-version':'2023-06-01'})
    expect(init?.headers).not.toHaveProperty('Authorization')
  })

  it('uses the versioned catalog route on the first chat and omits unsupported optional fields', async()=>{
    const urls:string[]=[]
    const fetch:FetchLike=async(url,init)=>{
      urls.push(String(url))
      if (String(url).endsWith('/v1/models')) return jsonResponse({models:['alpha',{model:'beta'}]})
      if (String(url).endsWith('/models')) return new Response(null,{status:404})
      expect(JSON.parse(String(init?.body))).not.toHaveProperty('stream_options')
      return jsonResponse({choices:[{message:{content:'OK'},finish_reason:'stop'}]})
    }
    const root='https://gateway-fixture.invalid'
    expect((await adapter(root,fetch).listModels()).map(m=>m.id)).toEqual(['alpha','beta'])
    await collect(adapter(root,fetch).streamChat(request))
    expect(urls).toEqual([root+'/models',root+'/v1/models',root+'/v1/chat/completions'])
  })

  it.each([401,403,429])('does not replay denial or an excessive Retry-After %i',async status=>{
    const fetch=vi.fn(async()=>new Response('sensitive', {status,headers:{'retry-after':'60000'}}))
    await expect(collect(adapter('https://example.invalid',fetch).streamChat(request))).rejects.toMatchObject({status})
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('counts only time to first visible text, excluding tools and the rest of generation',async()=>{
    let time=0
    const client=adapter('https://example.invalid/responses',async()=>{
      time+=13
      return jsonResponse(completed)
    })
    const result=await verifyModelGeneration(client,'test-model',undefined,()=>time)
    expect(result.latencyMs).toBe(13)
    expect(time).toBeGreaterThan(13)
  })

  it('streams the first text over real HTTP before the server has finished the response',async()=>{
    let release:()=>void=()=>{}
    const gate=new Promise<void>(resolve=>{release=resolve})
    const server=createServer(async(req,res)=>{
      if(req.url!=='/proxy/v1/responses'){res.writeHead(404).end();return}
      res.writeHead(200,{'Content-Type':'text/event-stream'})
      res.write('data: {"type":"response.output_text.delta","delta":"OK"}\n\n')
      await gate
      res.end('data: '+JSON.stringify({type:'response.completed',response:completed})+'\n\n')
    })
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    try {
      const addr=server.address()
      if (!addr || typeof addr==='string') throw Error('No test listener')
      const api=adapter('http://127.0.0.1:'+addr.port+'/proxy/v1/responses',globalThis.fetch)
      const iter=api.streamChat({...request,signal:AbortSignal.timeout(4000)})
      expect((await iter.next()).value).toEqual(text)
      release()
      expect(await collect(iter)).toEqual([end])
    } finally {release(); server.close(); server.closeAllConnections()}
  })
})
