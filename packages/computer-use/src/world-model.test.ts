import { describe, it, expect } from 'vitest'
import { WorldModel, stampFrame } from './world-model'
import type { ScreenFrame, WindowInfo } from './types'

// TEST-ONLY: fences world-model.ts — the world-state model. WorldModel keeps a
// monotonic #revision, the last frame/windows and a cursor, and commit()
// synthesizes an Observation: a `·`-joined stateText, a window
// gained/lost/focus-change diff.note (pixel delta via the ALREADY-FENCED
// estimateFrameChange, used LIVE — NOT re-fenced), and mm:ss elapsed
// formatting. stampFrame() mints a ScreenFrame with a fresh randomUUID id.
// No source change. world-model.ts imports randomUUID (node:crypto),
// estimateFrameChange (./pixel-diff, pure) and `import type` from ./types =>
// node-safe. Hand-built ScreenFrame/WindowInfo fixtures set EVERY field.

function frame(overrides: Partial<ScreenFrame> = {}): ScreenFrame {
  return {
    png: Buffer.from([1, 2, 3, 4]),
    width: 1920,
    height: 1080,
    scaleFactor: 1,
    frameId: 'frame-fixture',
    capturedAt: 1000,
    monitorIndex: 0,
    ...overrides
  }
}
function win(overrides: Partial<WindowInfo> = {}): WindowInfo {
  return {
    hwnd: 1,
    title: 'Untitled - Notepad',
    className: 'Notepad',
    pid: 100,
    exe: 'notepad.exe',
    rect: { x: 0, y: 0, width: 800, height: 600 },
    visible: true,
    cloaked: false,
    elevated: false,
    tier: 'full',
    ...overrides
  }
}

type CommitInput = {
  frame: ScreenFrame
  windows: readonly WindowInfo[]
  focused: WindowInfo | null
  step: number
  maxSteps: number
  elapsedMs: number
  extra?: string
}

function commitInput(overrides: Partial<CommitInput> = {}): CommitInput {
  return {
    frame: frame(),
    windows: [],
    focused: null,
    step: 1,
    maxSteps: 10,
    elapsedMs: 0,
    ...overrides
  }
}

describe('revision + lastFrame — monotonic world state', () => {
  it('starts at revision 0 with no last frame', () => {
    const model = new WorldModel()
    expect(model.revision).toBe(0)
    expect(model.lastFrame).toBeNull()
  })
  it('increments the revision on every commit', () => {
    const model = new WorldModel()
    model.commit(commitInput())
    expect(model.revision).toBe(1)
    model.commit(commitInput())
    model.commit(commitInput())
    expect(model.revision).toBe(3)
  })

  it('stamps the post-increment revision onto the observation', () => {
    const model = new WorldModel()
    expect(model.commit(commitInput()).worldRevision).toBe(1)
    expect(model.commit(commitInput()).worldRevision).toBe(2)
  })

  it('remembers the most recently committed frame', () => {
    const model = new WorldModel()
    const f = frame({ frameId: 'kept' })
    model.commit(commitInput({ frame: f }))
    expect(model.lastFrame).toBe(f)
  })
})

