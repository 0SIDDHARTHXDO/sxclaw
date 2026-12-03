import { describe, it, expect } from 'vitest'
import { annotateSom, resolveSomIndex, TemplateAnchorStore, type SomAnnotation, type TemplateAnchor } from './som'
import { centroid } from './coordinates'
import type { Rect, UiElement } from './types'

// TEST-ONLY: fences som.ts — the Set-of-Mark annotator (annotateSom +
// resolveSomIndex, with the private actionabilityOf/stabilityOf scoring
// observed through the emitted marks) and the TemplateAnchorStore atlas
// (put/list/invalidate/resolve with STALE_ENV theme/DPI auto-invalidation).
// No source change. som.ts imports only `centroid` (pure, already fenced by
// coordinates.test.ts) + `import type` from ./types => node-safe. centroid is
// a LIVE collaborator here (asserting resolved points), NOT re-fenced.

function el(overrides: Partial<UiElement> = {}): UiElement {
  return {
    id: 'e1',
    name: 'Save',
    role: 'button',
    automationId: '',
    className: '',
    hwnd: 1,
    pid: 1000,
    exe: 'app.exe',
    rect: { x: 0, y: 0, width: 10, height: 10 },
    enabled: true,
    offscreen: false,
    isPassword: false,
    value: '',
    ...overrides
  }
}

type AnchorInput = Omit<TemplateAnchor, 'id' | 'createdAt'>
function anch(overrides: Partial<AnchorInput> = {}): AnchorInput {
  return {
    exe: 'app.exe',
    description: 'Save button',
    rect: { x: 10, y: 20, width: 100, height: 40 },
    themeKey: 'light',
    dpiScale: 1,
    ...overrides
  }
}
describe('annotateSom — actionability gate (which elements get marked)', () => {
  it('marks a named, enabled, on-screen element (actionability 0.9)', () => {
    const a = annotateSom([el({ name: 'Save' })])
    expect(a.marks).toHaveLength(1)
    expect(a.marks[0]?.actionability).toBe(0.9)
  })

  it('marks a name-less element that has an automationId (actionability 0.7)', () => {
    const a = annotateSom([el({ name: '', automationId: 'saveBtn' })])
    expect(a.marks).toHaveLength(1)
    expect(a.marks[0]?.actionability).toBe(0.7)
  })

  it('does NOT mark an element with neither name nor automationId (0.5 < 0.6)', () => {
    const a = annotateSom([el({ name: '  ', automationId: '' })])
    expect(a.marks).toHaveLength(0)
  })

  it('does NOT mark a disabled element (0.1)', () => {
    const a = annotateSom([el({ name: 'Save', enabled: false })])
    expect(a.marks).toHaveLength(0)
  })

  it('does NOT mark an offscreen element (0)', () => {
    const a = annotateSom([el({ name: 'Save', offscreen: true })])
    expect(a.marks).toHaveLength(0)
  })

  it('does NOT mark a password field even when named and enabled (isPassword => 0)', () => {
    const a = annotateSom([el({ name: 'Password', isPassword: true })])
    expect(a.marks).toHaveLength(0)
  })

  it('treats offscreen as the top precedence (offscreen+disabled => still unmarked)', () => {
    const a = annotateSom([el({ name: 'Save', offscreen: true, enabled: false })])
    expect(a.marks).toHaveLength(0)
  })
})
describe('annotateSom — stability term (observed on marks)', () => {
  it('automationId gives stability 1 (beats className and name)', () => {
    const a = annotateSom([el({ name: 'Save', automationId: 'id', className: 'C' })])
    expect(a.marks[0]?.stability).toBe(1)
  })

  it('no automationId but a className gives stability 0.7', () => {
    const a = annotateSom([el({ name: 'Save', automationId: '', className: 'PrimaryCta' })])
    expect(a.marks[0]?.stability).toBe(0.7)
  })

  it('name-only (no automationId/className) gives stability 0.5', () => {
    const a = annotateSom([el({ name: 'Save', automationId: '', className: '' })])
    expect(a.marks[0]?.stability).toBe(0.5)
  })

  it('every mark carries stability >= 0.5 (a mark always has a name or automationId)', () => {
    const a = annotateSom([
      el({ name: 'Save', automationId: '', className: '' }),
      el({ name: '', automationId: 'x' })
    ])
    for (const m of a.marks) expect(m.stability).toBeGreaterThanOrEqual(0.5)
  })
})

