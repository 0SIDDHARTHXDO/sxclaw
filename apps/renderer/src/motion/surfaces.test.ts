import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DURATION_BOUNDS, MOTION_CATEGORIES, MOTION_SURFACES, surfaceClass, validateSurfaces,
  type MotionCategory
} from './surfaces'

/** The suite CSS is the implementation; the registry is the contract. */
const suiteCss = readFileSync(join(import.meta.dirname, 'motion-suite.css'), 'utf8')

const CATEGORY_COUNTS: Readonly<Record<MotionCategory, number>> = {
  startup: 20, navigation: 20, editor: 30, agent: 26, terminal: 15,
  chat: 20, micro: 26, files: 16, settings: 15, ambient: 16,
}

describe('motion surface registry', () => {
  it('lands inside the requested 200–220 distinct animations', () => {
    expect(MOTION_SURFACES.length).toBeGreaterThanOrEqual(200)
    expect(MOTION_SURFACES.length).toBeLessThanOrEqual(220)
  })

  it('has exactly the requested per-category counts, all ten categories', () => {
    const counts = new Map<MotionCategory, number>(MOTION_CATEGORIES.map(category => [category, 0]))
    for (const surface of MOTION_SURFACES) counts.set(surface.category, (counts.get(surface.category) ?? 0) + 1)
    expect(Object.fromEntries(counts)).toEqual(CATEGORY_COUNTS)
  })

  it('is internally valid: unique ids, bounded durations, concrete targets', () => {
    expect(validateSurfaces(MOTION_SURFACES)).toEqual([])
    const ids = new Set(MOTION_SURFACES.map(surface => surface.id))
    expect(ids.size).toBe(MOTION_SURFACES.length)
    for (const surface of MOTION_SURFACES) {
      expect(surface.durationMs).toBeGreaterThanOrEqual(DURATION_BOUNDS.min)
      expect(surface.durationMs).toBeLessThanOrEqual(DURATION_BOUNDS.max)
      expect(surface.target.length).toBeGreaterThan(1)
      expect(['keyframe', 'transition']).toContain(surface.kind)
      expect(['static', 'opacity-only', 'none']).toContain(surface.reduced)
    }
  })

  it('implements every registered surface in motion-suite.css (no catalog-only animations)', () => {
    const missing = MOTION_SURFACES.filter(surface => !suiteCss.includes(`ms-${surface.id.replaceAll('.', '-')}`))
    expect(missing, `${missing.length} surfaces missing from motion-suite.css`).toEqual([])
  })

  it('implements no animations that the registry does not declare', () => {
    const declared = new Set(MOTION_SURFACES.map(surface => `ms-${surface.id.replaceAll('.', '-')}`))
    // Rules are tagged with `/* ms-<slug> [ms-<slug>…] */` marker comments (a rule may
    // serve two ids); @keyframes names are not markers.
    const markers = [...suiteCss.matchAll(/\/\* ((?:ms-[a-z-]+)(?: ms-[a-z-]+)*) \*\//g)]
      .flatMap(match => match[1]!.split(' '))
    expect(markers.length).toBe(MOTION_SURFACES.length)
    const undeclared = [...new Set(markers)].filter(slug => !declared.has(slug))
    expect(undeclared, 'marker comments for undeclared surfaces').toEqual([])
    const unmarked = [...declared].filter(slug => !markers.includes(slug))
    expect(unmarked, 'registered surfaces without a tagged rule').toEqual([])
  })

  it('reduced motion never keeps infinite keyframe loops', () => {
    const reducedBlock = suiteCss.slice(suiteCss.indexOf('[data-motion="reduced"]'))
    expect(reducedBlock).toContain('animation: none !important')
    // Every animated rule must be inside the html:not([data-motion="reduced"]) gate.
    const withoutKeyframes = suiteCss.replace(/@keyframes[^{]+\{(?:[^{}]*\{[^}]*\})*[^{}]*\}/g, '')
    const blocks = withoutKeyframes.split('}').filter(block => block.includes('animation:'))
    const ungated = blocks.filter(block => !block.includes('data-motion="reduced"'))
    expect(ungated, 'animated selectors outside reduced-motion gate').toEqual([])
  })

  it('binds durations to the PRD timing table ranges', () => {
    for (const surface of MOTION_SURFACES) {
      if (surface.trigger === 'hover' || surface.trigger === 'press' || surface.trigger === 'focus') {
        // Micro-interactions stay ≤200ms; spring-eased surface transitions
        // (elevation/depth on hover) may use the 180–300ms component band.
        const limit = surface.easing === 'spring' ? 300 : 200
        expect(surface.durationMs, surface.id).toBeLessThanOrEqual(limit)
      }
      if (surface.id.endsWith('breathe')) {
        // Breathing loops are the deliberate slow exceptions; everything else
        // follows the interaction timing table.
        expect(surface.durationMs, surface.id).toBeGreaterThanOrEqual(3000)
      }
    }
  })
})