describe('commit — observation core fields pass through by identity', () => {
  it('threads at, frame, windows and focused straight onto the observation', () => {
    const model = new WorldModel()
    const f = frame({ capturedAt: 4242 })
    const wins = [win()]
    const focused = win({ title: 'Focused' })
    const obs = model.commit(commitInput({ frame: f, windows: wins, focused }))
    expect(obs.at).toBe(4242)
    expect(obs.frame).toBe(f)
    expect(obs.windows).toBe(wins)
    expect(obs.focused).toBe(focused)
  })

  it('always attaches a non-null diff', () => {
    const obs = new WorldModel().commit(commitInput())
    expect(obs.diff).not.toBeNull()
  })
})
describe('commit — stateText composition', () => {
  it('renders the full state line for a clean first frame with no windows', () => {
    const model = new WorldModel()
    const obs = model.commit(
      commitInput({ frame: frame({ width: 1920, height: 1080, scaleFactor: 2 }), step: 0, maxSteps: 5 })
    )
    expect(obs.stateText).toBe(
      "step 0/5 · elapsed 00:00 · focused: none · frontmost tier: none · cursor: (0,0) · screen: 1920x1080@2x · windows: [] · first frame"
    )
  })

  it('renders focused exe/title, tier, cursor, window summary and extra', () => {
    const model = new WorldModel()
    model.rememberCursor({ x: 12, y: 34 })
    const obs = model.commit(
      commitInput({
        frame: frame({ width: 800, height: 600, scaleFactor: 1 }),
        windows: [
          win({ exe: 'notepad.exe', title: 'Doc', tier: 'full' }),
          win({ hwnd: 2, exe: 'chrome.exe', title: 'Web', tier: 'read' })
        ],
        focused: win({ exe: 'notepad.exe', title: 'Doc' }),
        step: 3,
        maxSteps: 12,
        elapsedMs: 65000,
        extra: 'awaiting settle'
      })
    )
    expect(obs.stateText).toBe(
      "step 3/12 · elapsed 01:05 · focused: notepad.exe — 'Doc' · frontmost tier: full · cursor: (12,34) · screen: 800x600@1x · windows: [notepad.exe, chrome.exe(read)] · window gained: 'Doc', first frame · awaiting settle"
    )
  })

  it('omits the extra segment when no extra is supplied', () => {
    const obs = new WorldModel().commit(commitInput())
    expect(obs.stateText.endsWith(' · ')).toBe(false)
    expect(obs.stateText).not.toContain('undefined')
  })
})
describe('commit — window summary in stateText', () => {
  it('lists visible, non-cloaked windows and suffixes non-full tiers', () => {
    const obs = new WorldModel().commit(
      commitInput({
        windows: [win({ exe: 'a.exe', title: 'A', tier: 'full' }), win({ hwnd: 2, exe: 'b.exe', title: 'B', tier: 'read' })]
      })
    )
    expect(obs.stateText).toContain('windows: [a.exe, b.exe(read)]')
  })

  it('excludes cloaked and invisible windows from the summary', () => {
    const obs = new WorldModel().commit(
      commitInput({
        windows: [
          win({ exe: 'a.exe', title: 'A' }),
          win({ hwnd: 2, exe: 'b.exe', title: 'B', cloaked: true }),
          win({ hwnd: 3, exe: 'c.exe', title: 'C', visible: false })
        ]
      })
    )
    expect(obs.stateText).toContain('windows: [a.exe]')
  })

  it('caps the window summary at 8 entries', () => {
    const windows = Array.from({ length: 10 }, (_, i) => win({ hwnd: i + 1, exe: `app${i}.exe`, title: `T${i}` }))
    const obs = new WorldModel().commit(commitInput({ windows }))
    expect(obs.stateText).toContain(
      'windows: [app0.exe, app1.exe, app2.exe, app3.exe, app4.exe, app5.exe, app6.exe, app7.exe]'
    )
    expect(obs.stateText).not.toContain('app8.exe')
    expect(obs.stateText).not.toContain('app9.exe')
  })
})

