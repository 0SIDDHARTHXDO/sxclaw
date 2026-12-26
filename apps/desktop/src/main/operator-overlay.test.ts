import { afterEach, expect, it, vi } from 'vitest'
import { OperatorOverlay, pointerHtml } from './operator-overlay'
import { OperatorPaletteCycle, operatorPalettes } from './operator-palette'

const windows = vi.hoisted(
  () =>
    [] as Array<{
      position: number[]
      visible: boolean
      ignore: boolean
      disposed: boolean
      scripts: string[]
    }>
)

vi.mock('electron', () => ({
  screen: {
    getCursorScreenPoint: () => ({ x: 44, y: 55 }),
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1280, height: 720 }, bounds: { x: 0, y: 0, width: 1280, height: 720 } }),
    screenToDipPoint: ({ x, y }: { x: number; y: number }) => ({ x: x / 2, y: y / 2 }),
    getDisplayNearestPoint: () => ({scaleFactor:2, bounds:{x:-1280,y:0,width:1280,height:720}})
  },
  BrowserWindow: class {
    position: number[] = []
    visible = false
    ignore = false
    disposed = false
    scripts: string[] = []
    webContents = {
      isLoading: () => false,
      once: (_event: string, ready: () => void) => ready(),
      executeJavaScript: async (script: string) => this.scripts.push(script)
    }
    constructor() {
      windows.push(this)
    }
    setPosition(...coords: number[]) {
      this.position = coords
    }
    setBounds({x,y,width,height}: {x:number;y:number;width:number;height:number}) {
      this.position = [x,y,width,height]
    }
    setIgnoreMouseEvents(value: boolean) {
      this.ignore = value
    }
    setContentProtection() {}
    setAlwaysOnTop() {}
    async loadURL() {}
    isDestroyed() {
      return this.disposed
    }
    showInactive() {
      this.visible = true
    }
    hide() {
      this.visible = false
    }
    destroy() {
      this.disposed = true
    }
  }
}))

afterEach(() => {
  vi.useRealTimers()
  windows.length = 0
})

it('outlines only controlled monitors, follows DPI changes and clears all four edges', () => {
  const overlay = new OperatorOverlay()
  const show = (state: string) => overlay.update(state, null, undefined, undefined, undefined, true)
  overlay.update('running', null)
  expect(windows).toHaveLength(2)
  show('planning')
  expect(windows).toHaveLength(3)
  const perimeter = windows[2]!
  expect(perimeter).toMatchObject({visible:true, ignore:true, position:[0,0,1280,720]})
  overlay.followDisplay({x:-2560,y:0,width:2560,height:1440})
  expect(perimeter.position).toEqual([-1280,0,1280,720])
  show('paused')
  expect(perimeter.scripts.at(-1)).toContain("'paused',true")
  show('running')
  expect(perimeter.scripts.at(-1)).toContain("'paused',false")
  show('idle')
  expect(perimeter.visible).toBe(false)
  overlay.close()
  expect(windows.every(w => w.disposed)).toBe(true)
})

it('highlights a target on a left-hand screen at 200% and drops the marker on pause', () => {
  vi.useFakeTimers()
  const overlay = new OperatorOverlay()
  overlay.guide({x:-600,y:300,width:100,height:50},'find_element')
  expect(windows[2]).toMatchObject({position:[-291,106,32,32],ignore:true,visible:true})
  overlay.guide({x:-600,y:0,width:100,height:20},'find_element')
  expect(windows[2]!.position).toEqual([-291,22,32,32])
  overlay.update('paused',null)
  expect(windows[2]?.visible).toBe(false)
  overlay.close()
  expect(vi.getTimerCount()).toBe(0)
})

it('tracks only live input and releases timers on abort or pause', () => {
  vi.useFakeTimers()
  const overlay = new OperatorOverlay()
  const cursor = windows[1]!
  expect(pointerHtml).toContain('#f32536')
  expect(pointerHtml).not.toMatch(/flame|plume/)
  overlay.beginTravel()
  vi.advanceTimersByTime(48)
  expect(cursor.position).toEqual([22,33])
  expect(cursor.visible).toBe(true)
  overlay.endTravel()
  expect(cursor.visible).toBe(false)
  overlay.beginTravel()
  overlay.update('paused', null)
  vi.advanceTimersByTime(64)
  expect(cursor.visible).toBe(false)
  overlay.close()
  expect(vi.getTimerCount()).toBe(0)
})

