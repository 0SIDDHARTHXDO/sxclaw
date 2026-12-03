import { describe, expect, it } from 'vitest'
import { SX_ERROR_CATALOG, type SxErrorCode } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import {
  ALL_CATALOG_ACTION_IDS,
  ERROR_ACTION_LABEL_KEYS,
  buildActionLabel,
  buildErrorChrome,
  humanizeActionId
} from './errorStrings'

describe('§31 error-anatomy localization', () => {
  it('has a label key for every action id any catalog code can offer', () => {
    for (const id of ALL_CATALOG_ACTION_IDS) {
      expect(Object.prototype.hasOwnProperty.call(ERROR_ACTION_LABEL_KEYS, id)).toBe(true)
    }
    // and the reverse: no label key points at a missing locale string (en + hi parity)
    for (const key of Object.values(ERROR_ACTION_LABEL_KEYS)) {
      expect(typeof en[key]).toBe('string')
      expect(en[key].length).toBeGreaterThan(0)
      expect(typeof hi[key]).toBe('string')
      expect(hi[key].length).toBeGreaterThan(0)
    }
  })

  it('ALL_CATALOG_ACTION_IDS is the de-duplicated union of the catalog actions', () => {
    const expected = new Set<string>()
    for (const code of Object.keys(SX_ERROR_CATALOG) as SxErrorCode[]) {
      for (const id of SX_ERROR_CATALOG[code].actions) expected.add(id)
    }
    expect(new Set(ALL_CATALOG_ACTION_IDS)).toEqual(expected)
    expect(ALL_CATALOG_ACTION_IDS.length).toBe(expected.size)
  })

  it('resolves a known id through the active locale', () => {
    const enLabel = buildActionLabel(en)
    const hiLabel = buildActionLabel(hi)
    expect(enLabel('view-output')).toBe('View output')
    expect(enLabel('retry')).toBe('Retry')
    expect(hiLabel('view-output')).toBe('आउटपुट देखें')
    // the two locales never render the same string for a localized action
    expect(hiLabel('view-output')).not.toBe(enLabel('view-output'))
  })

  it('humanizes an unknown producer id instead of showing a blank control', () => {
    const label = buildActionLabel(en)
    expect(label('frobnicate-widget')).toBe('Frobnicate widget')
    expect(humanizeActionId('disable-for-workspace')).toBe('Disable for workspace')
    expect(humanizeActionId('disable')).toBe('Disable')
    expect(humanizeActionId('')).toBe('')
  })

  it('builds the card chrome from the locale', () => {
    const chrome = buildErrorChrome(en)
    expect(chrome.tried).toBe('What SXCLAW tried')
    expect(chrome.showDetails).toBe('Show details')
    expect(chrome.hideDetails).toBe('Hide details')
    expect(chrome.copy).toBe(en.copy)
    expect(chrome.dismiss).toBe(en.dismiss)
  })
})