describe('rememberCursor — cursor threaded into the next observation', () => {
  it('defaults the cursor to the origin', () => {
    const obs = new WorldModel().commit(commitInput())
    expect(obs.cursor).toEqual({ x: 0, y: 0 })
    expect(obs.stateText).toContain('cursor: (0,0)')
  })

  it('uses the remembered cursor on the following commit', () => {
    const model = new WorldModel()
    model.rememberCursor({ x: 5, y: 6 })
    const obs = model.commit(commitInput())
    expect(obs.cursor).toEqual({ x: 5, y: 6 })
    expect(obs.stateText).toContain('cursor: (5,6)')
  })
})
describe('commit — diff notes across successive frames', () => {
  it('reports "first frame" alone on the initial commit with no windows', () => {
    const obs = new WorldModel().commit(commitInput())
    expect(obs.diff?.note).toBe('first frame')
  })

  it('reports a pixel-change percentage once a previous frame exists', () => {
    const model = new WorldModel()
    model.commit(commitInput({ frame: frame({ png: Buffer.alloc(128, 0) }) }))
    const obs = model.commit(commitInput({ frame: frame({ png: Buffer.alloc(128, 255) }) }))
    expect(obs.diff?.note).toContain('screen changed')
    expect(obs.diff?.changedPercent).toBeGreaterThan(0)
    expect(obs.diff?.dirtyRect).not.toBeNull()
  })

  it('reports a 0% change and null dirty rect for an identical follow-up frame', () => {
    const model = new WorldModel()
    const png = Buffer.alloc(128, 7)
    model.commit(commitInput({ frame: frame({ png }) }))
    const obs = model.commit(commitInput({ frame: frame({ png }) }))
    expect(obs.diff?.changedPercent).toBe(0)
    expect(obs.diff?.dirtyRect).toBeNull()
    expect(obs.diff?.note).toBe('screen changed 0%')
  })

  it('notes a newly gained window by title', () => {
    const model = new WorldModel()
    model.commit(commitInput({ windows: [win({ exe: 'a.exe', title: 'A' })] }))
    const obs = model.commit(
      commitInput({ windows: [win({ exe: 'a.exe', title: 'A' }), win({ hwnd: 2, exe: 'b.exe', title: 'B' })] })
    )
    expect(obs.diff?.note).toContain("window gained: 'B'")
  })

  it('notes a lost window by title', () => {
    const model = new WorldModel()
    model.commit(
      commitInput({ windows: [win({ exe: 'a.exe', title: 'A' }), win({ hwnd: 2, exe: 'b.exe', title: 'B' })] })
    )
    const obs = model.commit(commitInput({ windows: [win({ exe: 'a.exe', title: 'A' })] }))
    expect(obs.diff?.note).toContain("window lost: 'B'")
  })
  it('flags a possible focus change when the frontmost exe differs', () => {
    const model = new WorldModel()
    model.commit(commitInput({ windows: [win({ exe: 'notepad.exe', title: 'N' })] }))
    const obs = model.commit(commitInput({ windows: [win({ exe: 'chrome.exe', title: 'C' })] }))
    expect(obs.diff?.note).toContain('focused app may have changed')
  })

  it('does not flag a focus change when the frontmost exe is unchanged', () => {
    const model = new WorldModel()
    const png = Buffer.alloc(128, 9)
    model.commit(commitInput({ frame: frame({ png }), windows: [win({ exe: 'notepad.exe', title: 'N' })] }))
    const obs = model.commit(commitInput({ frame: frame({ png }), windows: [win({ exe: 'notepad.exe', title: 'N' })] }))
    expect(obs.diff?.note).not.toContain('focused app may have changed')
  })

  it('never flags a focus change on the very first commit', () => {
    const obs = new WorldModel().commit(commitInput({ windows: [win({ exe: 'notepad.exe', title: 'N' })] }))
    expect(obs.diff?.note).not.toContain('focused app may have changed')
  })
})

describe('stampFrame — mints a screen frame with a fresh id', () => {
  it('passes png, dimensions and scale factor through unchanged', () => {
    const png = Buffer.from([9, 8, 7])
    const f = stampFrame(png, 100, 200, 2)
    expect(f.png).toBe(png)
    expect(f.width).toBe(100)
    expect(f.height).toBe(200)
    expect(f.scaleFactor).toBe(2)
  })

  it('defaults monitorIndex to 0 and honours an explicit one', () => {
    expect(stampFrame(Buffer.alloc(1), 1, 1, 1).monitorIndex).toBe(0)
    expect(stampFrame(Buffer.alloc(1), 1, 1, 1, 3).monitorIndex).toBe(3)
  })

  it('assigns a non-empty capturedAt timestamp', () => {
    expect(stampFrame(Buffer.alloc(1), 1, 1, 1).capturedAt).toBeGreaterThan(0)
  })

  it('assigns a unique frameId on each call', () => {
    const a = stampFrame(Buffer.alloc(1), 1, 1, 1).frameId
    const b = stampFrame(Buffer.alloc(1), 1, 1, 1).frameId
    expect(typeof a).toBe('string')
    expect(a.length).toBeGreaterThan(0)
    expect(a).not.toBe(b)
  })
})
describe('commit — elapsed formatting (mm:ss, floored, clamped)', () => {
  const elapsedOf = (ms: number): string =>
    new WorldModel().commit(commitInput({ elapsedMs: ms })).stateText.split(' · ')[1] ?? ''

  it('formats zero as 00:00', () => {
    expect(elapsedOf(0)).toBe('elapsed 00:00')
  })

  it('zero-pads seconds under a minute', () => {
    expect(elapsedOf(5000)).toBe('elapsed 00:05')
    expect(elapsedOf(59000)).toBe('elapsed 00:59')
  })

  it('rolls whole minutes over', () => {
    expect(elapsedOf(60000)).toBe('elapsed 01:00')
    expect(elapsedOf(65000)).toBe('elapsed 01:05')
  })

  it('lets minutes exceed 59 without capping', () => {
    expect(elapsedOf(3661000)).toBe('elapsed 61:01')
  })

  it('floors sub-second milliseconds', () => {
    expect(elapsedOf(1999)).toBe('elapsed 00:01')
  })

  it('clamps negative elapsed to 00:00', () => {
    expect(elapsedOf(-5000)).toBe('elapsed 00:00')
  })
})