describe('annotateSom — sort, indexing, MAX_MARKS cap', () => {
  it('sorts by actionability descending (0.9 before 0.7) and indexes 0..n-1', () => {
    const a = annotateSom([
      el({ id: 'auto', name: '', automationId: 'onlyId' }),
      el({ id: 'named', name: 'Save' })
    ])
    expect(a.marks.map((m) => m.index)).toEqual([0, 1])
    expect(a.marks[0]?.element.id).toBe('named')
    expect(a.marks[0]?.actionability).toBe(0.9)
    expect(a.marks[1]?.element.id).toBe('auto')
    expect(a.marks[1]?.actionability).toBe(0.7)
  })

  it('caps at 25 marks with sequential indices given more actionable elements', () => {
    const many = Array.from({ length: 30 }, (_v, i) => el({ id: `e${i}`, name: `Btn ${i}` }))
    const a = annotateSom(many)
    expect(a.marks).toHaveLength(25)
    expect(a.marks.map((m) => m.index)).toEqual(Array.from({ length: 25 }, (_v, i) => i))
  })
})
describe('annotateSom — empty / all-unactionable inputs', () => {
  it('returns no marks and an empty legend for an empty element list', () => {
    const a = annotateSom([])
    expect(a.marks).toEqual([])
    expect(a.legend).toBe('')
  })

  it('returns no marks when nothing clears the actionability gate', () => {
    const a = annotateSom([el({ name: '', automationId: '' }), el({ name: 'Save', enabled: false })])
    expect(a.marks).toEqual([])
    expect(a.legend).toBe('')
  })
})