it('aligns the pointer tip to physical clicks at 200% scale, stays click-through and clears on pause', () => {
  vi.useFakeTimers()
  const overlay = new OperatorOverlay()
  const cursor = windows[1]!
  expect(windows.every((win) => win.ignore)).toBe(true)
  overlay.point({ x: 300, y: 180 }, 'left_click')
  expect(cursor.position).toEqual([128, 68])
  expect(cursor.visible).toBe(true)
  expect(cursor.scripts.at(-1)).toContain("'hit'")
  vi.advanceTimersByTime(800)
  overlay.point({ x: 400, y: 250 }, 'move')
  vi.advanceTimersByTime(500)
  expect(cursor.visible).toBe(true)
  vi.advanceTimersByTime(700)
  expect(cursor.visible).toBe(false)
  overlay.point({ x: 300, y: 180 }, 'left_click')
  overlay.update('paused', null)
  expect(cursor.visible).toBe(false)
  overlay.close()
  expect(windows.every((win) => win.disposed)).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('shows team handoffs and verified goal counts without exposing the assistant notes or a private question', () => {
  const overlay = new OperatorOverlay()
  overlay.update(
    'awaiting_user',
    'private question',
    [
      { role: 'Planner', status: 'ready', notes: ['sensitive note'] },
      { role: 'Reviewer', status: 'ready', notes: ['sensitive note'] }
    ],
    { completed: 1, total: 3 }
  )
  const script = windows[0]!.scripts.at(-1)
  expect(script).toContain('Planner + Reviewer → Operator')
  expect(script).toContain('1 of 3 verified')
  expect(script).toContain('Waiting for you')
  expect(script).not.toMatch(/sensitive note|private question/)
  overlay.close()
})

it('never presents a step limit as progress for a single task', () => {
  const overlay = new OperatorOverlay()
  overlay.update('running', 'left_click', undefined, { completed: 0, total: 1 })
  const frame = windows[0]!.scripts.at(-1)
  expect(frame).toContain('"Clicking","","SXCLAW Operator"')
  expect(frame).not.toMatch(/\d+\s*\/\s*\d+|of 1 verified/)
  overlay.close()
})

it('keeps all four surfaces in sync through live tasks, pauses and wraparound', () => {
  vi.useFakeTimers()
  const overlay = new OperatorOverlay()
  const show = (state: string) => overlay.update(state, null, undefined, undefined, undefined, true)
  for (const { name } of [...operatorPalettes, operatorPalettes[0]]) {
    show('planning')
    overlay.guide({x:-600,y:300,width:100,height:50}, 'find_element')
    show('running')
    show('paused')
    show('recovering')
    show('awaiting_user')
    show('running')
    expect(windows).toHaveLength(4)
    for (const win of windows) {
      expect(win.scripts.findLast(s => s.includes('dataset.palette'))).toBe('document.body.dataset.palette = "' + name + '"')
    }
    show('completed')
    show('idle')
  }
  overlay.close()
})

it('rotates when single tasks recreate the windows and persists the last theme across restarts', () => {
  let last: unknown
  const storage = {
    get<T>(_key: string, schema: { parse(value: unknown): T }) { return schema.parse(last) },
    set(_key: string, value: unknown) { last = value }
  }
  const colors = new OperatorPaletteCycle(storage)
  const run = (cycle: OperatorPaletteCycle, desktop = true) => {
    const overlay = new OperatorOverlay(cycle)
    overlay.update('running', null, undefined, undefined, undefined, desktop)
    overlay.close()
  }
  run(colors, false)
  expect(last).toBeUndefined()
  run(colors)
  expect(last).toBe('crimson')
  run(colors)
  expect(last).toBe('emerald')
  run(new OperatorPaletteCycle(storage))
  expect(last).toBe('sapphire')
})
