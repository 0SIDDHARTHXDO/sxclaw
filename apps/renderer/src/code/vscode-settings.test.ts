import { describe, expect, it } from 'vitest'
import { parseVscodeSettings, stripJsonc } from './vscode-settings'

describe('stripJsonc', () => {
  it('removes comments and trailing commas without touching strings', () => {
    const input = `{
      // line comment
      "editor.tabSize": 4, /* block */
      "note": "keep ,} and // inside"
    }`
    const parsed = JSON.parse(stripJsonc(input)) as Record<string, unknown>
    expect(parsed['editor.tabSize']).toBe(4)
    expect(parsed['note']).toBe('keep ,} and // inside')
  })
})

describe('parseVscodeSettings', () => {
  it('applies the supported editor subset and names unsupported keys', () => {
    const result = parseVscodeSettings(`{
      "editor.tabSize": 4,
      "editor.insertSpaces": false,
      "editor.wordWrap": "on",
      "editor.fontSize": 13,
      "editor.fontFamily": "Cascadia Code",
      "editor.minimap.enabled": false,
      "editor.lineNumbers": "off",
      "files.autoSave": "afterDelay",
      "editor.defaultFormatter": "esbenp.prettier-vscode",
      "[typescript]": { "editor.tabSize": 2 }
    }`)
    expect(result.error).toBeNull()
    expect(result.overrides).toEqual({
      tabSize: 4,
      insertSpaces: false,
      wordWrap: true,
      fontSize: 13,
      fontFamily: 'Cascadia Code',
      minimap: false,
      lineNumbers: false,
      autoSave: 'afterDelay'
    })
    expect(result.applied).toHaveLength(8)
    expect(result.unsupported).toEqual(['editor.defaultFormatter', '[typescript]'])
  })

  it('refuses wrong types and out-of-range values instead of coercing them', () => {
    const result = parseVscodeSettings('{"editor.tabSize":"4","editor.fontSize":99,"editor.lineNumbers":"relative"}')
    expect(result.overrides).toEqual({})
    expect(result.unsupported).toEqual(['editor.tabSize', 'editor.fontSize', 'editor.lineNumbers'])
  })

  it('reports malformed JSONC honestly and applies nothing', () => {
    const result = parseVscodeSettings('{ "editor.tabSize": }')
    expect(result.error).toContain('JSONC')
    expect(result.overrides).toEqual({})
  })

  it('returns an empty result for a missing file', () => {
    expect(parseVscodeSettings(null)).toEqual({ overrides: {}, applied: [], unsupported: [], error: null })
  })
})
