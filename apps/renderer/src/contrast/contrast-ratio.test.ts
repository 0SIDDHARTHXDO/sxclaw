import { describe, expect, it } from 'vitest'
import { composite, contrastRatio, parseCssColor, relativeLuminance } from './contrast-ratio'

describe('contrast-ratio', () => {
  it('parses rgb/rgba/hex and composites alpha', () => {
    expect(parseCssColor('rgb(255, 255, 255)')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('rgba(0,0,0,0.5)')).toEqual({ r: 0, g: 0, b: 0, a: 0.5 })
    expect(parseCssColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 })
    expect(parseCssColor('#10203040')).toMatchObject({ r: 16, g: 32, b: 48 })
    expect(parseCssColor('color-mix(in srgb, red, blue)')).toBeNull()
    expect(composite({ r: 0, g: 0, b: 0, a: 0.5 }, { r: 255, g: 255, b: 255, a: 1 })).toEqual({ r: 127.5, g: 127.5, b: 127.5, a: 1 })
  })

  it('matches the WCAG black/white reference ratio', () => {
    const black = parseCssColor('#000')
    const white = parseCssColor('#fff')
    expect(black).not.toBeNull()
    expect(white).not.toBeNull()
    expect(relativeLuminance(white!)).toBeCloseTo(1, 6)
    expect(relativeLuminance(black!)).toBeCloseTo(0, 6)
    expect(contrastRatio(white!, black!)).toBeCloseTo(21, 6)
    expect(contrastRatio(black!, white!)).toBeCloseTo(21, 6)
  })

  it('fails a low-contrast pair and passes a readable pair', () => {
    const greyOnGrey = contrastRatio(parseCssColor('rgb(130,130,130)')!, parseCssColor('rgb(120,120,120)')!)
    expect(greyOnGrey).toBeLessThan(4.5)
    const darkText = contrastRatio(parseCssColor('rgb(220,220,220)')!, parseCssColor('rgb(20,20,20)')!)
    expect(darkText).toBeGreaterThan(4.5)
  })
})
