import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ATELIER_KEYFRAMES, ATELIER_LOOPS, ATELIER_SCENES, ATELIER_TEMPOS, atelierClass } from './atelier-catalog'

const css = readFileSync(join(__dirname, '..', 'styles', 'motion-atelier.css'), 'utf8')

describe('Motion Atelier catalog', () => {
  it('gives every base animation a valid duration and easing from its catalog', () => {
    expect(css).not.toMatch(/NaNs|undefined/u)
    for (const frame of ATELIER_KEYFRAMES) {
      expect(css).toContain(`.atelier-${frame.name} { animation: ${frame.name} ${(frame.durationMs / 1000).toFixed(3)}s ${frame.easing} both; }`)
    }
  })
  it('keeps the catalog and the stylesheet in exact sync', () => {
    const cssKeyframes = new Set([...css.matchAll(/@keyframes ([a-z0-9-]+)/gu)].map((match) => match[1]!))
    for (const keyframe of ATELIER_KEYFRAMES) {
      expect(cssKeyframes.has(keyframe.name), `missing @keyframes ${keyframe.name}`).toBe(true)
    }
    const catalogNames = new Set(ATELIER_KEYFRAMES.map((keyframe) => keyframe.name))
    expect(cssKeyframes.size).toBe(catalogNames.size)
  })

  it('ships every keyframe as a concrete base class plus variants', () => {
    for (const keyframe of ATELIER_KEYFRAMES) {
      expect(css.includes(`.atelier-${keyframe.name} { animation:`), `base class for ${keyframe.name}`).toBe(true)
      for (const tempo of ATELIER_TEMPOS) {
        expect(css.includes(`.atelier-${keyframe.name}-${tempo.suffix} {`), `tempo ${keyframe.name}-${tempo.suffix}`).toBe(true)
      }
      for (const loop of ATELIER_LOOPS) {
        expect(css.includes(`.atelier-${keyframe.name}-${loop.suffix} {`), `loop ${keyframe.name}-${loop.suffix}`).toBe(true)
      }
      expect(css.includes(`.atelier-${keyframe.name}-alt {`), `alt ${keyframe.name}`).toBe(true)
    }
  })

  it('offers well over 400 distinct concrete animations', () => {
    // Every keyframe ships 9 concrete classes (base + 4 tempos + 3 loops +
    // alternate); the glyph part-classes add multi-part motion on top. The
    // per-keyframe loop above asserts each of them exists; here the TOTAL count
    // of distinct shipped animation classes is asserted as a floor.
    const classDefs = [...css.matchAll(/^\.atelier-[a-z0-9-]+ \{/gmu)].length
    const expected = ATELIER_KEYFRAMES.length * (1 + ATELIER_TEMPOS.length + ATELIER_LOOPS.length + 1)
    expect(ATELIER_KEYFRAMES.length).toBeGreaterThanOrEqual(140)
    expect(classDefs).toBeGreaterThanOrEqual(expected)
    expect(classDefs).toBeGreaterThanOrEqual(400)
  })

  it('covers every scene the app states need, with no duplicate names', () => {
    const names = ATELIER_KEYFRAMES.map((keyframe) => keyframe.name)
    expect(new Set(names).size).toBe(names.length)
    for (const scene of ATELIER_SCENES) {
      expect(ATELIER_KEYFRAMES.some((keyframe) => keyframe.scene === scene), `scene ${scene} is empty`).toBe(true)
    }
    // Every entry declares the real state it belongs to (RULE A: no free-floating motion).
    for (const keyframe of ATELIER_KEYFRAMES) {
      expect(keyframe.state.length).toBeGreaterThan(8)
    }
  })

  it('builds the typed class helper correctly', () => {
    expect(atelierClass('brain-pulse')).toBe('atelier-brain-pulse')
    expect(atelierClass('brain-pulse', 'l')).toBe('atelier-brain-pulse-l')
    expect(atelierClass('magnifier-sweep', 'inf')).toBe('atelier-magnifier-sweep-inf')
  })

  it('protects reduced-motion users with a global atelier kill-switch', () => {
    expect(css.includes('@media (prefers-reduced-motion: reduce)')).toBe(true)
    expect(css.includes('[class*="atelier-"]')).toBe(true)
  })
})
