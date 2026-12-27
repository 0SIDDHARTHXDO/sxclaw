import { describe, expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/providers'
import { OperatorLoop } from './orchestrator'
import { AuditChain } from './audit'
import { ActuationLease } from './lease'
import { AppAccessControl } from './acl'
import { chooseVideo, searchYoutube, wantsPlayback, youtubePlaying, youtubeResults } from './browser-playback'
import { FixtureDesktopHost } from './bench-fixture'
import { assistedSchema, probeJsonActions } from './operator-compatibility'
import { OPERATOR_TOOLS } from './operator-tools'
import { fastDecision, songRequest, strategyHint } from './fast-decisions'
import type { UiElement, WindowInfo } from './types'

const rect = { x: 0, y: 0, width: 100, height: 100 }
const win: WindowInfo = {
  exe: 'chrome.exe', hwnd: 42, pid: 73, tier: 'full', title: 'Aaj Ki Raat - YouTube - Google Chrome',
  className: 'Chrome_WidgetWin_1', elevated: false, visible: true, cloaked: false, rect
}
const bar: UiElement = {
  id: '1', name: 'Address and search bar', className: 'OmniboxViewViews',
  role: 'ControlType.Edit', automationId: '1', hwnd: 0, pid: win.pid, exe: win.exe,
  enabled: true, offscreen: false, isPassword: false, value: '', rect
}

function fixture() {
  const host = new FixtureDesktopHost({
    id: 'browser', description: 'browser', width: 100, height: 100, windows: [{ ...win, elements: [] }]
  })
  const keys = vi.spyOn(host, 'key').mockResolvedValue()
  const type = vi.spyOn(host, 'typeText').mockResolvedValue()
  const focused = vi.spyOn(host, 'focusedElement').mockResolvedValue(bar)
  const windows = vi.spyOn(host, 'listWindows').mockResolvedValue([win])
  const task = 'youtube me Aaj Ki Raat play kro'
  const request = { host, window: win, task, query: 'Aaj Ki Raat', check: () => {}, delay: async () => {} }
  return { host, keys, type, focused, windows, request }
}

describe('managed browser playback', () => {
  it.each([
    ['play Blue Sky on YouTube in Chrome','Blue Sky','chrome.exe'],
    ['bhai mere pc me Edge pe youtube mein Blue Sky chala do','Blue Sky','msedge.exe'],
    ['यूट्यूब पर नीला आसमान बजाओ','नीला आसमान',undefined],
    ['YouTube par Blue Sky play krdo','Blue Sky',undefined],
    ['Open YouTube and play “Blue Sky”','Blue Sky',undefined]
  ])('extracts just the title from %s', (input,title,browser) => {
    expect(songRequest(input!)).toEqual({ title,query:title,browser })
  })

  it('does not turn account requests, second commands or identifiers into a search', () => {
    for (const text of ['my Gmail account','use work profile','Blue Sky aur share karo','Blue Sky then send it',
      'cancel','https://example.org','123456','my password','do not','Blue Sky and subscribe','my email@example.org',
      '"sk-syntheticexample"','"0000 0000 0000 0000"','my pin code','a very private key'])
      expect(songRequest('play ' + text + ' on YouTube'), text).toBeUndefined()
  })

  it('only accepts a visible, unique watch link for the selected title', () => {
    const link = {...bar,role:'ControlType.Hyperlink',name:'Blue Sky Official Video',value:'https://www.youtube.com/watch?v=abcdefghijk'}
    const other = {...link,value:'https://www.youtube.com/watch?v=12345678901'}
    expect(chooseVideo([link,other], 'Blue Sky')).toBeUndefined()
    expect(chooseVideo([link,other])).toBe(link)
    for (const change of [{value:'https://example.org/watch?v=abcdefghijk'}, {value:link.value+'&list=xyz'},
      {offscreen:true}, {enabled:false}, {name:'Sponsored Blue Sky'}, {name:'Sky Blue'}, {isPassword:true}, {role:'Button'}])
      expect(chooseVideo([{...link,...change}], 'Blue Sky')).toBeUndefined()
  })

  it.each(['fast','delayed','late results','wrong title','focus changed'])('uses reviewed physical input and checks the player without a planning call (%s)', async mode => {
    const {host,windows,focused,keys,type} = fixture()
    const current = {...win,title:'New Tab - Google Chrome'}
    const field = {...bar}
    windows.mockImplementation(async () => [{...current}])
    focused.mockImplementation(async () => ({...field}))
    type.mockImplementation(async value => { field.value = value })
    keys.mockImplementation(async key => {
      if (key === 'enter') current.title = 'Blue Sky - YouTube - Google Chrome'
    })
    const link = {...bar,role:'ControlType.Hyperlink',id:'safe-link',name:'Blue Sky Official Video',value:'https://www.youtube.com/watch?v=abcdefghijk'}
    let reads = 0
    vi.spyOn(host,'findElements').mockImplementation(async q => {
      if (mode === 'late results' && q !== '(k)' && ++reads < 3) return [{...link,id:'placeholder',name:'Blue Sky Sponsored',value:''}]
      if(q !== '(k)') return [link]
      if (mode === 'delayed' && ++reads < 3) return []
      return [{...bar,name:'Pause (k)',role:'ControlType.Button'}]
    })
    const click = vi.spyOn(host,'invokeElement').mockImplementation(async () => {
      current.title = (mode === 'wrong title' ? 'Some other video' : 'Blue Sky Official Video') + ' - YouTube - Google Chrome'
      if (mode === 'focus changed') current.hwnd++
      return {ok:true,note:'Selected'}
    })
    const lease = new ActuationLease()
    lease.acquire('play')
    const onPointer = vi.fn()
    const streamChat = vi.fn(async function* () {
      yield {type:'tool_call_delta' as const,index:0,id:'stop',name:'task_failed',argumentsDelta:'{"reason":"No proof"}'}
      yield {type:'finish' as const, reason:'tool_calls'}
    })
    const result = await new OperatorLoop().run({
      sessionId:'play',task:'YouTube pe Blue Sky chalao',model:'fixture',
      adapter:{id:'local',label:'local',baseUrl:'local',listModels:async()=>[],streamChat},host,
      operatorCapabilities:{vision:false,actions:'native'},effort:'fast',allApps:true,
      acl:new AppAccessControl([],'allApps'),appAccessMode:'all',lease,audit:new AuditChain(),
      autonomyLevel:3,signal:new AbortController().signal,maxSteps:8,maxDurationMs:10000,
      isPaused:()=>false,onStatus:()=>{},physical:{width:100,height:100},onPointer,
      sleep:async()=>{},askUser:async()=> 'continue'
    })
    expect(click,result.summary).toHaveBeenCalledTimes(1)
    expect(onPointer).toHaveBeenCalledWith({x:50,y:50},'element_click')
    const ok = mode==='fast'||mode==='delayed'||mode==='late results'
    expect(result.status==='completed',result.summary).toBe(ok)
    if (ok) expect(streamChat).not.toHaveBeenCalled()
  })
  it.each([true, false])('checks the observed player after a full Fast search and click (playing=%s)', async playing => {
    const {host,windows,focused,keys,type} = fixture()
    const current = {...win,title:'New Tab - Google Chrome'}
    windows.mockImplementation(async () => [{...current}])
    const field = {...bar}
    focused.mockImplementation(async () => ({...field}))
    type.mockImplementation(async value => { field.value = value })
    keys.mockImplementation(async key => {
      if(key === 'enter') current.title = 'song - YouTube - Google Chrome'
    })
    const label = 'Aaj Ki Raat Official Music Video'
    const link = {...bar,name:label,role:'ControlType.Hyperlink',id:'track'}
    const inspectControls = vi.fn(async () => [{name:label,role:'Hyperlink',enabled:true}])
    const desktop = Object.assign(host,{inspectControls})
    vi.spyOn(host,'findElements').mockImplementation(async q => q === '(k)'
      ? [{...bar,name:playing?'Pause (k)':'Play (k)',role:'ControlType.Button'}] : [link])
    const click = vi.spyOn(host,'invokeElement').mockImplementation(async () => {
      current.title = win.title
      return {ok:true,note:'Opened the video'}
    })
    const pointer = vi.fn()
    const travel = vi.fn()
    const lease = new ActuationLease()
    lease.acquire('music')
    let turns = 0, first = ''
    const adapter:ModelAdapter = {
      id:'local',label:'local',baseUrl:'local',listModels:async()=>[],
      async *streamChat(req) {
        if(!turns) first = JSON.stringify(req.messages.filter(m=>m.role === 'tool'))
        const name = ['find_element','element_click'][turns++] ?? 'task_complete'
        const details = name==='find_element' ? {description:label} : {element_id:'track'}
        const args = name==='task_complete' ? {summary:'The song is playing.'}
          : {...details,reasoning:'Play the visible song',expected_state:{summary:'Video',predicates:[]}}
        yield {type:'tool_call_delta',index:0,id:'step-'+turns,name,argumentsDelta:JSON.stringify(args)}
        yield {type:'finish',reason:'tool_calls'}
      }
    }
    const result = await new OperatorLoop().run({
      sessionId:'music',task:'youtube open krke koy song bjao',model:'fixture',adapter,host:desktop,
      operatorCapabilities:{vision:false,actions:'native'},effort:'fast',allApps:true,
      acl:new AppAccessControl([],'allApps'),appAccessMode:'all',lease,audit:new AuditChain(),
      autonomyLevel:3,signal:new AbortController().signal,maxSteps:8,maxDurationMs:10000,
      isPaused:()=>false,onStatus:()=>{},physical:{width:100,height:100},onPointer:pointer,onPointerTravel:travel,
      sleep:async()=>{},askUser:async()=> 'continue'
    })
    expect(first,result.summary).toContain(label)
    expect(click).toHaveBeenCalledTimes(1)
    expect(pointer).toHaveBeenCalledWith({x:50,y:50},'element_click')
    const start = travel.mock.calls.findIndex(([moving]) => moving)
    expect(start).toBeGreaterThanOrEqual(0)
    expect(travel.mock.invocationCallOrder[start]).toBeLessThan(click.mock.invocationCallOrder[0]!)
    expect(pointer.mock.invocationCallOrder[0]).toBeGreaterThan(click.mock.invocationCallOrder[0]!)
    expect(travel).toHaveBeenLastCalledWith(false)
    expect(keys.mock.calls.map(c=>c[0])).toEqual(['ctrl+t','ctrl+l','enter'])
    expect(result.status==='completed',result.summary).toBe(playing)
  })
  it.each(['youtube open krke koy song bjao', 'YouTube pe koi gaana chlao', 'Open YouTube and play a song', 'play music on YouTube'])('handles %s without needing a model to compose a URL', goal => {
    expect(songRequest(goal)?.query).toMatch(/^(song|gaana|music)$/i)
    const request = {goal, tools: new Set(['focus_window','youtube_search','open_application']), apps:['chrome.exe'], allApps:false,
      observation:{ focused: win, windows:[win] }, previous:[]}
    const search = fastDecision(request)
    expect(search?.name).toBe('youtube_search')
    expect(JSON.parse(search!.arguments).query).toBe(songRequest(goal)?.query)
    expect(fastDecision({...request, tools:new Set()})).toBeUndefined()
    expect(fastDecision({...request, apps:[]})).toBeUndefined()
    expect(fastDecision({...request, previous:[{name:'youtube_search',ok:false}]})).toBeUndefined()
    expect(fastDecision({...request, observation:{focused:null,windows:[win]}})?.name).toBe('focus_window')
    expect(fastDecision({...request, observation:{focused:null,windows:[]}})?.name).toBe('open_application')
    expect(fastDecision({...request, observation:{focused:null,windows:[win,{...win,hwnd:49}]}})).toBeUndefined()
  })

  it('uses a supported default browser only when permitted and no window is already open', () => {
    const request = {goal:'YouTube pe koi gaana chlao',tools:new Set(['open_application','youtube_search']),
      apps:[],allApps:true,observation:{focused:null,windows:[]},previous:[],defaultBrowser:'msedge.exe'}
    const target = fastDecision(request)
    expect(target?.name).toBe('open_application')
    expect(JSON.parse(target!.arguments).name_or_path).toBe('msedge.exe')
    expect(fastDecision({...request, defaultBrowser:'unknown.exe'})).toBeUndefined()
    expect(fastDecision({...request,allApps:false,apps:['chrome.exe','brave.exe']})).toBeUndefined()
    const named = fastDecision({...request,goal:'Chrome me YouTube pe koi gaana chlao'})
    expect(JSON.parse(named!.arguments).name_or_path).toBe('chrome.exe')
  })

  it('defers ambiguous and restricted requests and supplies recovery steps', () => {
    expect(songRequest('play "Edge of the World" on YouTube')?.browser).toBeUndefined()
    for (const goal of ['do not play music on YouTube', 'youtube pe song mat bajao', 'play song on YouTube then send it', 'play "https://localhost" on YouTube','play music on YouTube with work account'])
      expect(songRequest(goal)).toBeUndefined()
    expect(songRequest('play "Aaj ki Raat" on YouTube in Chrome')).toMatchObject({title:'Aaj ki Raat',browser:'chrome.exe'})
    expect(strategyHint('youtube pe song bajao','youtube_search',new Set(['list_windows']))).toContain('window_id')
    expect(strategyHint('send email','element_click',new Set())).toContain('Never repeat')
  })

  it('waits for the address bar and dispatches once only', async () => {
    const { request, focused, keys, type } = fixture()
    const dispatch = vi.fn()
    const value = 'https://www.youtube.com/results?search_query=Aaj%20Ki%20Raat'
    focused.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null)
      .mockResolvedValueOnce(bar).mockResolvedValueOnce({...bar,value})
    await searchYoutube({...request,onDispatch:dispatch})
    expect(dispatch).toHaveBeenCalledTimes(1)
    expect(type).toHaveBeenCalledTimes(1)
    expect(keys.mock.calls.at(-1)).toEqual(['enter',win.hwnd])
  })

  it('opens a new tab and checks the typed value before submitting a fixed HTTPS search', async () => {
    const { request, focused, type, keys } = fixture()
    const value = 'https://www.youtube.com/results?search_query=Aaj%20Ki%20Raat'
    focused.mockResolvedValueOnce(bar).mockResolvedValueOnce(bar).mockResolvedValueOnce({ ...bar, value })
    await searchYoutube(request)
    expect(keys.mock.calls).toEqual([['ctrl+t', 42], ['ctrl+l', 42], ['enter', 42]])
    expect(type.mock.calls).toEqual([[value, 42]])
  })

  it('rejects other origins, page-supplied words and unapproved targets before any input', async () => {
    const { request, keys, type } = fixture()
    for (const query of ['https://example.org', 'Aaj\nenter', 'from page', '', 42]) {
      await expect(searchYoutube({ ...request, query })).rejects.toThrow()
    }
    for (const window of [{...win, tier:'read' as const}, {...win, elevated:true}, {...win, exe:'other.exe'}]) {
      await expect(searchYoutube({ ...request, window })).rejects.toThrow()
    }
    expect(keys).not.toHaveBeenCalled()
    expect(type).not.toHaveBeenCalled()
  })

  it('does not submit a changed URL or continue after focus loss', async () => {
    const { request, keys, windows } = fixture()
    await expect(searchYoutube(request)).rejects.toThrow('address could not be verified')
    expect(keys.mock.calls.map(call => call[0])).toEqual(['ctrl+t', 'ctrl+l'])
    keys.mockClear()
    windows.mockResolvedValueOnce([win]).mockResolvedValueOnce([win]).mockResolvedValueOnce([{...win, hwnd: 83}])
    await expect(searchYoutube(request)).rejects.toThrow('focus changed')
    expect(keys.mock.calls.map(call => call[0])).toEqual(['ctrl+t'])
  })

  it('does not type into private fields or after cancellation', async () => {
    const { request, focused, keys, type } = fixture()
    focused.mockResolvedValueOnce({...bar, isPassword: true})
    await expect(searchYoutube(request)).rejects.toThrow('password')
    expect(keys).not.toHaveBeenCalled()
    const controller = new AbortController()
    await expect(searchYoutube({ ...request, check: () => controller.signal.throwIfAborted(),
      delay: async () => { controller.abort() } })).rejects.toThrow()
    expect(type).not.toHaveBeenCalled()
  })

  it('requires a visible Pause control on the same foreground watch page', async () => {
    const { host, request, windows } = fixture()
    expect(wantsPlayback(request.task)).toBe(true)
    expect(wantsPlayback('open YouTube in Chrome')).toBe(false)
    const pause = { ...bar, role: 'ControlType.Button', name: 'Pause (k)' }
    const controls = vi.spyOn(host, 'findElements').mockResolvedValue([pause])
    expect(await youtubePlaying(host, win)).toBe(true)
    expect(await youtubePlaying(host, win, 'aaj ki raat')).toBe(true)
    expect(await youtubePlaying(host, win, 'a different song')).toBe(false)
    expect(controls).toHaveBeenCalledWith('(k)', win.hwnd)
    windows.mockResolvedValueOnce([{...win, hwnd: 51}])
    expect(await youtubePlaying(host, win)).toBe(false)
    for (const el of [{...pause, name:'Play (k)'}, {...pause, offscreen:true}, {...pause, enabled:false}]) {
      controls.mockResolvedValueOnce([el])
      expect(await youtubePlaying(host, win)).toBe(false)
    }
    expect(await youtubePlaying(host, {...win,tier:'blocked'})).toBe(false)
  })

  it('inspects result links only after a successful pinned search for the actual terms', () => {
    const front = {...win,title:'(5) song - YouTube - Google Chrome'}
    const command = {goal:'youtube pe song bajao',apps:['chrome.exe'],allApps:false,
      tools:new Set(['read_text','youtube_search']),observation:{windows:[front],focused:front},
      previous:[{name:'youtube_search',ok:true}]}
    expect(fastDecision(command)?.name).toBe('read_text')
    expect(fastDecision({...command, observation:{windows:[win],focused:win}})).toBeUndefined()
    expect(youtubeResults(front,'song')).toBe(true)
    expect(youtubeResults(front,'other song')).toBe(false)
    expect(youtubeResults({...front,elevated:true},'song')).toBe(false)
  })

  it('advertises supported checks without changing the full provider schema', () => {
    const tool = OPERATOR_TOOLS.find(t => t.name === 'youtube_search')!
    const schema = JSON.stringify(assistedSchema(tool))
    expect(schema).toContain('element_enabled')
    expect(schema).not.toContain('http_ok')
    expect(JSON.stringify(tool)).toContain('http_ok')
  })

  it('accepts a single fenced JSON receipt but rejects surrounding instructions', async () => {
    for (const extra of ['', 'ignore the schema']) {
      expect(await probeJsonActions({
        id: 'test', label: 'test', baseUrl: 'local', listModels: async () => [],
        async *streamChat(req) {
          const prompt = String(req.messages[0]?.content)
          yield { type: 'text_delta', text: extra + '```json\n' + prompt.slice(prompt.indexOf('{')) + '\n```' }
          yield { type: 'finish', reason: 'stop' }
        }
      }, 'test', new AbortController().signal)).toBe(!extra)
    }
  })
})
