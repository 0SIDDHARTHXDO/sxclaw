import { describe, it, expect } from 'vitest'
import { VerificationEngine, defaultExpectedState } from './verification'
import type {
  DesktopHost,
  ExpectedState,
  Observation,
  PixelDiff,
  ProcessInfo,
  ScreenFrame,
  StatePredicate,
  UiElement,
  WindowInfo
} from './types'

// TEST-ONLY: fences verification.ts — the state-predicate VERIFICATION engine
// (a NEW dimension vs the router/world-model picks). Covers VerificationEngine
// .verify (predicate loop, A>B>C>D tier ranking, empty-predicates observe vs
// screen-change branch), every #evaluateFresh predicate kind (pure-observation +
// host-backed + injected httpGet), the (predicate, worldRevision) eval-cache,
// taskHasStrongEvidence, and the fully-pure defaultExpectedState. verification.ts
// imports ObservationCache LIVE (already fenced) + `import type` from ./types +
// the global AbortController — node-safe. No source change.

const signal = new AbortController().signal

function frame(overrides: Partial<ScreenFrame> = {}): ScreenFrame {
  return { png: Buffer.from([1, 2, 3, 4]), width: 1920, height: 1080, scaleFactor: 1, frameId: 'f1', capturedAt: 1_000, monitorIndex: 0, ...overrides }
}

function win(overrides: Partial<WindowInfo> = {}): WindowInfo {
  return { hwnd: 1, title: 'Untitled - Notepad', className: 'Notepad', pid: 100, exe: 'notepad.exe', rect: { x: 0, y: 0, width: 800, height: 600 }, visible: true, cloaked: false, elevated: false, tier: 'full', ...overrides }
}

function el(overrides: Partial<UiElement> = {}): UiElement {
  return { id: 'e1', name: 'OK', role: 'button', automationId: 'ok', className: 'Button', hwnd: 1, pid: 100, exe: 'app.exe', rect: { x: 0, y: 0, width: 40, height: 20 }, enabled: true, offscreen: false, isPassword: false, value: '', ...overrides }
}

function proc(overrides: Partial<ProcessInfo> = {}): ProcessInfo {
  return { pid: 100, name: 'notepad.exe', exe: 'C:\\Windows\\notepad.exe', elevated: false, ...overrides }
}
function diff(overrides: Partial<PixelDiff> = {}): PixelDiff {
  return { changedPercent: 0, dirtyRect: null, note: 'diff', ...overrides }
}

function obs(overrides: Partial<Observation> = {}): Observation {
  return { at: 1_000, frame: frame(), stateText: '', focused: null, windows: [], cursor: { x: 0, y: 0 }, diff: null, worldRevision: 1, ...overrides }
}

function expected(predicates: readonly StatePredicate[], summary = 'state'): ExpectedState {
  return { summary, predicates }
}

type HttpGet = (url: string, sig: AbortSignal) => Promise<{ status: number; body: string }>

function fakeHost(overrides: Partial<DesktopHost> = {}): DesktopHost {
  const base = {
    listProcesses: async () => [],
    fileExists: async () => false,
    readFileHead: async () => '',
    findElements: async () => [],
    clipboardRead: async () => ''
  }
  return { ...base, ...overrides } as unknown as DesktopHost
}

