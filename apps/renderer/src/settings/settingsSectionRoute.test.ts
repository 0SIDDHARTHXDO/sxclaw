// §11.9 Settings section ↔ route bridge tests. Pure/node: proves sectionFromParam accepts every real slug,
// falls back to 'general' for junk, and that settingsPathForSection round-trips through the actual router
// (parseRoute) for every section — so the Shell's deep-link + Back/Forward wiring rests on a real inverse.
import { describe, expect, it } from 'vitest'
import { sectionFromParam, settingsPathForSection } from './settingsSectionRoute'
import { SETTINGS_SECTION_ORDER } from './settingsModel'
import { parseRoute } from '../shell/routerModel'

describe('sectionFromParam', () => {
  it('returns each declared section slug unchanged', () => {
    for (const s of SETTINGS_SECTION_ORDER) expect(sectionFromParam(s)).toBe(s)
  })
  it('falls back to general for undefined / empty / unknown / mis-cased slugs', () => {
    expect(sectionFromParam(undefined)).toBe('general')
    expect(sectionFromParam('')).toBe('general')
    expect(sectionFromParam('nope')).toBe('general')
    expect(sectionFromParam('General')).toBe('general') // slugs are lowercase; no coercion
    expect(sectionFromParam('appearance/extra')).toBe('general')
  })
})

describe('settingsPathForSection', () => {
  it('maps the default section to the param-free /settings path', () => {
    expect(settingsPathForSection('general')).toBe('/settings')
  })
  it('maps every non-default section to /settings/<section>', () => {
    for (const s of SETTINGS_SECTION_ORDER) {
      if (s === 'general') continue
      expect(settingsPathForSection(s)).toBe(`/settings/${s}`)
    }
  })
  it('round-trips through the real router for every section', () => {
    for (const s of SETTINGS_SECTION_ORDER) {
      const parsed = parseRoute(settingsPathForSection(s))
      expect(parsed.screen).toBe('settings')
      expect(sectionFromParam(parsed.params['section'])).toBe(s)
    }
  })
})
