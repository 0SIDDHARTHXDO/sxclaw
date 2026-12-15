import { describe, expect, it, vi } from 'vitest'
import { searchYoutube, wantsPlayback, youtubePlaying } from './browser-playback'
import { FixtureDesktopHost } from './bench-fixture'
import { assistedSchema, probeJsonActions } from './operator-compatibility'
import { OPERATOR_TOOLS } from './operator-tools'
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
    windows.mockResolvedValueOnce([win]).mockResolvedValueOnce([{...win, hwnd: 83}])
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
    expect(controls).toHaveBeenCalledWith('(k)', win.hwnd)
    windows.mockResolvedValueOnce([{...win, hwnd: 51}])
    expect(await youtubePlaying(host, win)).toBe(false)
    for (const el of [{...pause, name:'Play (k)'}, {...pause, offscreen:true}, {...pause, enabled:false}]) {
      controls.mockResolvedValueOnce([el])
      expect(await youtubePlaying(host, win)).toBe(false)
    }
    expect(await youtubePlaying(host, {...win,tier:'blocked'})).toBe(false)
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