function engine(host: DesktopHost = fakeHost(), httpGet?: HttpGet): VerificationEngine {
  return new VerificationEngine(host, httpGet)
}
describe('defaultExpectedState — pure action → expected-state mapping', () => {
  it('maps every OBSERVE action to an empty-predicate observe state', () => {
    for (const name of ['screenshot', 'wait', 'list_windows', 'read_text', 'code_read', 'http_get']) {
      const state = defaultExpectedState(name)
      expect(state.predicates).toEqual([])
      expect(state.summary).toBe('Observe the current desktop.')
    }
  })

  it('requires an explicit coding oracle instead of treating writes/runs as observations', () => {
    expect(defaultExpectedState('code_patch').predicates).toEqual([{ kind: 'custom' }])
    expect(defaultExpectedState('code_run').predicates).toEqual([{ kind: 'custom' }])
  })

  it('requires a screen change of at least 1% for open_application', () => {
    const state = defaultExpectedState('open_application')
    expect(state.predicates).toEqual([{ kind: 'screen_changed', minChangePercent: 1 }])
  })

  it('uses the strictly-positive observed-change fallback for other actions', () => {
    const state = defaultExpectedState('left_click')
    expect(state.predicates).toEqual([])
  })
})
describe('verify — empty predicate set', () => {
  it('passes an observe action with no postcondition', async () => {
    const res = await engine().verify(expected([]), obs(), signal, 'screenshot')
    expect(res.passed).toBe(true)
    expect(res.tier).toBeNull()
    expect(res.failedPredicates).toEqual([])
    expect(res.notes).toContain('observe action — no postcondition required')
  })

  it('grants tier C when a non-observe action changed the screen', async () => {
    const res = await engine().verify(expected([]), obs({ diff: diff({ changedPercent: 12 }) }), signal, 'left_click')
    expect(res.passed).toBe(true)
    expect(res.tier).toBe('C')
    expect(res.notes).toContain('screen changed after the action (C)')
  })

  it('fails a non-observe action that produced no screen change', async () => {
    const res = await engine().verify(expected([]), obs({ diff: null }), signal, 'left_click')
    expect(res.passed).toBe(false)
    expect(res.tier).toBeNull()
    expect(res.failedPredicates).toEqual(['no observable change'])
    expect(res.notes).toContain('no screen change observed')
  })

  it('treats an undefined actionName as non-observe (the diff decides)', async () => {
    const changed = await engine().verify(expected([]), obs({ diff: diff({ changedPercent: 3 }) }), signal)
    expect(changed.tier).toBe('C')
    const still = await engine().verify(expected([]), obs({ diff: null }), signal)
    expect(still.passed).toBe(false)
  })
})
describe('verify — window / focus predicates (pure observation, tier B)', () => {
  it('matches window_title case-insensitively on a visible window', async () => {
    const res = await engine().verify(expected([{ kind: 'window_title', target: 'notepad' }]), obs({ windows: [win()] }), signal)
    expect(res.passed).toBe(true)
    expect(res.tier).toBe('B')
    expect(res.notes).toContain('window title contains "notepad" (B)')
  })

  it('fails window_title when no visible window carries the text', async () => {
    const res = await engine().verify(expected([{ kind: 'window_title', target: 'Excel' }]), obs({ windows: [win()] }), signal)
    expect(res.passed).toBe(false)
    expect(res.failedPredicates).toEqual(['window title missing "Excel"'])
  })

  it('ignores an invisible window for window_title', async () => {
    const res = await engine().verify(expected([{ kind: 'window_title', target: 'notepad' }]), obs({ windows: [win({ visible: false })] }), signal)
    expect(res.passed).toBe(false)
  })

  it('matches window_exists by exe on a visible window only', async () => {
    const hit = await engine().verify(expected([{ kind: 'window_exists', target: 'notepad.exe' }]), obs({ windows: [win()] }), signal)
    expect(hit.tier).toBe('B')
    const miss = await engine().verify(expected([{ kind: 'window_exists', target: 'notepad.exe' }]), obs({ windows: [win({ visible: false })] }), signal)
    expect(miss.passed).toBe(false)
  })

  it('matches focus_is on the focused window exe or title, and fails when unfocused', async () => {
    const byExe = await engine().verify(expected([{ kind: 'focus_is', target: 'chrome' }]), obs({ focused: win({ exe: 'chrome.exe' }) }), signal)
    expect(byExe.tier).toBe('B')
    const byTitle = await engine().verify(expected([{ kind: 'focus_is', target: 'inbox' }]), obs({ focused: win({ title: 'Gmail Inbox' }) }), signal)
    expect(byTitle.passed).toBe(true)
    const none = await engine().verify(expected([{ kind: 'focus_is', target: 'chrome' }]), obs({ focused: null }), signal)
    expect(none.passed).toBe(false)
  })
})
describe('verify — screen_changed / no_uac / custom predicates', () => {
  it('uses a default 1% threshold for screen_changed', async () => {
    const hit = await engine().verify(expected([{ kind: 'screen_changed' }]), obs({ diff: diff({ changedPercent: 5 }) }), signal)
    expect(hit.tier).toBe('C')
    expect(hit.notes).toContain('screen changed 5% (C)')
    const miss = await engine().verify(expected([{ kind: 'screen_changed' }]), obs({ diff: null }), signal)
    expect(miss.passed).toBe(false)
    expect(miss.notes).toContain('screen did not change enough')
  })

  it('honours an explicit minChangePercent boundary (>= passes)', async () => {
    const at = await engine().verify(expected([{ kind: 'screen_changed', minChangePercent: 10 }]), obs({ diff: diff({ changedPercent: 10 }) }), signal)
    expect(at.passed).toBe(true)
    const below = await engine().verify(expected([{ kind: 'screen_changed', minChangePercent: 10 }]), obs({ diff: diff({ changedPercent: 9 }) }), signal)
    expect(below.passed).toBe(false)
  })

  it('passes no_uac when no window is a UAC dialog and fails when one is', async () => {
    const clean = await engine().verify(expected([{ kind: 'no_uac' }]), obs({ windows: [win()] }), signal)
    expect(clean.tier).toBe('B')
    const uac = await engine().verify(expected([{ kind: 'no_uac' }]), obs({ windows: [win({ title: 'User Account Control' })] }), signal)
    expect(uac.passed).toBe(false)
    expect(uac.failedPredicates).toEqual(['UAC dialog present'])
  })

  it('refuses a custom claim without a configured verifier', async () => {
    for (const predicate of [{ kind: 'custom' as const, value: 'human confirmed' }, { kind: 'custom' as const }]) {
      const result = await engine().verify(expected([predicate]), obs(), signal)
      expect(result.passed).toBe(false)
      expect(result.tier).toBeNull()
      expect(result.notes).toContain('Custom claim has no configured verifier; completion is unverified.')
    }
  })
})
describe('verify — process / file predicates (host-backed, tier A)', () => {
  it('matches process_running by name', async () => {
    const host = fakeHost({ listProcesses: async () => [proc({ name: 'notepad.exe' })] })
    const res = await engine(host).verify(expected([{ kind: 'process_running', target: 'notepad.exe' }]), obs(), signal)
    expect(res.tier).toBe('A')
    expect(res.notes).toContain('process notepad.exe running (A)')
  })

  it('matches process_running by an exe path suffix', async () => {
    const host = fakeHost({ listProcesses: async () => [proc({ name: 'x', exe: 'C:\\Windows\\notepad.exe' })] })
    const res = await engine(host).verify(expected([{ kind: 'process_running', target: 'notepad.exe' }]), obs(), signal)
    expect(res.passed).toBe(true)
  })

  it('fails process_running when nothing matches', async () => {
    const res = await engine(fakeHost()).verify(expected([{ kind: 'process_running', target: 'notepad.exe' }]), obs(), signal)
    expect(res.passed).toBe(false)
    expect(res.failedPredicates).toEqual(['process notepad.exe not running'])
  })

  it('passes file_exists when the host reports the file and fails otherwise', async () => {
    const present = await engine(fakeHost({ fileExists: async () => true })).verify(expected([{ kind: 'file_exists', target: 'a.txt' }]), obs(), signal)
    expect(present.tier).toBe('A')
    const absent = await engine(fakeHost()).verify(expected([{ kind: 'file_exists', target: 'a.txt' }]), obs(), signal)
    expect(absent.passed).toBe(false)
  })
})
describe('verify — file_contains and element predicates', () => {
  it('fails file_contains up front when the file is missing', async () => {
    const res = await engine(fakeHost()).verify(expected([{ kind: 'file_contains', target: 'a.txt', value: 'x' }]), obs(), signal)
    expect(res.passed).toBe(false)
    expect(res.failedPredicates).toEqual(['file missing a.txt'])
  })

  it('passes file_contains when the head holds the needle', async () => {
    const host = fakeHost({ fileExists: async () => true, readFileHead: async () => 'hello world' })
    const res = await engine(host).verify(expected([{ kind: 'file_contains', target: 'a.txt', value: 'world' }]), obs(), signal)
    expect(res.tier).toBe('A')
  })

  it('refuses to verify file content when expected text is absent', async () => {
    const host = fakeHost({ fileExists: async () => true, readFileHead: async () => 'anything' })
    const res = await engine(host).verify(expected([{ kind: 'file_contains', target: 'a.txt' }]), obs(), signal)
    expect(res.passed).toBe(false)
    expect(res.tier).toBeNull()
  })

  it('fails file_contains when the head lacks the needle', async () => {
    const host = fakeHost({ fileExists: async () => true, readFileHead: async () => 'abc' })
    const res = await engine(host).verify(expected([{ kind: 'file_contains', target: 'a.txt', value: 'xyz' }]), obs(), signal)
    expect(res.passed).toBe(false)
  })

  it('passes element_exists only for an on-screen element', async () => {
    const on = await engine(fakeHost({ findElements: async () => [el()] })).verify(expected([{ kind: 'element_exists', target: 'OK' }]), obs(), signal)
    expect(on.tier).toBe('B')
    const off = await engine(fakeHost({ findElements: async () => [el({ offscreen: true })] })).verify(expected([{ kind: 'element_exists', target: 'OK' }]), obs(), signal)
    expect(off.passed).toBe(false)
  })

  it('passes element_enabled only when enabled and on-screen', async () => {
    const ok = await engine(fakeHost({ findElements: async () => [el()] })).verify(expected([{ kind: 'element_enabled', target: 'OK' }]), obs(), signal)
    expect(ok.tier).toBe('B')
    const disabled = await engine(fakeHost({ findElements: async () => [el({ enabled: false })] })).verify(expected([{ kind: 'element_enabled', target: 'OK' }]), obs(), signal)
    expect(disabled.passed).toBe(false)
    const offscreen = await engine(fakeHost({ findElements: async () => [el({ offscreen: true })] })).verify(expected([{ kind: 'element_enabled', target: 'OK' }]), obs(), signal)
    expect(offscreen.passed).toBe(false)
  })
})
describe('verify — clipboard and http_ok predicates', () => {
  it('passes clipboard_contains on a substring match and fails otherwise', async () => {
    const hit = await engine(fakeHost({ clipboardRead: async () => 'the copied text' })).verify(expected([{ kind: 'clipboard_contains', target: 'copied' }]), obs(), signal)
    expect(hit.tier).toBe('A')
    const miss = await engine(fakeHost({ clipboardRead: async () => 'other' })).verify(expected([{ kind: 'clipboard_contains', target: 'copied' }]), obs(), signal)
    expect(miss.passed).toBe(false)
  })

  it('fails http_ok when no HTTP verifier is injected', async () => {
    const res = await engine(fakeHost()).verify(expected([{ kind: 'http_ok', target: 'https://x.test' }]), obs(), signal)
    expect(res.passed).toBe(false)
    expect(res.failedPredicates).toEqual(['HTTP verifier is not configured'])
  })

  it('passes http_ok for 2xx/3xx and fails for 4xx+', async () => {
    const ok = await engine(fakeHost(), async () => ({ status: 200, body: '' })).verify(expected([{ kind: 'http_ok', target: 'https://x.test' }]), obs(), signal)
    expect(ok.tier).toBe('A')
    const redirect = await engine(fakeHost(), async () => ({ status: 302, body: '' })).verify(expected([{ kind: 'http_ok', target: 'https://x.test' }]), obs(), signal)
    expect(redirect.passed).toBe(true)
    const err = await engine(fakeHost(), async () => ({ status: 500, body: '' })).verify(expected([{ kind: 'http_ok', target: 'https://x.test' }]), obs(), signal)
    expect(err.passed).toBe(false)
    expect(err.failedPredicates).toEqual(['HTTP 500 for https://x.test'])
  })

  it('fails http_ok when the verifier throws', async () => {
    const res = await engine(fakeHost(), async () => { throw new Error('down') }).verify(expected([{ kind: 'http_ok', target: 'https://x.test' }]), obs(), signal)
    expect(res.passed).toBe(false)
    expect(res.failedPredicates).toEqual(['HTTP request failed for https://x.test'])
  })
})
describe('verify — aggregation across predicates', () => {
  it('reports the highest evidence tier among all passing predicates', async () => {
    const host = fakeHost({ fileExists: async () => true })
    const res = await engine(host).verify(
      expected([
        { kind: 'no_uac' },
        { kind: 'window_title', target: 'notepad' },
        { kind: 'file_exists', target: 'a.txt' }
      ]),
      obs({ windows: [win()] }),
      signal
    )
    expect(res.passed).toBe(true)
    expect(res.tier).toBe('A')
  })

  it('fails the whole result and nulls the tier if any predicate fails', async () => {
    const res = await engine(fakeHost()).verify(
      expected([
        { kind: 'window_title', target: 'notepad' },
        { kind: 'file_exists', target: 'missing.txt' }
      ]),
      obs({ windows: [win()] }),
      signal
    )
    expect(res.passed).toBe(false)
    expect(res.tier).toBeNull()
    expect(res.failedPredicates).toEqual(['file missing missing.txt'])
    expect(res.notes).toContain('window title contains "notepad" (B)')
  })

  it('accumulates predicate notes in evaluation order', async () => {
    const res = await engine().verify(
      expected([{ kind: 'custom', value: 'first' }, { kind: 'no_uac' }]),
      obs({ windows: [] }),
      signal
    )
    expect(res.notes).toEqual(['Custom claim has no configured verifier; completion is unverified.', 'no UAC dialog (B)'])
    expect(res.passed).toBe(false)
  })
})
describe('verify — (predicate, worldRevision) evaluation cache', () => {
  it('queries the host once for identical predicates in a single verify', async () => {
    let calls = 0
    const host = fakeHost({ listProcesses: async () => { calls += 1; return [proc()] } })
    const res = await engine(host).verify(
      expected([
        { kind: 'process_running', target: 'notepad.exe' },
        { kind: 'process_running', target: 'notepad.exe' }
      ]),
      obs({ worldRevision: 5 }),
      signal
    )
    expect(calls).toBe(1)
    expect(res.notes).toHaveLength(2)
    expect(res.passed).toBe(true)
  })

  it('reuses the cache across calls at one revision but re-evaluates a new revision', async () => {
    let calls = 0
    const host = fakeHost({ listProcesses: async () => { calls += 1; return [proc()] } })
    const e = engine(host)
    const exp = expected([{ kind: 'process_running', target: 'notepad.exe' }])
    await e.verify(exp, obs({ worldRevision: 1 }), signal)
    await e.verify(exp, obs({ worldRevision: 1 }), signal)
    expect(calls).toBe(1)
    await e.verify(exp, obs({ worldRevision: 2 }), signal)
    expect(calls).toBe(2)
  })
})

describe('taskHasStrongEvidence — A or B counts as strong', () => {
  const e = engine()
  it('is true when any tier is A or B', () => {
    expect(e.taskHasStrongEvidence(['C', 'A'])).toBe(true)
    expect(e.taskHasStrongEvidence(['B'])).toBe(true)
  })

  it('is false when only C, D, or null are present', () => {
    expect(e.taskHasStrongEvidence(['C', 'D', null])).toBe(false)
  })

  it('is false for an empty tier list', () => {
    expect(e.taskHasStrongEvidence([])).toBe(false)
  })
})
