import { describe, expect, it } from 'vitest'
import type { ExtensionTheme } from '@openassist/shared-contracts'
import { monacoThemeId, monacoTokenForScopes, normalizeHex, themeToMonaco } from './extension-theme'

const theme = (overrides: Partial<ExtensionTheme> = {}): ExtensionTheme => ({
  id: 'acme.sample::Night',
  label: 'Night',
  base: 'vs-dark',
  colors: {
    'editor.background': '#123456',
    'editor.foreground': '#fedcba',
    'some.unknown.key': '#000000',
    'not-a-color': 'rainbow'
  },
  tokenColors: [
    { scopes: ['comment.line'], foreground: '#6c727e', fontStyle: 'italic' },
    { scopes: ['keyword.control', 'keyword.other'], foreground: '#5b9bf0', fontStyle: null },
    { scopes: ['entity.name.function'], foreground: '#86b7f2', fontStyle: 'bold' },
    { scopes: ['support.type.namespace'], foreground: '#7cc5d6', fontStyle: null },
    { scopes: ['meta.unmapped.thing'], foreground: '#ffffff', fontStyle: null }
  ],
  ...overrides
})

describe('extension theme → Monaco conversion', () => {
  it('maps TextMate scope prefixes onto Monaco token categories', () => {
    expect(monacoTokenForScopes(['comment.line.double-slash'])).toBe('comment')
    expect(monacoTokenForScopes(['keyword.control.import'])).toBe('keyword')
    expect(monacoTokenForScopes(['constant.numeric.hex'])).toBe('number')
    expect(monacoTokenForScopes(['entity.name.function', 'meta.call'])).toBe('function')
    expect(monacoTokenForScopes(['entity.name.type.struct'])).toBe('type')
    expect(monacoTokenForScopes(['entity.name.tag.div'])).toBe('tag')
    expect(monacoTokenForScopes(['entity.other.attribute-name.id'])).toBe('attribute.name')
    expect(monacoTokenForScopes(['variable.other.readwrite'])).toBe('variable')
    expect(monacoTokenForScopes(['punctuation.definition.string'])).toBe('delimiter')
    expect(monacoTokenForScopes(['meta.unmapped.thing'])).toBeNull()
  })

  it('converts a theme with honest approximations and unknown-key filtering', () => {
    const converted = themeToMonaco(theme())
    expect(converted.base).toBe('vs-dark')
    expect(converted.colors['editor.background']).toBe('#123456')
    expect(converted.colors['some.unknown.key']).toBeUndefined()
    expect(converted.colors['not-a-color']).toBeUndefined()

    const tokens = Object.fromEntries(converted.rules.map((rule) => [rule.token, rule]))
    expect(tokens['comment']).toEqual({ token: 'comment', foreground: '6c727e', fontStyle: 'italic' })
    expect(tokens['keyword']).toEqual({ token: 'keyword', foreground: '5b9bf0' })
    expect(tokens['function']).toMatchObject({ foreground: '86b7f2', fontStyle: 'bold' })
    // support.type maps to type; the fully unmapped scope produces no rule.
    expect(tokens['type']).toMatchObject({ foreground: '7cc5d6' })
    expect(tokens['delimiter']).toBeUndefined()
  })

  it('normalizes hex forms and drops non-hex colors instead of guessing', () => {
    expect(normalizeHex('#abc')).toBe('aabbcc')
    expect(normalizeHex('#aabbccdd')).toBe('aabbcc')
    expect(normalizeHex('#ABCDEF')).toBe('abcdef')
    expect(normalizeHex('rgb(1,2,3)')).toBeNull()
    expect(normalizeHex('nope')).toBeNull()
  })

  it('keeps a deterministic, collision-resistant Monaco theme id', () => {
    const id = monacoThemeId('acme.sample::Night')
    expect(id).toMatch(/^ext-[a-z0-9-]+$/u)
    expect(id).toBe(monacoThemeId('acme.sample::Night'))
    expect(id).not.toBe(monacoThemeId('acme.sample::Day'))
    expect(monacoThemeId('weird id with spaces/!!')).toMatch(/^ext-[a-z0-9-]+$/u)
  })
})
