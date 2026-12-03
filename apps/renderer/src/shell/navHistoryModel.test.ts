// §12.7 Back / forward history tests. Pure/node: a browser-style linear history with a cursor. Deterministic —
// plain string paths, no clock. Covers seed, push (incl. no-op on the current path + forward-truncation + the
// MAX_ENTRIES cap), Back/Forward clamping, and the reference-identity no-ops the Shell's setState relies on.
import { describe, expect, it } from 'vitest'
import {
  initNavHistory, navCurrent, navPush, navBack, navForward, canNavBack, canNavForward, type NavHistory,
} from './navHistoryModel'

describe('initNavHistory', () => {
  it('seeds a single-entry history at the launch route with the cursor on it', () => {
    const h = initNavHistory('/command')
    expect(h).toEqual({ entries: ['/command'], index: 0 })
    expect(navCurrent(h)).toBe('/command')
    expect(canNavBack(h)).toBe(false)
    expect(canNavForward(h)).toBe(false)
  })
})

describe('navPush', () => {
  it('appends a new route and advances the cursor to it', () => {
    const h = navPush(initNavHistory('/command'), '/tasks')
    expect(h.entries).toEqual(['/command', '/tasks'])
    expect(h.index).toBe(1)
    expect(navCurrent(h)).toBe('/tasks')
    expect(canNavBack(h)).toBe(true)
    expect(canNavForward(h)).toBe(false)
  })
  it('is a no-op (same reference) when pushing the path already under the cursor', () => {
    const h = navPush(initNavHistory('/command'), '/tasks')
    expect(navPush(h, '/tasks')).toBe(h) // identical reference → React skips the re-render
  })
  it('allows re-pushing a path that is in history but not current (it is a real navigation)', () => {
    let h = initNavHistory('/command')
    h = navPush(h, '/tasks')
    h = navBack(h) // cursor back on /command
    h = navPush(h, '/tasks') // navigating forward to /tasks again is NOT a no-op here
    expect(h.entries).toEqual(['/command', '/tasks'])
    expect(h.index).toBe(1)
  })
  it('truncates the forward stack when navigating from the middle (browser-style)', () => {
    let h = initNavHistory('/command')
    h = navPush(h, '/tasks')
    h = navPush(h, '/files')
    h = navBack(h) // back to /tasks (forward = [/files])
    h = navBack(h) // back to /command (forward = [/tasks, /files])
    h = navPush(h, '/models') // abandons the forward stack
    expect(h.entries).toEqual(['/command', '/models'])
    expect(h.index).toBe(1)
    expect(canNavForward(h)).toBe(false)
  })
  it('caps the ring at 100 entries, dropping the oldest and keeping the cursor on the newest', () => {
    let h = initNavHistory('/r0')
    for (let i = 1; i < 150; i++) h = navPush(h, `/r${i}`)
    expect(h.entries).toHaveLength(100)
    expect(h.entries[0]).toBe('/r50') // /r0../r49 dropped off the front
    expect(navCurrent(h)).toBe('/r149')
    expect(h.index).toBe(99)
  })
})

describe('navBack / navForward', () => {
  const built = ((): NavHistory => {
    let h = initNavHistory('/command')
    h = navPush(h, '/tasks')
    h = navPush(h, '/files')
    return h // entries [/command, /tasks, /files], index 2
  })()

  it('walks the cursor backward and forward without mutating entries', () => {
    let h = navBack(built)
    expect(navCurrent(h)).toBe('/tasks')
    expect(canNavForward(h)).toBe(true)
    h = navBack(h)
    expect(navCurrent(h)).toBe('/command')
    h = navForward(h)
    expect(navCurrent(h)).toBe('/tasks')
    expect(h.entries).toEqual(built.entries) // entries are shared, only the cursor moved
  })
  it('clamps at the start (Back at index 0 → same reference)', () => {
    const start = initNavHistory('/command')
    expect(navBack(start)).toBe(start)
    expect(canNavBack(start)).toBe(false)
  })
  it('clamps at the end (Forward on the newest entry → same reference)', () => {
    expect(navForward(built)).toBe(built)
    expect(canNavForward(built)).toBe(false)
  })
  it('a new push after going Back lands the cursor correctly and re-enables Forward=false', () => {
    let h = navBack(built) // /tasks, index 1
    expect(canNavForward(h)).toBe(true)
    h = navPush(h, '/computer')
    expect(h.entries).toEqual(['/command', '/tasks', '/computer'])
    expect(navCurrent(h)).toBe('/computer')
    expect(canNavForward(h)).toBe(false)
  })
})
