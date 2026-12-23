import { afterEach, expect, it, vi } from 'vitest'
import { OperatorOverlay } from './operator-overlay'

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
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1280, height: 720 } }),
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

it('aligns the flame tip to physical clicks at 200% scale, stays click-through and clears on pause', () => {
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