describe('annotateSom — point + legend rendering', () => {
  it('resolves each mark point via the centroid of the element rect', () => {
    const rect: Rect = { x: 10, y: 20, width: 100, height: 40 }
    const a = annotateSom([el({ name: 'Save', rect })])
    expect(a.marks[0]?.point).toEqual(centroid(rect))
    expect(a.marks[0]?.point).toEqual({ x: 60, y: 40 })
  })

  it('renders a legend line per mark with rounded percentages', () => {
    const a = annotateSom([el({ name: 'Save', role: 'button', automationId: '', className: '' })])
    expect(a.legend).toBe('[0] button "Save" (90% actionable, 50% stable)')
  })

  it('renders an automationId-only mark at 70% actionable, 100% stable', () => {
    const a = annotateSom([el({ name: '', automationId: 'saveBtn', role: 'button' })])
    expect(a.legend).toBe('[0] button "" (70% actionable, 100% stable)')
  })

  it('joins the legend with one newline-separated line per mark', () => {
    const a = annotateSom([el({ id: 'a', name: 'Save' }), el({ id: 'b', name: 'Open' })])
    expect(a.legend.split('\n')).toHaveLength(a.marks.length)
    expect(a.legend.split('\n')).toHaveLength(2)
  })
})
describe('resolveSomIndex — index -> element mapping', () => {
  it('resolves a valid, actionable index back to its mark', () => {
    const a = annotateSom([el({ id: 'x', name: 'Save' })])
    const r = resolveSomIndex(a, 0)
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.mark.element.id).toBe('x')
  })

  it('refuses an unknown index with a legend hint', () => {
    const a = annotateSom([el({ name: 'Save' })])
    const r = resolveSomIndex(a, 7)
    expect(r).toEqual({ ok: false, message: 'No mark #7 in the current annotation. Pick an index from the legend.' })
  })

  it('refuses a mark whose element went disabled', () => {
    const ann: SomAnnotation = {
      marks: [{ index: 0, element: el({ enabled: false }), point: { x: 0, y: 0 }, actionability: 0.9, stability: 1 }],
      legend: ''
    }
    expect(resolveSomIndex(ann, 0)).toEqual({ ok: false, message: 'Mark #0 is no longer actionable.' })
  })

  it('refuses a mark whose element went offscreen', () => {
    const ann: SomAnnotation = {
      marks: [{ index: 0, element: el({ offscreen: true }), point: { x: 0, y: 0 }, actionability: 0.9, stability: 1 }],
      legend: ''
    }
    expect(resolveSomIndex(ann, 0)).toEqual({ ok: false, message: 'Mark #0 is no longer actionable.' })
  })

  it('round-trips: every mark from annotateSom resolves ok by its own index', () => {
    const a = annotateSom([el({ id: 'a', name: 'Save' }), el({ id: 'b', name: '', automationId: 'openId' })])
    for (const m of a.marks) {
      const r = resolveSomIndex(a, m.index)
      expect(r.ok).toBe(true)
      if (r.ok) expect(r.mark.index).toBe(m.index)
    }
  })
})
describe('TemplateAnchorStore — put / list / invalidate', () => {
  it('auto-assigns incrementing ids and a numeric createdAt', () => {
    const store = new TemplateAnchorStore()
    const first = store.put(anch())
    const second = store.put(anch())
    expect(first.id).toBe('anchor-1')
    expect(second.id).toBe('anchor-2')
    expect(typeof first.createdAt).toBe('number')
  })

  it('keeps an explicit id and does not consume an auto-id number', () => {
    const store = new TemplateAnchorStore()
    const custom = store.put({ ...anch(), id: 'custom' })
    expect(custom.id).toBe('custom')
    expect(store.put(anch()).id).toBe('anchor-1')
  })

  it('list() returns every anchor; list(exe) filters by exe', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ exe: 'a.exe' }))
    store.put(anch({ exe: 'b.exe' }))
    expect(store.list()).toHaveLength(2)
    expect(store.list('a.exe')).toHaveLength(1)
    expect(store.list('missing.exe')).toEqual([])
  })

  it('invalidate(exe) removes only that exe and returns the count', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ exe: 'a.exe' }))
    store.put(anch({ exe: 'a.exe' }))
    store.put(anch({ exe: 'b.exe' }))
    expect(store.invalidate('a.exe')).toBe(2)
    expect(store.list()).toHaveLength(1)
    expect(store.list('b.exe')).toHaveLength(1)
  })

  it('invalidate() with no exe clears the store and returns the total', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ exe: 'a.exe' }))
    store.put(anch({ exe: 'b.exe' }))
    expect(store.invalidate()).toBe(2)
    expect(store.list()).toEqual([])
  })
})
describe('TemplateAnchorStore.resolve — match / NO_MATCH / STALE_ENV', () => {
  it('rejects an empty or whitespace description with NO_MATCH', () => {
    const store = new TemplateAnchorStore()
    store.put(anch())
    const r = store.resolve('app.exe', '   ', { themeKey: 'light', dpiScale: 1 })
    expect(r).toEqual({ ok: false, code: 'NO_MATCH', message: 'Template resolution needs a non-empty description.' })
  })

  it('resolves a substring match in the same env to the anchor centroid', () => {
    const store = new TemplateAnchorStore()
    const rect: Rect = { x: 10, y: 20, width: 100, height: 40 }
    store.put(anch({ description: 'Save button', rect }))
    const r = store.resolve('app.exe', 'save', { themeKey: 'light', dpiScale: 1 })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.point).toEqual(centroid(rect))
      expect(r.point).toEqual({ x: 60, y: 40 })
      expect(r.anchor.description).toBe('Save button')
    }
  })

  it('matches when the needle contains the anchor description (reverse substring)', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ description: 'Sav' }))
    expect(store.resolve('app.exe', 'save file', { themeKey: 'light', dpiScale: 1 }).ok).toBe(true)
  })
})
describe('TemplateAnchorStore.resolve — misses & stale-env invalidation', () => {
  it('returns NO_MATCH when the exe does not match any anchor', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ exe: 'app.exe', description: 'Save button' }))
    const r = store.resolve('other.exe', 'save', { themeKey: 'light', dpiScale: 1 })
    expect(r).toEqual({ ok: false, code: 'NO_MATCH', message: 'No template anchor matches "save" for other.exe.' })
  })

  it('returns NO_MATCH when no anchor description matches', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ description: 'Save button' }))
    const r = store.resolve('app.exe', 'delete', { themeKey: 'light', dpiScale: 1 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('NO_MATCH')
  })

  it('returns NO_MATCH on an empty store', () => {
    const store = new TemplateAnchorStore()
    const r = store.resolve('app.exe', 'save', { themeKey: 'light', dpiScale: 1 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('NO_MATCH')
  })

  it('refuses with STALE_ENV when the theme key changed', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ description: 'Save button', themeKey: 'light' }))
    const r = store.resolve('app.exe', 'save', { themeKey: 'dark', dpiScale: 1 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('STALE_ENV')
  })

  it('refuses with STALE_ENV when the DPI scale changed', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ description: 'Save button', dpiScale: 1 }))
    const r = store.resolve('app.exe', 'save', { themeKey: 'light', dpiScale: 1.5 })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('STALE_ENV')
  })

  it('DELETES the stale anchor as a side effect (a second resolve is NO_MATCH)', () => {
    const store = new TemplateAnchorStore()
    store.put(anch({ description: 'Save button', themeKey: 'light' }))
    expect(store.resolve('app.exe', 'save', { themeKey: 'dark', dpiScale: 1 }).ok).toBe(false)
    expect(store.list()).toEqual([])
    const again = store.resolve('app.exe', 'save', { themeKey: 'dark', dpiScale: 1 })
    if (!again.ok) expect(again.code).toBe('NO_MATCH')
  })
})

