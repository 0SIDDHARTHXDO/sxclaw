import { describe, it, expect } from 'vitest'
import { resolveElement, assertCoordinateAnchor } from './grounding'
import { centroid } from './coordinates'
import type { UiElement } from './types'

function el(overrides: Partial<UiElement> = {}): UiElement {
  return {
    id: 'e1',
    name: 'Untitled',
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

describe('resolveElement — empty and no-match', () => {
  it('rejects an empty description', () => {
    const r = resolveElement([el({ name: 'Save' })], '')
    expect(r).toEqual({ ok: false, code: 'NO_MATCH', message: 'find_element needs a non-empty description.' })
  })

  it('rejects a whitespace-only description', () => {
    const r = resolveElement([el({ name: 'Save' })], '   ')
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.code).toBe('NO_MATCH')
  })

  it('reports NO_MATCH with the original description when nothing matches', () => {
    const r = resolveElement([el({ name: 'Save' })], 'Delete')
    expect(r).toEqual({ ok: false, code: 'NO_MATCH', message: 'No UIA element matches "Delete".' })
  })
})
describe('resolveElement — matches across name / automationId / role / className', () => {
  it('matches by name (case-insensitive)', () => {
    const r = resolveElement([el({ id: 'a', name: 'Save Button' })], 'SAVE')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })

  it('matches by automationId', () => {
    const r = resolveElement([el({ id: 'a', name: 'x', automationId: 'submitBtn' })], 'submitbtn')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })

  it('matches by role', () => {
    const r = resolveElement([el({ id: 'a', name: 'x', role: 'checkbox' })], 'checkbox')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })

  it('matches by className', () => {
    const r = resolveElement([el({ id: 'a', name: 'x', className: 'PrimaryCta' })], 'primarycta')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })

  it('trims surrounding whitespace on the description', () => {
    const r = resolveElement([el({ id: 'a', name: 'Save' })], '   save   ')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })
})
describe('resolveElement — actionable selection & resolved point', () => {
  it('does not substitute a different action for a disabled exact match', () => {
    const r = resolveElement(
      [el({ id: 'off', name: 'Save', enabled: false }), el({ id: 'on', name: 'Save file', enabled: true })],
      'save'
    )
    expect(r).toMatchObject({ok:false, code:'NO_MATCH'})
  })

  it('skips an offscreen match when an on-screen one exists', () => {
    const r = resolveElement(
      [el({ id: 'hidden', name: 'Save', offscreen: true }), el({ id: 'shown', name: 'Save', offscreen: false })],
      'save'
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('shown')
  })

  it('rejects a list of disabled matches', () => {
    const r = resolveElement(
      [el({ id: 'd1', name: 'Save', enabled: false }), el({ id: 'd2', name: 'Save As', enabled: false })],
      'save'
    )
    expect(r).toMatchObject({ok:false, code:'NO_MATCH'})
  })

  it('resolves the point via centroid of the chosen rect, method "uia"', () => {
    const rect = { x: 10, y: 20, width: 100, height: 40 }
    const r = resolveElement([el({ id: 'a', name: 'Save', rect })], 'save')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.method).toBe('uia')
      expect(r.point).toEqual(centroid(rect))
      expect(r.point).toEqual({ x: 60, y: 40 })
    }
  })
})
describe('resolveElement — GROUNDING_CONFLICT', () => {
  it('conflicts when more than one actionable match have different names', () => {
    const r = resolveElement(
      [el({ id: 'a', name: 'Save all' }), el({ id: 'b', name: 'Save As' })],
      'save'
    )
    expect(r).toEqual({
      ok: false,
      code: 'GROUNDING_CONFLICT',
      message: 'Multiple controls match "save". Be more specific.'
    })
  })

  it('requires a distinguishing selector for duplicate labels, ignoring case', () => {
    const r = resolveElement(
      [el({ id: 'a', name: 'Save' }), el({ id: 'b', name: 'save' })],
      'save'
    )
    expect(r).toMatchObject({ok:false, code:'GROUNDING_CONFLICT'})
  })

  it('disambiguates by exact name or unique automation ID and never treats Resend as Send', () => {
    const first = el({id:'first', name:'Resend'})
    const send = el({id:'send', name:'Send', automationId:'submit-message'})
    expect(resolveElement([first], 'Send').ok).toBe(false)
    expect(resolveElement([el({name:'Send later'}),send], 'Send')).toMatchObject({ok:true, element:send})
    expect(resolveElement([el({name:'Send'}),send], 'submit-message')).toMatchObject({ok:true, element:send})
  })

  it('never selects a static label instead of its disabled field or a control without a pixel', () => {
    expect(resolveElement([el({role:'Text', name:'Email'}),el({role:'Edit',name:'email',enabled:false})], 'Email').ok).toBe(false)
    expect(resolveElement([el({rect:{x:1,y:0,width:0,height:10}})], 'Untitled').ok).toBe(false)
  })

  it('does NOT conflict when only one candidate is actionable (the other disabled)', () => {
    const r = resolveElement(
      [el({ id: 'a', name: 'Save' }), el({ id: 'b', name: 'Save As', enabled: false })],
      'save'
    )
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.element.id).toBe('a')
  })
})

describe('assertCoordinateAnchor — coordinate resolver gate', () => {
  it('passes silently when an anchor exists', () => {
    expect(() => assertCoordinateAnchor(true)).not.toThrow()
  })

  it('throws when there is no matching anchor', () => {
    expect(() => assertCoordinateAnchor(false)).toThrow('Coordinate resolver refused: no valid matching anchor.')
  })
})
describe('resolveElement — result-shape invariants', () => {
  it('every ok result carries a uia point + element', () => {
    const r = resolveElement([el({ name: 'Save' })], 'save')
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.method).toBe('uia')
      expect(typeof r.point.x).toBe('number')
      expect(typeof r.point.y).toBe('number')
      expect(r.element).toBeDefined()
    }
  })

  it('every failure carries a code + message and no point', () => {
    const results = [
      resolveElement([el({ name: 'Save' })], ''),
      resolveElement([el({ name: 'Save' })], 'nope'),
      resolveElement([el({ id: 'a', name: 'Save all' }), el({ id: 'b', name: 'Save As' })], 'save')
    ]
    for (const r of results) {
      expect(r.ok).toBe(false)
      if (!r.ok) {
        expect(['NO_MATCH', 'GROUNDING_CONFLICT']).toContain(r.code)
        expect(r.message.length).toBeGreaterThan(0)
        expect('point' in r).toBe(false)
      }
    }
  })
})
